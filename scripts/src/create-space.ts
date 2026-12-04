/**
 * `npm run create-space [-- <space name>]`: creates a Space on the local World_Server
 * (`POST /api/spaces`) and prints the Invite_Link URL to open in the browser. The client has
 * no create-Space screen yet, so this is how a local run gets its first Space.
 *
 * Environment: `HOLLOWMERE_CLIENT_URL` (default http://localhost:5173) is the origin the
 * invite URL is built on, and is sent as the `Origin` header the server requires.
 * `HOLLOWMERE_SERVER_URL` (default http://localhost:2567) is where the API is called.
 */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { err, ok, type Result } from '@hollowmere/shared';

export const DEFAULT_CLIENT_URL = 'http://localhost:5173';
export const DEFAULT_SERVER_URL = 'http://localhost:2567';
export const DEFAULT_SPACE_NAME = 'Hollowmere Office';

/** Joins a client origin and an Invite_Link path such as `/s/abc`. */
export function buildInviteUrl(clientUrl: string, inviteLink: string): string {
  return `${clientUrl.replace(/\/+$/, '')}/${inviteLink.replace(/^\/+/, '')}`;
}

/** Reads `inviteLink` from the `POST /api/spaces` response body. */
export function parseCreateSpaceResponse(body: unknown): Result<string> {
  if (body !== null && typeof body === 'object') {
    const link = (body as Record<string, unknown>)['inviteLink'];
    if (typeof link === 'string' && link.startsWith('/s/')) return ok(link);
  }
  return err('inviteLink', 'The server response has no Invite_Link');
}

async function main(): Promise<void> {
  const name = process.argv.slice(2).join(' ').trim() || DEFAULT_SPACE_NAME;
  const clientUrl = process.env['HOLLOWMERE_CLIENT_URL'] || DEFAULT_CLIENT_URL;
  const serverUrl = (process.env['HOLLOWMERE_SERVER_URL'] || DEFAULT_SERVER_URL).replace(
    /\/+$/,
    '',
  );
  try {
    const response = await fetch(`${serverUrl}/api/spaces`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: new URL(clientUrl).origin },
      body: JSON.stringify({ name }),
    });
    const body: unknown = await response.json().catch(() => null);
    const link = response.ok ? parseCreateSpaceResponse(body) : null;
    if (link === null || !link.ok) {
      const message =
        body !== null && typeof body === 'object'
          ? JSON.stringify(body)
          : `HTTP ${response.status}`;
      console.error(`create-space: the server refused the request: ${message}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Space "${name}" created. Open this link in your browser:`);
    console.log(buildInviteUrl(clientUrl, link.value));
  } catch (error) {
    console.error(
      `create-space: could not reach the World_Server at ${serverUrl}. Is "npm run dev:server" running? (${
        error instanceof Error ? error.message : String(error)
      })`,
    );
    process.exitCode = 1;
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) void main();
