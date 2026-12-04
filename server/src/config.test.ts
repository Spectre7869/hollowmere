import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_PORT,
  MAX_TRUST_PROXY_HOPS,
  parseServerConfig,
  parseJoinRole,
  parseMediaMode,
  parseStoreMode,
  type ServerEnv,
} from './config';

const VALID: ServerEnv = {
  DATABASE_URL: 'postgresql://hollowmere:s3cret-db-pass@localhost:5432/hollowmere',
  LIVEKIT_URL: 'wss://livekit.example.test',
  LIVEKIT_API_KEY: 'APIkey123',
  LIVEKIT_API_SECRET: 'super-secret-livekit-value',
  PORT: '3000',
};

function without(name: string): ServerEnv {
  return { ...VALID, [name]: undefined };
}

describe('parseServerConfig', () => {
  it('returns the parsed config for a complete environment', () => {
    expect(parseServerConfig(VALID)).toEqual({
      ok: true,
      value: {
        port: 3000,
        databaseUrl: VALID['DATABASE_URL'],
        livekit: {
          url: VALID['LIVEKIT_URL'],
          apiKey: VALID['LIVEKIT_API_KEY'],
          apiSecret: VALID['LIVEKIT_API_SECRET'],
        },
        allowedOrigins: DEFAULT_ALLOWED_ORIGINS,
        trustProxy: 0,
        publicOrigin: null,
        blobStore: { kind: 'disk', directory: null },
      },
    });
  });

  it('parses PUBLIC_ORIGIN as an origin and rejects anything else', () => {
    const ok = parseServerConfig({ ...VALID, PUBLIC_ORIGIN: ' https://hollowmere.example.test/ ' });
    expect(ok.ok && ok.value.publicOrigin).toBe('https://hollowmere.example.test');
    for (const value of ['example.test', 'ftp://x.test', 'https://x.test/app']) {
      const result = parseServerConfig({ ...VALID, PUBLIC_ORIGIN: value });
      expect(!result.ok && result.error.field).toBe('PUBLIC_ORIGIN');
    }
  });

  it.each([
    [undefined, 0],
    ['', 0],
    ['0', 0],
    [' 1 ', 1],
    [String(MAX_TRUST_PROXY_HOPS), MAX_TRUST_PROXY_HOPS],
  ])('parses TRUST_PROXY %j as %d hops', (value, hops) => {
    const result = parseServerConfig({ ...VALID, TRUST_PROXY: value });
    expect(result.ok && result.value.trustProxy).toBe(hops);
  });

  it.each(['true', '-1', '1.5', 'loopback', '10.0.0.0/8', String(MAX_TRUST_PROXY_HOPS + 1)])(
    'rejects TRUST_PROXY %j',
    (value) => {
      expect(parseServerConfig({ ...VALID, TRUST_PROXY: value })).toEqual({
        ok: false,
        error: {
          field: 'TRUST_PROXY',
          message: `TRUST_PROXY must be a proxy hop count from 0 to ${MAX_TRUST_PROXY_HOPS}`,
        },
      });
    },
  );

  it('parses ALLOWED_ORIGINS as a trimmed comma-separated origin list', () => {
    const result = parseServerConfig({
      ...VALID,
      ALLOWED_ORIGINS: ' https://hollowmere.example.test/ , http://localhost:5173 ',
    });
    expect(result.ok && result.value.allowedOrigins).toEqual([
      'https://hollowmere.example.test',
      'http://localhost:5173',
    ]);
  });

  it.each(['localhost:5173', 'ftp://x.test', 'https://x.test/app', 'https://x.test?q=1', 'a,,b'])(
    'rejects ALLOWED_ORIGINS %j',
    (value) => {
      expect(parseServerConfig({ ...VALID, ALLOWED_ORIGINS: value })).toEqual({
        ok: false,
        error: {
          field: 'ALLOWED_ORIGINS',
          message: 'ALLOWED_ORIGINS must be a comma-separated list of http:// or https:// origins',
        },
      });
    },
  );

  it('defaults PORT when it is unset or blank', () => {
    for (const port of [undefined, '', '  ']) {
      const result = parseServerConfig({ ...VALID, PORT: port });
      expect(result.ok && result.value.port).toBe(DEFAULT_PORT);
    }
  });

  it.each(['DATABASE_URL', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'])(
    'rejects a missing or blank %s',
    (name) => {
      for (const env of [without(name), { ...VALID, [name]: '   ' }]) {
        expect(parseServerConfig(env)).toEqual({
          ok: false,
          error: { field: name, message: `${name} is required` },
        });
      }
    },
  );

  it('reports the first failing variable in a fixed order', () => {
    const result = parseServerConfig({});
    expect(!result.ok && result.error.field).toBe('DATABASE_URL');
    const noLivekit = parseServerConfig({ DATABASE_URL: VALID['DATABASE_URL'] });
    expect(!noLivekit.ok && noLivekit.error.field).toBe('LIVEKIT_URL');
  });

  it.each(['not a url', 'mysql://user@localhost/db', 'https://localhost/db', 'postgresql://'])(
    'rejects DATABASE_URL %j',
    (value) => {
      const result = parseServerConfig({ ...VALID, DATABASE_URL: value });
      expect(result).toEqual({
        ok: false,
        error: { field: 'DATABASE_URL', message: 'DATABASE_URL must be a postgresql:// URL' },
      });
    },
  );

  it('accepts the postgres:// alias for DATABASE_URL', () => {
    expect(parseServerConfig({ ...VALID, DATABASE_URL: 'postgres://u:p@db:5432/x' }).ok).toBe(true);
  });

  it.each([
    'ws://localhost:7880',
    'wss://lk.example.test',
    'http://localhost:7880',
    'https://lk.example.test',
  ])('accepts LIVEKIT_URL %j', (value) => {
    expect(parseServerConfig({ ...VALID, LIVEKIT_URL: value }).ok).toBe(true);
  });

  it.each(['localhost:7880', 'ftp://lk.example.test', 'livekit'])(
    'rejects LIVEKIT_URL %j',
    (value) => {
      const result = parseServerConfig({ ...VALID, LIVEKIT_URL: value });
      expect(!result.ok && result.error.field).toBe('LIVEKIT_URL');
    },
  );

  it.each(['0', '65536', '-1', '80.5', 'abc', '3e3'])('rejects PORT %j', (value) => {
    expect(parseServerConfig({ ...VALID, PORT: value })).toEqual({
      ok: false,
      error: { field: 'PORT', message: 'PORT must be an integer from 1 to 65535' },
    });
  });

  it.each(['1', '65535'])('accepts boundary PORT %j', (value) => {
    const result = parseServerConfig({ ...VALID, PORT: value });
    expect(result.ok && result.value.port).toBe(Number(value));
  });

  it('never puts a secret value in an error message', () => {
    const secrets = ['s3cret-db-pass', 'super-secret-livekit-value', 'APIkey123'];
    const failures = [
      { ...VALID, DATABASE_URL: 'mysql://root:s3cret-db-pass@localhost/db' },
      { ...VALID, LIVEKIT_URL: 'ftp://super-secret-livekit-value' },
      { ...VALID, LIVEKIT_API_SECRET: '' },
      { ...VALID, PORT: 'APIkey123' },
    ];
    for (const env of failures) {
      const result = parseServerConfig(env);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        for (const secret of secrets) expect(result.error.message).not.toContain(secret);
      }
    }
  });
});

