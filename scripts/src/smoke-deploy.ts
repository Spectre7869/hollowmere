/**
 * Post-deploy smoke test (Req 34.9, 34.10). Run with
 * `npm run smoke:deploy -- https://hollowmere.example.com` or with `HOLLOWMERE_PUBLIC_URL` set.
 *
 * It checks the served HTML plus the entry bundle, not a full browser render: no JavaScript
 * runs, so a bundle that loads but throws at start-up still passes. The checks, in order:
 *
 * 1. `GET /` and an Invite_Link-style `GET /s/<random-id>` each answer 200 `text/html` that
 *    contains the app root (`<div id="root">`) and a module entry script under `/_app/`
 *    (the loader page the CloudFront viewer-request function serves for both paths).
 * 2. `GET` each entry script answers 200 with a JavaScript content type and a non-empty body.
 * 3. World_Server health through the public origin. The server's liveness route is `/health`
 *    and nothing under `/api/*` is a health check, so the script asks for `/colyseus/health`:
 *    with same-origin routing, CloudFront sends `/colyseus/*` to the World_Server and the
 *    viewer-request function strips the prefix (deploy/client/main.tf, viewer-request.js).
 *    A 404 means the server is not routed under the public origin (cross-origin mode), so the
 *    check is skipped with a note; any other non-200 answer (such as a 502 from CloudFront when
 *    the server is down) fails.
 *
 * Every request has a timeout. Each result is printed, and the exit code is non-zero if a URL
 * is missing or not https, or if any check fails. The check logic is pure with an injectable
 * `fetch`; only `main` touches the network, environment, and process.
 */
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { err, ok, type Result } from '@hollowmere/shared';

/** Environment variable read when no URL is given on the command line. */
export const PUBLIC_URL_ENV = 'HOLLOWMERE_PUBLIC_URL';

/** Per-request timeout, covering both the response headers and the body. */
export const DEFAULT_TIMEOUT_MS = 10_000;

/** Path the World_Server's `/health` is reachable at under same-origin routing. */
export const HEALTH_PATH = '/colyseus/health';

/** The subset of the Fetch API `Response` the checks read. */
export interface SmokeResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

/** The subset of the Fetch API `fetch` the checks call. */
export type SmokeFetch = (
  url: string,
  init: { signal: AbortSignal; redirect: 'follow' },
) => Promise<SmokeResponse>;

export type CheckStatus = 'pass' | 'fail' | 'skip';

