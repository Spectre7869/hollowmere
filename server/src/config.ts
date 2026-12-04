import { err, ok, type Result } from '@hollowmere/shared';

/** Server settings read from environment variables at startup. */
export interface ServerConfig {
  port: number;
  /** PostgreSQL URL; null only in the in-memory store mode, which needs no database. */
  databaseUrl: string | null;
  livekit: {
    url: string;
    apiKey: string;
    apiSecret: string;
  };
  /**
   * Browser origins allowed to call the state-changing `/api` endpoints, in
   * addition to the server's own origin (CSRF protection).
   */
  allowedOrigins: string[];
  /**
   * Number of reverse-proxy hops (such as a TLS-terminating load balancer) whose
   * `X-Forwarded-*` headers Express trusts; 0 trusts none. With 1 behind an https
   * load balancer, `req.secure` is true and the session cookie gets the Secure flag.
   */
  trustProxy: number;
  /**
   * Public origin of the client app (PUBLIC_ORIGIN), used for absolute Invite_Links.
   * Null when unset: the first allowed origin is used, then the request's own origin.
   */
  publicOrigin: string | null;
  /** Where Attachment bytes are stored (HOLLOWMERE_BLOB_STORE and its settings). */
  blobStore: BlobStoreConfig;
}

/**
 * The Blob_Store choice (Req 54.4). `memory` loses blobs on restart (development only),
 * `disk` keeps files under `directory` (null means the default `server/.blobs`), and `s3`
 * uses an S3-compatible bucket. S3 `credentials` null means the AWS default credential chain.
 */
export type BlobStoreConfig =
  | { kind: 'memory' }
  | { kind: 'disk'; directory: string | null }
  | {
      kind: 's3';
      bucket: string;
      region: string;
      endpoint: string | null;
      credentials: { accessKeyId: string; secretAccessKey: string } | null;
    };

/** Colyseus's conventional port, used when PORT is unset. */
export const DEFAULT_PORT = 2567;

/** The Vite dev server's origins, used when ALLOWED_ORIGINS is unset. */
export const DEFAULT_ALLOWED_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

const ALLOWED_ORIGINS_RULE =
  'ALLOWED_ORIGINS must be a comma-separated list of http:// or https:// origins';

export type ServerEnv = Readonly<Record<string, string | undefined>>;

const DATABASE_PROTOCOLS = new Set(['postgresql:', 'postgres:']);
const LIVEKIT_PROTOCOLS = new Set(['ws:', 'wss:', 'http:', 'https:']);

/**
 * Validates the server's environment variables in a fixed order (DATABASE_URL,
 * LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, PORT, ALLOWED_ORIGINS, TRUST_PROXY,
 * PUBLIC_ORIGIN, then the Blob_Store variables) and returns the first
 * failure. Error messages name the variable and the rule, never the value, so
 * they are safe to log even when the value is a secret. With `requireDatabase: false`
 * (the in-memory store mode) an unset DATABASE_URL gives `databaseUrl: null` and an
 * unset HOLLOWMERE_BLOB_STORE gives the memory Blob_Store; otherwise it defaults to disk.
 */
export function parseServerConfig(
  env: ServerEnv,
  options: { requireDatabase?: boolean } = {},
): Result<ServerConfig> {
  const requireDatabase = options.requireDatabase ?? true;
  const databaseUrl =
    !requireDatabase && (env['DATABASE_URL']?.trim() ?? '') === ''
      ? ok(null)
      : readUrl(env, 'DATABASE_URL', DATABASE_PROTOCOLS, 'a postgresql:// URL');
  if (!databaseUrl.ok) return databaseUrl;

  const livekitUrl = readUrl(
    env,
    'LIVEKIT_URL',
    LIVEKIT_PROTOCOLS,
    'a ws://, wss://, http://, or https:// URL',
  );
  if (!livekitUrl.ok) return livekitUrl;

  const apiKey = readRequired(env, 'LIVEKIT_API_KEY');
  if (!apiKey.ok) return apiKey;

  const apiSecret = readRequired(env, 'LIVEKIT_API_SECRET');
  if (!apiSecret.ok) return apiSecret;

  const port = readPort(env);
  if (!port.ok) return port;

  const allowedOrigins = readOrigins(env);
  if (!allowedOrigins.ok) return allowedOrigins;

  const trustProxy = readTrustProxy(env);
  if (!trustProxy.ok) return trustProxy;

  const publicOrigin = readPublicOrigin(env);
  if (!publicOrigin.ok) return publicOrigin;

  const blobStore = readBlobStore(env, requireDatabase ? 'disk' : 'memory');
  if (!blobStore.ok) return blobStore;

  return ok({
    blobStore: blobStore.value,
    publicOrigin: publicOrigin.value,
    port: port.value,
    databaseUrl: databaseUrl.value,
    livekit: { url: livekitUrl.value, apiKey: apiKey.value, apiSecret: apiSecret.value },
    allowedOrigins: allowedOrigins.value,
    trustProxy: trustProxy.value,
  });
}

