import { describe, expect, it } from 'vitest';
import {
  HEALTH_PATH,
  PUBLIC_URL_ENV,
  allPassed,
  findEntryScript,
  parsePublicUrl,
  runSmokeChecks,
  type CheckResult,
  type SmokeFetch,
  type SmokeResponse,
} from './smoke-deploy';

const ORIGIN = 'https://hollowmere.example.com';
const SPACE_ID = 'AbCdEfGhIjKlMnOpQrStUv';
const ENTRY = '/_app/index-D3xY9kQ1.js';

/** Loader HTML as `vite build` writes it. */
const LOADER_HTML = `<!doctype html>
<html lang="en">
  <head>
    <title>Hollowmere</title>
    <script type="module" crossorigin src="${ENTRY}"></script>
    <link rel="modulepreload" crossorigin href="/_app/react-Bq1.js">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

interface FakeRoute {
  status: number;
  type?: string;
  body?: string;
  /** Never answers, so only the timeout can end the request. */
  hang?: boolean;
}

function response(route: FakeRoute): SmokeResponse {
  return {
    status: route.status,
    headers: {
      get: (name) => (name.toLowerCase() === 'content-type' ? (route.type ?? null) : null),
    },
    text: async () => route.body ?? '',
  };
}

/** A fake fetch serving the healthy deployment, with per-path overrides. */
function fakeFetch(overrides: Record<string, FakeRoute> = {}): {
  fetch: SmokeFetch;
  requested: string[];
} {
  const html: FakeRoute = { status: 200, type: 'text/html; charset=utf-8', body: LOADER_HTML };
  const routes: Record<string, FakeRoute> = {
    '/': html,
    [`/s/${SPACE_ID}`]: html,
    [ENTRY]: { status: 200, type: 'text/javascript', body: 'console.log("boo")' },
    [HEALTH_PATH]: { status: 200, type: 'application/json', body: '{"status":"ok"}' },
    ...overrides,
  };
  const requested: string[] = [];
  const fetch: SmokeFetch = (url, init) => {
    const path = url.slice(ORIGIN.length);
    requested.push(path);
    const route = routes[path] ?? { status: 404, type: 'application/xml', body: '<Error/>' };
    if (route.hang) {
      return new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
    return Promise.resolve(response(route));
  };
  return { fetch, requested };
}

const run = (fetch: SmokeFetch, timeoutMs = 1000) =>
  runSmokeChecks({ origin: ORIGIN, fetch, timeoutMs, spaceId: SPACE_ID });

const byName = (results: CheckResult[], fragment: string) =>
  results.find((r) => r.name.includes(fragment));

describe('parsePublicUrl', () => {
  it('takes the CLI argument first, then the environment variable, and returns the origin', () => {
    expect(parsePublicUrl(['--', `${ORIGIN}/s/abc`], {})).toEqual({ ok: true, value: ORIGIN });
    expect(parsePublicUrl([], { [PUBLIC_URL_ENV]: `${ORIGIN}/` })).toEqual({
      ok: true,
      value: ORIGIN,
    });
  });

  it('rejects a missing URL with usage text', () => {
    const res = parsePublicUrl([], {});
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/No public URL given.*smoke:deploy/);
  });

  it('rejects non-https and unparsable URLs', () => {
    for (const raw of ['http://hollowmere.example.com', 'ftp://x.example.com', 'not a url']) {
      const res = parsePublicUrl([raw], {});
      expect(res.ok).toBe(false);
    }
    const http = parsePublicUrl(['http://hollowmere.example.com'], {});
    if (!http.ok) expect(http.error.message).toContain('must use https');
  });
});

describe('findEntryScript', () => {
  it('finds the module script under /_app/', () => {
    expect(findEntryScript(LOADER_HTML)).toEqual({ ok: true, value: ENTRY });
  });

  it('reports a dev-server or missing entry', () => {
    const dev = findEntryScript('<script type="module" src="/src/main.tsx"></script>');
    expect(dev.ok).toBe(false);
    if (!dev.ok) expect(dev.error.message).toContain('/src/main.tsx');
  });
});

describe('runSmokeChecks', () => {
  it('passes a healthy deployment and fetches /, the invite path, the entry, and health', async () => {
    const { fetch, requested } = fakeFetch();
    const results = await run(fetch);
    expect(results.map((r) => r.status)).toEqual(['pass', 'pass', 'pass', 'pass']);
    expect(allPassed(results)).toBe(true);
    expect(requested).toEqual(['/', `/s/${SPACE_ID}`, ENTRY, HEALTH_PATH]);
  });

  it('fails a 404 on the invite path', async () => {
    const { fetch } = fakeFetch({ [`/s/${SPACE_ID}`]: { status: 404, type: 'text/html' } });
    const results = await run(fetch);
    expect(byName(results, '/s/')).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('404'),
    });
    expect(allPassed(results)).toBe(false);
  });

  it('fails an entry script served with the wrong content type', async () => {
    const { fetch } = fakeFetch({ [ENTRY]: { status: 200, type: 'text/html', body: LOADER_HTML } });
    const results = await run(fetch);
    expect(byName(results, ENTRY)).toMatchObject({
      status: 'fail',
      detail: expect.stringContaining('JavaScript content type'),
    });
    expect(allPassed(results)).toBe(false);
  });

  it('fails when the loader HTML has no entry script', async () => {
    const noEntry: FakeRoute = { status: 200, type: 'text/html', body: '<div id="root"></div>' };
    const { fetch, requested } = fakeFetch({ '/': noEntry, [`/s/${SPACE_ID}`]: noEntry });
    const results = await run(fetch);
    expect(byName(results, 'at /')).toMatchObject({ status: 'fail' });
    expect(byName(results, 'at /')!.detail).toContain('no module entry script');
    expect(byName(results, 'entry script')).toMatchObject({ status: 'fail' });
    expect(requested).not.toContain(ENTRY);
    expect(allPassed(results)).toBe(false);
  });

  it('fails a request that does not answer within the timeout', async () => {
    const { fetch } = fakeFetch({ '/': { status: 200, hang: true } });
    const results = await run(fetch, 20);
    expect(byName(results, 'at /')).toMatchObject({
      status: 'fail',
      detail: 'timed out after 20 ms',
    });
    expect(allPassed(results)).toBe(false);
  });

  it('skips the health check with a note when the server is not routed (404)', async () => {
    const { fetch } = fakeFetch({ [HEALTH_PATH]: { status: 404, type: 'application/xml' } });
    const results = await run(fetch);
    expect(byName(results, 'health')).toMatchObject({
      status: 'skip',
      detail: expect.stringContaining('not routed'),
    });
    expect(allPassed(results)).toBe(true);
  });

  it('fails the health check when CloudFront cannot reach the server (502)', async () => {
    const { fetch } = fakeFetch({ [HEALTH_PATH]: { status: 502, type: 'text/html' } });
    const results = await run(fetch);
    expect(byName(results, 'health')).toMatchObject({ status: 'fail' });
  });
});
