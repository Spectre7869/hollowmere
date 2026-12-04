/**
 * `npm run dev:server`: starts the World_Server for local development with no database and
 * no LiveKit server. It fills in defaults for any variable that is not already set, then runs
 * the server's own `dev` script (`tsx watch`). Works the same in PowerShell, cmd, and bash.
 *
 * The defaults are local-development values only: the in-memory store (data is lost on
 * restart), media off (no LiveKit tokens), and obviously fake LiveKit settings that the
 * config parser still requires. Set any of these variables yourself to override them; to use
 * PostgreSQL and LiveKit, run `npm run dev -w @hollowmere/server` with `server/.env` instead.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Env = Readonly<Record<string, string | undefined>>;

/** Local-only defaults. None of these is a real credential. */
export const DEV_DEFAULTS: Readonly<Record<string, string>> = {
  HOLLOWMERE_STORE: 'memory',
  HOLLOWMERE_MEDIA: 'off',
  LIVEKIT_URL: 'ws://localhost:7880',
  LIVEKIT_API_KEY: 'dev-not-a-real-key',
  LIVEKIT_API_SECRET: 'dev-not-a-real-secret-dev-not-a-real-secret',
};

/** Returns `env` with each default added where the variable is unset or blank. */
export function withDevDefaults(env: Env): Record<string, string | undefined> {
  const result: Record<string, string | undefined> = { ...env };
  for (const [name, value] of Object.entries(DEV_DEFAULTS)) {
    if ((result[name]?.trim() ?? '') === '') result[name] = value;
  }
  return result;
}

function main(): void {
  if (process.env['NODE_ENV'] === 'production') {
    console.error('dev:server is for local development only and refuses NODE_ENV=production.');
    process.exit(1);
  }
  // Fixed command line, no user input: the shell is needed to find npm.cmd on Windows.
  const child = spawn('npm run dev -w @hollowmere/server', {
    shell: true,
    stdio: 'inherit',
    env: withDevDefaults(process.env),
  });
  const stop = (signal: NodeJS.Signals): void => {
    child.kill(signal);
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));
  child.on('exit', (code) => process.exit(code ?? 0));
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) main();