/** Upper bound for TRUST_PROXY; real deployments have one or two proxy hops. */
export const MAX_TRUST_PROXY_HOPS = 10;

const TRUST_PROXY_RULE = `TRUST_PROXY must be a proxy hop count from 0 to ${MAX_TRUST_PROXY_HOPS}`;

/**
 * Only a hop count is accepted. Express's `true` would trust every
 * `X-Forwarded-For` entry, letting a client spoof its address.
 */
function readTrustProxy(env: ServerEnv): Result<number> {
  const raw = env['TRUST_PROXY']?.trim() ?? '';
  if (raw === '') return ok(0);
  if (!/^\d+$/.test(raw)) return err('TRUST_PROXY', TRUST_PROXY_RULE);
  const hops = Number(raw);
  if (hops > MAX_TRUST_PROXY_HOPS) return err('TRUST_PROXY', TRUST_PROXY_RULE);
  return ok(hops);
}

const PUBLIC_ORIGIN_RULE = 'PUBLIC_ORIGIN must be an http:// or https:// origin';

/** PUBLIC_ORIGIN is optional; when set it must be exactly an origin. */
function readPublicOrigin(env: ServerEnv): Result<string | null> {
  const raw = (env['PUBLIC_ORIGIN']?.trim() ?? '').replace(/\/$/, '');
  if (raw === '') return ok(null);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return err('PUBLIC_ORIGIN', PUBLIC_ORIGIN_RULE);
  }
  const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
  if (!isHttp || parsed.origin !== raw) return err('PUBLIC_ORIGIN', PUBLIC_ORIGIN_RULE);
  return ok(parsed.origin);
}

const BLOB_STORE_RULE = 'HOLLOWMERE_BLOB_STORE must be memory, disk, or s3';
const BLOB_DIR_RULE = 'HOLLOWMERE_BLOB_DIR must be a directory path';
const S3_BUCKET_RULE =
  'S3_BUCKET must be a bucket name of 3 to 63 lowercase letters, digits, dots, or hyphens';
const S3_REGION_RULE = 'S3_REGION must be a region name of lowercase letters, digits, or hyphens';
const S3_ENDPOINT_RULE = 'S3_ENDPOINT must be an http:// or https:// URL';
const S3_CREDENTIALS_RULE = 'S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together';

/**
 * HOLLOWMERE_BLOB_STORE (default `fallback`), then HOLLOWMERE_BLOB_DIR for disk, or
 * S3_BUCKET, S3_REGION, S3_ENDPOINT, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY for s3.
 * The memory Blob_Store is refused when NODE_ENV is production.
 */
function readBlobStore(env: ServerEnv, fallback: 'memory' | 'disk'): Result<BlobStoreConfig> {
  const raw = env['HOLLOWMERE_BLOB_STORE']?.trim() ?? '';
  const kind = raw === '' ? fallback : raw;
  if (kind === 'memory') {
    if (env['NODE_ENV'] === 'production') {
      return err(
        'HOLLOWMERE_BLOB_STORE',
        'HOLLOWMERE_BLOB_STORE=memory is not allowed when NODE_ENV is production',
      );
    }
    return ok({ kind: 'memory' });
  }
  if (kind === 'disk') {
    const directory = env['HOLLOWMERE_BLOB_DIR']?.trim() ?? '';
    if (directory.includes('\0')) return err('HOLLOWMERE_BLOB_DIR', BLOB_DIR_RULE);
    return ok({ kind: 'disk', directory: directory === '' ? null : directory });
  }
  if (kind !== 's3') return err('HOLLOWMERE_BLOB_STORE', BLOB_STORE_RULE);

  const bucket = readRequired(env, 'S3_BUCKET');
  if (!bucket.ok) return bucket;
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket.value)) {
    return err('S3_BUCKET', S3_BUCKET_RULE);
  }
  const region = readRequired(env, 'S3_REGION');
  if (!region.ok) return region;
  if (!/^[a-z0-9-]{1,64}$/.test(region.value)) return err('S3_REGION', S3_REGION_RULE);

  const endpointRaw = env['S3_ENDPOINT']?.trim() ?? '';
  let endpoint: string | null = null;
  if (endpointRaw !== '') {
    let parsed: URL;
    try {
      parsed = new URL(endpointRaw);
    } catch {
      return err('S3_ENDPOINT', S3_ENDPOINT_RULE);
    }
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    // Credentials in the URL would end up in logs and error messages; refuse them.
    if (!isHttp || parsed.host === '' || parsed.username !== '' || parsed.password !== '') {
      return err('S3_ENDPOINT', S3_ENDPOINT_RULE);
    }
    endpoint = endpointRaw;
  }

  const accessKeyId = env['S3_ACCESS_KEY_ID']?.trim() ?? '';
  const secretAccessKey = env['S3_SECRET_ACCESS_KEY']?.trim() ?? '';
  if ((accessKeyId === '') !== (secretAccessKey === '')) {
    return err(
      accessKeyId === '' ? 'S3_ACCESS_KEY_ID' : 'S3_SECRET_ACCESS_KEY',
      S3_CREDENTIALS_RULE,
    );
  }
  return ok({
    kind: 's3',
    bucket: bucket.value,
    region: region.value,
    endpoint,
    credentials: accessKeyId === '' ? null : { accessKeyId, secretAccessKey },
  });
}