describe('parseServerConfig Blob_Store settings', () => {
  const S3: ServerEnv = {
    ...VALID,
    HOLLOWMERE_BLOB_STORE: 's3',
    S3_BUCKET: 'hollowmere-attachments',
    S3_REGION: 'eu-west-1',
  };

  function blobStore(env: ServerEnv, options?: { requireDatabase?: boolean }) {
    const result = parseServerConfig(env, options);
    return result.ok ? result.value.blobStore : result.error;
  }

  it('defaults to memory in the in-memory store mode and to disk otherwise', () => {
    expect(blobStore(without('DATABASE_URL'), { requireDatabase: false })).toEqual({
      kind: 'memory',
    });
    expect(blobStore(VALID)).toEqual({ kind: 'disk', directory: null });
    expect(blobStore({ ...VALID, HOLLOWMERE_BLOB_STORE: '  ' })).toEqual({
      kind: 'disk',
      directory: null,
    });
  });

  it('reads an explicit mode and the disk directory', () => {
    expect(blobStore({ ...VALID, HOLLOWMERE_BLOB_STORE: 'memory' })).toEqual({ kind: 'memory' });
    expect(
      blobStore(
        { ...VALID, HOLLOWMERE_BLOB_STORE: 'disk', HOLLOWMERE_BLOB_DIR: ' /var/lib/blobs ' },
        { requireDatabase: false },
      ),
    ).toEqual({ kind: 'disk', directory: '/var/lib/blobs' });
  });

  it('rejects unknown modes, a NUL in the directory, and memory in production', () => {
    expect(blobStore({ ...VALID, HOLLOWMERE_BLOB_STORE: 'ftp' })).toEqual({
      field: 'HOLLOWMERE_BLOB_STORE',
      message: 'HOLLOWMERE_BLOB_STORE must be memory, disk, or s3',
    });
    expect(blobStore({ ...VALID, HOLLOWMERE_BLOB_DIR: 'a\u0000b' })).toMatchObject({
      field: 'HOLLOWMERE_BLOB_DIR',
    });
    expect(
      blobStore({ ...VALID, HOLLOWMERE_BLOB_STORE: 'memory', NODE_ENV: 'production' }),
    ).toMatchObject({ field: 'HOLLOWMERE_BLOB_STORE' });
    expect(blobStore({ ...VALID, NODE_ENV: 'production' })).toEqual({
      kind: 'disk',
      directory: null,
    });
  });

  it('reads the s3 settings with optional endpoint and credentials', () => {
    expect(blobStore(S3)).toEqual({
      kind: 's3',
      bucket: 'hollowmere-attachments',
      region: 'eu-west-1',
      endpoint: null,
      credentials: null,
    });
    expect(
      blobStore({
        ...S3,
        S3_ENDPOINT: 'http://localhost:9000',
        S3_ACCESS_KEY_ID: 'AKIDEXAMPLE',
        S3_SECRET_ACCESS_KEY: 'example-s3-secret',
      }),
    ).toEqual({
      kind: 's3',
      bucket: 'hollowmere-attachments',
      region: 'eu-west-1',
      endpoint: 'http://localhost:9000',
      credentials: { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'example-s3-secret' },
    });
  });

  it.each([
    [{ S3_BUCKET: undefined }, 'S3_BUCKET'],
    [{ S3_BUCKET: 'Bad_Bucket' }, 'S3_BUCKET'],
    [{ S3_BUCKET: 'ab' }, 'S3_BUCKET'],
    [{ S3_REGION: '' }, 'S3_REGION'],
    [{ S3_REGION: 'us east' }, 'S3_REGION'],
    [{ S3_ENDPOINT: 'localhost:9000' }, 'S3_ENDPOINT'],
    [{ S3_ENDPOINT: 'ftp://s3.example.test' }, 'S3_ENDPOINT'],
    [{ S3_ENDPOINT: 'https://key:secret@s3.example.test' }, 'S3_ENDPOINT'],
    [{ S3_ACCESS_KEY_ID: 'AKIDEXAMPLE' }, 'S3_SECRET_ACCESS_KEY'],
    [{ S3_SECRET_ACCESS_KEY: 'example-s3-secret' }, 'S3_ACCESS_KEY_ID'],
  ])('rejects the s3 settings %j naming %s', (overrides, field) => {
    expect(blobStore({ ...S3, ...overrides })).toMatchObject({ field });
  });

  it('never puts an S3 secret in an error message', () => {
    const secret = 'example-s3-secret';
    for (const overrides of [
      { S3_SECRET_ACCESS_KEY: secret },
      { S3_ENDPOINT: `https://key:${secret}@s3.example.test` },
      { S3_BUCKET: secret.toUpperCase(), S3_ACCESS_KEY_ID: 'a', S3_SECRET_ACCESS_KEY: secret },
    ]) {
      const result = parseServerConfig({ ...S3, ...overrides });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.message.toLowerCase()).not.toContain(secret);
    }
  });
});

