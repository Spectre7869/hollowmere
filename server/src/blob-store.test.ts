import { mkdtemp, mkdir, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createBlobKey,
  createS3Client,
  InvalidBlobKeyError,
  isValidBlobKey,
  LocalDiskBlobStore,
  MemoryBlobStore,
  S3BlobStore,
  type BlobStore,
  type S3BlobCommand,
  type S3CommandSender,
} from './blob-store';

const SPACE = 'AbCdEfGhIjKlMnOpQrSt_-';
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** Keys that try to leave the base directory or break the `<space>/<uuid>` shape. */
const BAD_KEYS = [
  '',
  '..',
  '../etc/passwd',
  `../${UUID}`,
  `${SPACE}/..`,
  `${SPACE}/../${UUID}`,
  `${SPACE}/${UUID}/..`,
  `${SPACE}/${UUID}/extra`,
  `${SPACE}\\${UUID}`,
  `/${UUID}`,
  `${SPACE}/`,
  `C:/${UUID}`,
  `${SPACE}/${UUID.toUpperCase()}`,
  `${SPACE}/${UUID}\u0000`,
  `.${SPACE}/${UUID}`,
];

describe('createBlobKey and isValidBlobKey', () => {
  it('makes `<spaceId>/<uuid>` keys that pass the key check and differ each time', () => {
    const a = createBlobKey(SPACE);
    const b = createBlobKey(SPACE);
    expect(a.startsWith(`${SPACE}/`)).toBe(true);
    expect(isValidBlobKey(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  it.each(['', '..', 'a/b', 'a\\b', 'a.b'])('refuses the space segment %j', (spaceId) => {
    expect(() => createBlobKey(spaceId)).toThrow(InvalidBlobKeyError);
  });

  it.each(BAD_KEYS)('rejects the key %j', (key) => {
    expect(isValidBlobKey(key)).toBe(false);
  });
});

/** The contract every BlobStore shares (Req 56.5). */
function describeContract(name: string, make: () => BlobStore): void {
  describe(`${name} contract`, () => {
    it('round-trips put, get, and delete', async () => {
      const store = make();
      const key = createBlobKey(SPACE);
      const bytes = new Uint8Array([0, 1, 2, 250, 255]);
      await store.put(key, bytes);
      expect(await store.get(key)).toEqual(bytes);
      const replacement = new Uint8Array([9, 9]);
      await store.put(key, replacement);
      expect(await store.get(key)).toEqual(replacement);
      await store.delete(key);
      expect(await store.get(key)).toBeNull();
    });

    it('returns null for a missing key and deletes a missing key without error', async () => {
      const store = make();
      const key = createBlobKey(SPACE);
      expect(await store.get(key)).toBeNull();
      await expect(store.delete(key)).resolves.toBeUndefined();
    });

    it('keeps blobs of different keys apart, including an empty blob', async () => {
      const store = make();
      const a = createBlobKey(SPACE);
      const b = createBlobKey('other-space');
      await store.put(a, new Uint8Array([1]));
      await store.put(b, new Uint8Array());
      expect(await store.get(a)).toEqual(new Uint8Array([1]));
      expect(await store.get(b)).toEqual(new Uint8Array());
    });

    it('rejects keys with `..` or path separators in put, get, and delete', async () => {
      const store = make();
      for (const key of BAD_KEYS) {
        await expect(store.put(key, new Uint8Array([1]))).rejects.toThrow(InvalidBlobKeyError);
        await expect(store.get(key)).rejects.toThrow(InvalidBlobKeyError);
        await expect(store.delete(key)).rejects.toThrow(InvalidBlobKeyError);
      }
    });
  });
}

describeContract('MemoryBlobStore', () => new MemoryBlobStore());

describe('MemoryBlobStore', () => {
  it('copies bytes in and out', async () => {
    const store = new MemoryBlobStore();
    const key = createBlobKey(SPACE);
    const bytes = new Uint8Array([1, 2, 3]);
    await store.put(key, bytes);
    bytes[0] = 99;
    const read = await store.get(key);
    expect(read).toEqual(new Uint8Array([1, 2, 3]));
    read![1] = 99;
    expect(await store.get(key)).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe('LocalDiskBlobStore', () => {
  let base: string;
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'hollowmere-blobs-'));
    base = path.join(root, 'base');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describeContract('LocalDiskBlobStore', () => new LocalDiskBlobStore(path.join(base, 'c')));

  it('stores each blob as `<base>/<spaceId>/<uuid>` and leaves no temporary file', async () => {
    const store = new LocalDiskBlobStore(base);
    const key = createBlobKey(SPACE);
    await store.put(key, new Uint8Array([7]));
    const [, uuid] = key.split('/');
    expect(await readdir(base)).toEqual([SPACE]);
    expect(await readdir(path.join(base, SPACE))).toEqual([uuid]);
  });

  it('never touches a file outside the base directory', async () => {
    const store = new LocalDiskBlobStore(base);
    await mkdir(base, { recursive: true });
    for (const key of BAD_KEYS) {
      await expect(store.put(key, new Uint8Array([1]))).rejects.toThrow(InvalidBlobKeyError);
    }
    expect((await readdir(root)).sort()).toEqual(['base']);
    expect(await readdir(base)).toEqual([]);
  });

  it('writes atomically: concurrent readers see a whole old or whole new blob', async () => {
    const store = new LocalDiskBlobStore(base);
    const key = createBlobKey(SPACE);
    const versions = [1, 2, 3, 4].map((n) => new Uint8Array(256 * 1024).fill(n));
    await store.put(key, versions[0]!);
    const reads: Promise<Uint8Array | null>[] = [];
    const writes: Promise<void>[] = [];
    for (const version of versions.slice(1)) {
      writes.push(store.put(key, version));
      for (let i = 0; i < 5; i += 1) reads.push(store.get(key));
    }
    // Windows may refuse a rename while a reader holds the target open; such a write
    // fails as a whole and leaves the previous blob in place, which is still atomic.
    await Promise.allSettled(writes);
    for (const read of await Promise.all(reads)) {
      expect(read).not.toBeNull();
      expect(versions.some((v) => Buffer.from(v).equals(Buffer.from(read!)))).toBe(true);
    }
    expect(await readdir(path.join(base, SPACE))).toEqual([key.split('/')[1]]);
  });

  it('removes the temporary file and keeps the target when the final rename fails', async () => {
    const store = new LocalDiskBlobStore(base);
    const key = createBlobKey(SPACE);
    const [, uuid] = key.split('/');
    // A non-empty directory at the target path makes the rename fail.
    await mkdir(path.join(base, SPACE, uuid!, 'occupied'), { recursive: true });
    await expect(store.put(key, new Uint8Array([1, 2]))).rejects.toThrow();
    expect(await readdir(path.join(base, SPACE))).toEqual([uuid]);
  });
});

interface FakeS3 extends S3CommandSender {
  sent: S3BlobCommand[];
}

function fakeS3(respond: (command: S3BlobCommand) => unknown): FakeS3 {
  const sent: S3BlobCommand[] = [];
  return {
    sent,
    async send(command) {
      sent.push(command);
      return respond(command);
    },
  };
}

describe('S3BlobStore (fake client, no network)', () => {
  it('sends PutObject with the bucket, key, bytes, and an opaque content type', async () => {
    const client = fakeS3(() => ({}));
    const store = new S3BlobStore(client, 'hollowmere-attachments');
    const key = createBlobKey(SPACE);
    const bytes = new Uint8Array([1, 2, 3]);
    await store.put(key, bytes);
    expect(client.sent).toHaveLength(1);
    const command = client.sent[0]!;
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toEqual({
      Bucket: 'hollowmere-attachments',
      Key: key,
      Body: bytes,
      ContentLength: 3,
      ContentType: 'application/octet-stream',
    });
  });

  it('sends GetObject and returns the body bytes', async () => {
    const bytes = new Uint8Array([4, 5]);
    const client = fakeS3(() => ({ Body: { transformToByteArray: async () => bytes } }));
    const store = new S3BlobStore(client, 'bucket-a');
    const key = createBlobKey(SPACE);
    expect(await store.get(key)).toEqual(bytes);
    expect(client.sent[0]).toBeInstanceOf(GetObjectCommand);
    expect(client.sent[0]!.input).toEqual({ Bucket: 'bucket-a', Key: key });
  });

  it('maps NoSuchKey and a 404 to null and rethrows other errors', async () => {
    const key = createBlobKey(SPACE);
    const noSuchKey = fakeS3(() => {
      throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
    });
    expect(await new S3BlobStore(noSuchKey, 'bucket-a').get(key)).toBeNull();
    const notFound = fakeS3(() => {
      throw Object.assign(new Error('missing'), { $metadata: { httpStatusCode: 404 } });
    });
    expect(await new S3BlobStore(notFound, 'bucket-a').get(key)).toBeNull();
    const denied = fakeS3(() => {
      throw Object.assign(new Error('denied'), { name: 'AccessDenied' });
    });
    await expect(new S3BlobStore(denied, 'bucket-a').get(key)).rejects.toThrow('denied');
  });

  it('sends DeleteObject for the key', async () => {
    const client = fakeS3(() => ({}));
    const key = createBlobKey(SPACE);
    await new S3BlobStore(client, 'bucket-a').delete(key);
    expect(client.sent[0]).toBeInstanceOf(DeleteObjectCommand);
    expect(client.sent[0]!.input).toEqual({ Bucket: 'bucket-a', Key: key });
  });

  it('sends nothing for an invalid key', async () => {
    const client = fakeS3(() => ({}));
    const store = new S3BlobStore(client, 'bucket-a');
    for (const key of BAD_KEYS) {
      await expect(store.put(key, new Uint8Array([1]))).rejects.toThrow(InvalidBlobKeyError);
      await expect(store.get(key)).rejects.toThrow(InvalidBlobKeyError);
      await expect(store.delete(key)).rejects.toThrow(InvalidBlobKeyError);
    }
    expect(client.sent).toEqual([]);
  });

  it('builds the SDK client from the config without contacting S3', async () => {
    const client = createS3Client({
      bucket: 'bucket-a',
      region: 'auto',
      endpoint: 'http://localhost:9000',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'example-secret' },
    });
    expect(await client.config.region()).toBe('auto');
    expect(client.config.forcePathStyle).toBe(true);
    const credentials = await client.config.credentials();
    expect(credentials.accessKeyId).toBe('AKIDEXAMPLE');
    client.destroy();

    const aws = createS3Client({
      bucket: 'b-1',
      region: 'us-east-1',
      endpoint: null,
      credentials: null,
    });
    expect(aws.config.forcePathStyle).toBe(false);
    aws.destroy();
  });
});