/** Each entry must be exactly an origin (`scheme://host[:port]`), with no path, query, or credentials. */
function readOrigins(env: ServerEnv): Result<string[]> {
  const raw = env['ALLOWED_ORIGINS']?.trim() ?? '';
  if (raw === '') return ok([...DEFAULT_ALLOWED_ORIGINS]);
  const origins: string[] = [];
  for (const entry of raw.split(',')) {
    const value = entry.trim().replace(/\/$/, '');
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return err('ALLOWED_ORIGINS', ALLOWED_ORIGINS_RULE);
    }
    const isHttp = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    if (!isHttp || parsed.origin !== value) return err('ALLOWED_ORIGINS', ALLOWED_ORIGINS_RULE);
    origins.push(parsed.origin);
  }
  return ok(origins);
}

function readRequired(env: ServerEnv, name: string): Result<string> {
  const value = env[name]?.trim() ?? '';
  if (value === '') return err(name, `${name} is required`);
  return ok(value);
}

function readUrl(
  env: ServerEnv,
  name: string,
  protocols: Set<string>,
  rule: string,
): Result<string> {
  const value = readRequired(env, name);
  if (!value.ok) return value;
  let parsed: URL;
  try {
    parsed = new URL(value.value);
  } catch {
    return err(name, `${name} must be ${rule}`);
  }
  if (!protocols.has(parsed.protocol) || parsed.host === '') {
    return err(name, `${name} must be ${rule}`);
  }
  return ok(value.value);
}

function readPort(env: ServerEnv): Result<number> {
  const raw = env['PORT']?.trim() ?? '';
  if (raw === '') return ok(DEFAULT_PORT);
  if (!/^\d+$/.test(raw)) return err('PORT', 'PORT must be an integer from 1 to 65535');
  const port = Number(raw);
  if (port < 1 || port > 65535) return err('PORT', 'PORT must be an integer from 1 to 65535');
  return ok(port);
}

/** Whether the Media_Service talks to LiveKit. */
export type MediaMode = 'livekit' | 'off';

/**
 * Reads HOLLOWMERE_MEDIA. Unset means LiveKit. `off` issues no LiveKit tokens and makes
 * no LiveKit calls (desired peer sets are still sent), for development without a
 * LiveKit server; it is refused when NODE_ENV is production.
 */
export function parseMediaMode(env: ServerEnv): Result<MediaMode> {
  const raw = env['HOLLOWMERE_MEDIA']?.trim() ?? '';
  if (raw === '' || raw === 'livekit') return ok('livekit');
  if (raw !== 'off') return err('HOLLOWMERE_MEDIA', 'HOLLOWMERE_MEDIA must be livekit or off');
  if (env['NODE_ENV'] === 'production') {
    return err(
      'HOLLOWMERE_MEDIA',
      'HOLLOWMERE_MEDIA=off is not allowed when NODE_ENV is production',
    );
  }
  return ok('off');
}

/** The Role given to a User who joins a Space for the first time (Req 58.7). */
export type JoinRole = 'GUEST' | 'MEMBER';

const JOIN_ROLE_RULE = 'HOLLOWMERE_JOIN_ROLE must be GUEST or MEMBER';

/**
 * Reads HOLLOWMERE_JOIN_ROLE. Unset or empty means GUEST, so invite-link joiners stay
 * Guests (Req 2.4); MEMBER lets them claim desks and share screens too. Nothing else is
 * accepted, so a typo cannot silently grant more than intended.
 */
export function parseJoinRole(env: ServerEnv): Result<JoinRole> {
  const raw = env['HOLLOWMERE_JOIN_ROLE']?.trim() ?? '';
  if (raw === '' || raw === 'GUEST') return ok('GUEST');
  if (raw === 'MEMBER') return ok('MEMBER');
  return err('HOLLOWMERE_JOIN_ROLE', JOIN_ROLE_RULE);
}

/** Where the server keeps Users, Sessions, Spaces, and saved positions. */
export type StoreMode = 'postgres' | 'memory';

const STORE_RULE = 'HOLLOWMERE_STORE must be postgres or memory';

/**
 * Reads HOLLOWMERE_STORE. Unset means PostgreSQL. `memory` keeps everything in process
 * memory and loses it on restart; it is for local development and smoke tests only, so
 * it is refused when NODE_ENV is production.
 */
export function parseStoreMode(env: ServerEnv): Result<StoreMode> {
  const raw = env['HOLLOWMERE_STORE']?.trim() ?? '';
  if (raw === '' || raw === 'postgres') return ok('postgres');
  if (raw !== 'memory') return err('HOLLOWMERE_STORE', STORE_RULE);
  if (env['NODE_ENV'] === 'production') {
    return err(
      'HOLLOWMERE_STORE',
      'HOLLOWMERE_STORE=memory is not allowed when NODE_ENV is production',
    );
  }
  return ok('memory');
}