export interface CheckResult {
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface SmokeOptions {
  /** Public https origin, as returned by `parsePublicUrl`. */
  origin: string;
  fetch: SmokeFetch;
  timeoutMs?: number;
  /** Id used for the Invite_Link-style path; defaults to a random Space id. */
  spaceId?: string;
}

const USAGE =
  'Usage: npm run smoke:deploy -- https://<public-host>  ' +
  `(or set ${PUBLIC_URL_ENV}=https://<public-host>)`;

/**
 * Picks the public URL from the first non-flag CLI argument, else from `HOLLOWMERE_PUBLIC_URL`,
 * and returns its https origin. Rejects a missing URL, an unparsable URL, and any scheme other
 * than https.
 */
export function parsePublicUrl(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Result<string> {
  const fromArgs = args.find((a) => a !== '--' && a.trim() !== '');
  const raw = (fromArgs ?? env[PUBLIC_URL_ENV] ?? '').trim();
  if (raw === '') {
    return err('url', `No public URL given. ${USAGE}`);
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return err('url', `"${raw}" is not a valid URL. ${USAGE}`);
  }
  if (url.protocol !== 'https:') {
    return err('url', `The public URL must use https, got "${url.protocol}" in "${raw}".`);
  }
  if (url.username !== '' || url.password !== '') {
    return err('url', 'The public URL must not contain credentials.');
  }
  return ok(url.origin);
}

/** A random Invite_Link-style Space id (22 base64url characters, like the server's ids). */
export function randomSpaceId(): string {
  return randomBytes(16).toString('base64url');
}

/** Media type of a `Content-Type` header, lowercased, without parameters. */
function mediaType(res: SmokeResponse): string {
  return (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
}

const JS_TYPES = new Set([
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
]);

const APP_ROOT = /<div\b[^>]*\bid\s*=\s*["']?root["'\s>]/i;
const SCRIPT_TAG = /<script\b([^>]*)>/gi;
const SRC_ATTR = /\bsrc\s*=\s*["']([^"']+)["']/i;
const MODULE_TYPE = /\btype\s*=\s*["']?module["'\s]?/i;

/**
 * Finds the module entry script under `/_app/` in the loader HTML. Returns its path, or an
 * error naming what was found instead.
 */
export function findEntryScript(html: string): Result<string> {
  const sources: string[] = [];
  for (const match of html.matchAll(SCRIPT_TAG)) {
    const attrs = match[1] ?? '';
    const src = SRC_ATTR.exec(attrs)?.[1];
    if (src === undefined) continue;
    sources.push(src);
    if (MODULE_TYPE.test(attrs) && src.startsWith('/_app/') && /\.m?js$/.test(src)) {
      return ok(src);
    }
  }
  const found = sources.length === 0 ? 'no script with a src' : `only ${sources.join(', ')}`;
  return err('entry', `no module entry script under /_app/ (found ${found})`);
}

/** Runs `fetch` and reads the body, failing if both do not finish within `timeoutMs`. */
async function timedGet(
  doFetch: SmokeFetch,
  url: string,
  timeoutMs: number,
): Promise<Result<{ res: SmokeResponse; body: string }>> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((done) => {
    timer = setTimeout(() => {
      controller.abort();
      done('timeout');
    }, timeoutMs);
  });
  const request = (async () => {
    const res = await doFetch(url, { signal: controller.signal, redirect: 'follow' });
    return { res, body: await res.text() };
  })();
  try {
    const outcome = await Promise.race([request, timeout]);
    if (outcome === 'timeout') {
      request.catch(() => undefined); // the aborted request rejects later; nobody waits for it
      return err('timeout', `timed out after ${timeoutMs} ms`);
    }
    return ok(outcome);
  } catch (e) {
    return err('network', `request failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    clearTimeout(timer);
  }
}

const pass = (name: string, detail: string): CheckResult => ({ name, status: 'pass', detail });
const fail = (name: string, detail: string): CheckResult => ({ name, status: 'fail', detail });
const skip = (name: string, detail: string): CheckResult => ({ name, status: 'skip', detail });

/** Checks that `path` serves the loader HTML; returns the result and the entry script path. */
export async function checkLoaderPage(
  origin: string,
  path: string,
  doFetch: SmokeFetch,
  timeoutMs: number,
): Promise<{ result: CheckResult; entry?: string }> {
  const name = `loader HTML at ${path}`;
  const got = await timedGet(doFetch, origin + path, timeoutMs);
  if (!got.ok) return { result: fail(name, got.error.message) };
  const { res, body } = got.value;
  if (res.status !== 200) return { result: fail(name, `expected status 200, got ${res.status}`) };
  const type = mediaType(res);
  if (type !== 'text/html') {
    return { result: fail(name, `expected text/html, got "${type || 'no content type'}"`) };
  }
  if (!APP_ROOT.test(body))
    return { result: fail(name, 'no app root <div id="root"> in the HTML') };
  const entry = findEntryScript(body);
  if (!entry.ok) return { result: fail(name, entry.error.message) };
  return {
    result: pass(name, `200 text/html, app root, entry ${entry.value}`),
    entry: entry.value,
  };
}

/** Checks that the entry script is served as non-empty JavaScript. */
export async function checkEntryScript(
  origin: string,
  path: string,
  doFetch: SmokeFetch,
  timeoutMs: number,
): Promise<CheckResult> {
  const name = `entry script ${path}`;
  const got = await timedGet(doFetch, origin + path, timeoutMs);
  if (!got.ok) return fail(name, got.error.message);
  const { res, body } = got.value;
  if (res.status !== 200) return fail(name, `expected status 200, got ${res.status}`);
  const type = mediaType(res);
  if (!JS_TYPES.has(type)) {
    return fail(name, `expected a JavaScript content type, got "${type || 'no content type'}"`);
  }
  if (body.trim() === '') return fail(name, 'the script body is empty');
  return pass(name, `200 ${type}, ${body.length} characters`);
}

/** Checks World_Server liveness through the public origin; skips when it is not routed there. */
export async function checkServerHealth(
  origin: string,
  doFetch: SmokeFetch,
  timeoutMs: number,
): Promise<CheckResult> {
  const name = `World_Server health at ${HEALTH_PATH}`;
  const got = await timedGet(doFetch, origin + HEALTH_PATH, timeoutMs);
  if (!got.ok) return fail(name, got.error.message);
  const { res, body } = got.value;
  if (res.status === 404) {
    return skip(
      name,
      'not routed under the public origin (404); cross-origin mode, so check the ' +
        "World_Server's own https://<server-host>/health instead",
    );
  }
  if (res.status !== 200) return fail(name, `expected status 200, got ${res.status}`);
  let status: unknown;
  try {
    status = (JSON.parse(body) as { status?: unknown }).status;
  } catch {
    return fail(name, 'the response is not JSON');
  }
  if (status !== 'ok') return fail(name, `expected {"status":"ok"}, got ${body.slice(0, 80)}`);
  return pass(name, '200 {"status":"ok"}');
}

/** Runs every check in order and returns all results. */
export async function runSmokeChecks(options: SmokeOptions): Promise<CheckResult[]> {
  const { origin, fetch: doFetch } = options;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const spaceId = options.spaceId ?? randomSpaceId();

  const results: CheckResult[] = [];
  const entries = new Set<string>();
  for (const path of ['/', `/s/${spaceId}`]) {
    const page = await checkLoaderPage(origin, path, doFetch, timeoutMs);
    results.push(page.result);
    if (page.entry !== undefined) entries.add(page.entry);
  }
  if (entries.size === 0) {
    results.push(fail('entry script', 'no loader page named an entry script to fetch'));
  }
  for (const entry of entries) {
    results.push(await checkEntryScript(origin, entry, doFetch, timeoutMs));
  }
  results.push(await checkServerHealth(origin, doFetch, timeoutMs));
  return results;
}

/** True when no check failed (skips are allowed). */
export function allPassed(results: readonly CheckResult[]): boolean {
  return results.every((r) => r.status !== 'fail');
}

/** One printable line per result. */
export function formatResult(result: CheckResult): string {
  return `${result.status.toUpperCase().padEnd(4)}  ${result.name}: ${result.detail}`;
}

async function main(): Promise<void> {
  const parsed = parsePublicUrl(process.argv.slice(2), process.env);
  if (!parsed.ok) {
    console.error(`smoke:deploy: ${parsed.error.message}`);
    process.exitCode = 2;
    return;
  }
  const origin = parsed.value;
  console.log(
    `smoke:deploy: checking ${origin} (served HTML plus entry bundle, no browser render)`,
  );
  const results = await runSmokeChecks({ origin, fetch: (url, init) => fetch(url, init) });
  for (const result of results) {
    (result.status === 'fail' ? console.error : console.log)(formatResult(result));
  }
  const failed = results.filter((r) => r.status === 'fail').length;
  if (failed > 0) {
    console.error(`smoke:deploy: ${failed} check(s) failed`);
    process.exitCode = 1;
    return;
  }
  console.log('smoke:deploy: all checks passed');
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) void main();