describe('parseMediaMode', () => {
  it('defaults to LiveKit and allows off outside production only', () => {
    expect(parseMediaMode({})).toEqual({ ok: true, value: 'livekit' });
    expect(parseMediaMode({ HOLLOWMERE_MEDIA: 'livekit' })).toEqual({ ok: true, value: 'livekit' });
    expect(parseMediaMode({ HOLLOWMERE_MEDIA: 'off' })).toEqual({ ok: true, value: 'off' });
    expect(parseMediaMode({ HOLLOWMERE_MEDIA: 'off', NODE_ENV: 'production' }).ok).toBe(false);
    expect(parseMediaMode({ HOLLOWMERE_MEDIA: 'jitsi' }).ok).toBe(false);
  });
});

describe('parseJoinRole (Req 58.7)', () => {
  it('defaults to GUEST when unset or empty', () => {
    expect(parseJoinRole({})).toEqual({ ok: true, value: 'GUEST' });
    expect(parseJoinRole({ HOLLOWMERE_JOIN_ROLE: '  ' })).toEqual({ ok: true, value: 'GUEST' });
  });

  it('accepts GUEST and MEMBER', () => {
    expect(parseJoinRole({ HOLLOWMERE_JOIN_ROLE: 'GUEST' })).toEqual({ ok: true, value: 'GUEST' });
    expect(parseJoinRole({ HOLLOWMERE_JOIN_ROLE: ' MEMBER ' })).toEqual({
      ok: true,
      value: 'MEMBER',
    });
  });

  it('rejects any other value, naming the variable and the allowed values', () => {
    for (const value of ['ADMIN', 'OWNER', 'member', 'guest', 'x']) {
      const result = parseJoinRole({ HOLLOWMERE_JOIN_ROLE: value });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.field).toBe('HOLLOWMERE_JOIN_ROLE');
        expect(result.error.message).toBe('HOLLOWMERE_JOIN_ROLE must be GUEST or MEMBER');
      }
    }
  });
});

