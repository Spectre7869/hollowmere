/**
 * Client media configuration read at build time.
 *
 * `VITE_LIVEKIT_URL` is the LiveKit signal URL (ws://, wss://, http://, or https://). In
 * development it defaults to a local LiveKit server at `ws://localhost:7880`. A production
 * build without it, or with an invalid value, has no media: the World still works and the
 * User sees one notice that voice and video are unavailable.
 */

/** LiveKit URL used in development when `VITE_LIVEKIT_URL` is unset. */
export const DEV_LIVEKIT_URL = 'ws://localhost:7880';

const LIVEKIT_PROTOCOLS = new Set(['ws:', 'wss:', 'http:', 'https:']);

/** The LiveKit URL from the build environment, or null when media is not configured. */
export function resolveLiveKitUrl(raw: string | undefined, dev: boolean): string | null {
  const value = raw?.trim() ?? '';
  if (value === '') return dev ? DEV_LIVEKIT_URL : null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (!LIVEKIT_PROTOCOLS.has(parsed.protocol) || parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  return value;
}
