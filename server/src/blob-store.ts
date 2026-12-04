/**
 * Storage for Attachment bytes (Req 54.4). Metadata lives in the `AttachmentStore`; this
 * interface only maps a server-generated key to bytes. Three implementations share one
 * key rule, so they behave the same (Req 56.5):
 *
 * - `MemoryBlobStore`: process memory, for tests and the in-memory store mode.
 * - `LocalDiskBlobStore`: files under one base directory, for development.
 * - `S3BlobStore`: an S3-compatible bucket, for production.
 *
 * Keys are never built from client input. `createBlobKey(spaceId)` makes
 * `<spaceId>/<uuid>` (design.md, Attachments), and every store rejects any other shape.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';

export interface BlobStore {
  /** Stores (or replaces) the bytes under `key`. Rejects on an invalid key or a failed write. */
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The stored bytes, or null when no blob has this key. Rejects on an invalid key. */
  get(key: string): Promise<Uint8Array | null>;
  /** Removes the blob. A missing key is not an error. Rejects on an invalid key. */
  delete(key: string): Promise<void>;
}

/** A base64url id segment (Space ids are 22 characters) of 1 to 64 characters. */
const SPACE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * `<space segment>/<lowercase v4 uuid>`: exactly one `/`, no dots, no backslash, no
 * leading separator, so a key can never name a parent directory or an absolute path.
 */
const BLOB_KEY_PATTERN =
  /^[A-Za-z0-9_-]{1,64}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class InvalidBlobKeyError extends Error {
  constructor() {
    // The key itself is not echoed: it may come from a tampered database row.
    super('Invalid blob key');
    this.name = 'InvalidBlobKeyError';
  }
}

export function isValidBlobKey(key: unknown): key is string {
  return typeof key === 'string' && BLOB_KEY_PATTERN.test(key);
}

function assertValidBlobKey(key: string): void {
  if (!isValidBlobKey(key)) throw new InvalidBlobKeyError();
}

/** A fresh random key for a blob of `spaceId`. It never contains a client filename (Req 54.3). */
export function createBlobKey(spaceId: string): string {
  if (!SPACE_SEGMENT.test(spaceId)) throw new InvalidBlobKeyError();
  return `${spaceId}/${randomUUID()}`;
}

/** In-process `BlobStore`. Bytes are copied in and out, so callers cannot change stored data. */
export class MemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async put(key: string, bytes: Uint8Array): Promise<void> {
    assertValidBlobKey(key);
    this.blobs.set(key, bytes.slice());
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertValidBlobKey(key);
    const found = this.blobs.get(key);
    return found ? found.slice() : null;
  }

  async delete(key: string): Promise<void> {
    assertValidBlobKey(key);
    this.blobs.delete(key);
  }

  /** Every stored key, for tests. */
  keys(): string[] {
    return [...this.blobs.keys()];
  }
}

/**
 * Files under `baseDir`, one per key (`<baseDir>/<spaceId>/<uuid>`). The base directory is
 * created on the first write, so an unwritable directory fails uploads, not startup.
 */
export class LocalDiskBlobStore implements BlobStore {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const target = this.pathFor(key);
    const dir = path.dirname(target);
    await mkdir(dir, { recursive: true });
    // Write a temporary file in the same directory, flush it, then rename it over the
    // target: a reader sees either the old blob, no blob, or the whole new blob.
    // The leading dot keeps temporary names outside the key pattern.
    const temp = path.join(dir, `.${randomUUID()}.tmp`);
    try {
      const handle = await open(temp, 'wx', 0o600);
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temp, target);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  async get(key: string): Promise<Uint8Array | null> {
    const target = this.pathFor(key);
    try {
      return new Uint8Array(await readFile(target));
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }

  /** The file path for a valid key, checked to stay inside the base directory. */
  private pathFor(key: string): string {
    assertValidBlobKey(key);
    const resolved = path.resolve(this.baseDir, ...key.split('/'));
    const relative = path.relative(this.baseDir, resolved);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new InvalidBlobKeyError();
    }
    return resolved;
  }
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  );
}

/** The commands `S3BlobStore` sends; `S3Client` satisfies it, and tests pass a fake. */
export type S3BlobCommand = PutObjectCommand | GetObjectCommand | DeleteObjectCommand;

export interface S3CommandSender {
  send(command: S3BlobCommand): Promise<unknown>;
}

export interface S3BlobStoreConfig {
  bucket: string;
  region: string;
  /** An S3-compatible endpoint (MinIO, R2, and so on); null uses AWS S3. */
  endpoint: string | null;
  /** Static credentials; null uses the AWS default credential chain (such as a task role). */
  credentials: { accessKeyId: string; secretAccessKey: string } | null;
}

/** Builds the SDK client. Custom endpoints get path-style URLs, which S3-compatible servers expect. */
export function createS3Client(config: S3BlobStoreConfig): S3Client {
  const options: S3ClientConfig = { region: config.region };
  if (config.endpoint !== null) {
    options.endpoint = config.endpoint;
    options.forcePathStyle = true;
  }
  if (config.credentials !== null) options.credentials = { ...config.credentials };
  return new S3Client(options);
}

/**
 * Objects in one bucket, with the blob key as the object key. Nothing is logged here, and
 * the credentials are held only by the SDK client.
 */
export class S3BlobStore implements BlobStore {
  constructor(
    private readonly client: S3CommandSender,
    private readonly bucket: string,
  ) {}

  async put(key: string, bytes: Uint8Array): Promise<void> {
    assertValidBlobKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentLength: bytes.byteLength,
        // Downloads go through the server with the sniffed type; the object itself is opaque.
        ContentType: 'application/octet-stream',
      }),
    );
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertValidBlobKey(key);
    let output: unknown;
    try {
      output = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      if (isS3NotFound(error)) return null;
      throw error;
    }
    const body = (output as { Body?: { transformToByteArray?: () => Promise<Uint8Array> } }).Body;
    if (!body?.transformToByteArray) throw new Error('S3 GetObject returned no body');
    return body.transformToByteArray();
  }

  async delete(key: string): Promise<void> {
    assertValidBlobKey(key);
    // DeleteObject succeeds for a missing key, matching the other stores.
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

function isS3NotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return e.name === 'NoSuchKey' || e.name === 'NotFound' || e.$metadata?.httpStatusCode === 404;
}