describe('parseStoreMode', () => {
  it('defaults to PostgreSQL', () => {
    expect(parseStoreMode({})).toEqual({ ok: true, value: 'postgres' });
    expect(parseStoreMode({ HOLLOWMERE_STORE: 'postgres' })).toEqual({
      ok: true,
      value: 'postgres',
    });
  });

  it('allows the in-memory store outside production only', () => {
    expect(parseStoreMode({ HOLLOWMERE_STORE: 'memory' })).toEqual({ ok: true, value: 'memory' });
    const refused = parseStoreMode({ HOLLOWMERE_STORE: 'memory', NODE_ENV: 'production' });
    expect(refused.ok).toBe(false);
  });

  it('rejects unknown modes', () => {
    expect(parseStoreMode({ HOLLOWMERE_STORE: 'sqlite' }).ok).toBe(false);
  });

  it('lets the memory mode run without DATABASE_URL, but still validates a given one', () => {
    const env = without('DATABASE_URL');
    expect(parseServerConfig(env).ok).toBe(false);
    const memory = parseServerConfig(env, { requireDatabase: false });
    expect(memory.ok && memory.value.databaseUrl).toBeNull();
    const bad = parseServerConfig(
      { ...VALID, DATABASE_URL: 'mysql://x' },
      { requireDatabase: false },
    );
    expect(bad.ok).toBe(false);
  });
});
