/**
 * Cross-process mutual exclusion for the Asset_Generator and the asset check.
 *
 * The lock is an exclusive file (`assets.lock`, next to `assets/`) created with
 * the `wx` flag and holding the owner's PID. A waiter polls until the file is
 * gone. A lock is stale, and removed, when its owner PID is dead or the file is
 * older than `staleMs`.
 */
import { closeSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';

export interface LockOptions {
  /** Longest time to wait for the lock. Default 120 s. */
  timeoutMs?: number;
  /** Delay between attempts. Default 200 ms. */
  pollMs?: number;
  /** Age after which a lock is considered abandoned. Default 10 minutes. */
  staleMs?: number;
}

export const DEFAULT_LOCK_TIMEOUT_MS = 120_000;
export const DEFAULT_LOCK_POLL_MS = 200;
export const DEFAULT_LOCK_STALE_MS = 10 * 60_000;

export function lockPathFor(assetsDir: string): string {
  return `${assetsDir}.lock`;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function readOwnerPid(lockPath: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(lockPath, 'utf8').trim(), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM means the process exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Removes the lock when its owner is gone or it is too old. Returns true if removed. */
function clearIfStale(lockPath: string, staleMs: number): boolean {
  let ageMs: number;
  try {
    ageMs = Date.now() - statSync(lockPath).mtimeMs;
  } catch {
    return false; // already released
  }
  const pid = readOwnerPid(lockPath);
  const ownerDead = pid !== null && pid !== process.pid && !isProcessAlive(pid);
  if (!ownerDead && ageMs <= staleMs) return false;
  // Re-read just before deleting so a lock taken over in the meantime is kept.
  if (readOwnerPid(lockPath) !== pid) return false;
  rmSync(lockPath, { force: true });
  return true;
}

function lockHeld(lockPath: string, staleMs: number): boolean {
  try {
    statSync(lockPath);
  } catch {
    return false;
  }
  return !clearIfStale(lockPath, staleMs);
}

function timeoutError(lockPath: string, timeoutMs: number): Error {
  return new Error(
    `timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${lockPath}; ` +
      'another asset run is still active (delete the file if no run is in progress)',
  );
}

/** Waits until no lock file exists (used by readers such as the asset check). */
export async function waitForLockClear(lockPath: string, options: LockOptions = {}): Promise<void> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_LOCK_POLL_MS;
  const staleMs = options.staleMs ?? DEFAULT_LOCK_STALE_MS;
  const deadline = Date.now() + timeoutMs;
  while (lockHeld(lockPath, staleMs)) {
    if (Date.now() >= deadline) throw timeoutError(lockPath, timeoutMs);
    await sleep(pollMs);
  }
}

/** Acquires the lock, waiting for the holder to finish. Returns a release function. */
export async function acquireLock(
  lockPath: string,
  options: LockOptions = {},
): Promise<() => void> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_LOCK_POLL_MS;
  const staleMs = options.staleMs ?? DEFAULT_LOCK_STALE_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const fd = openSync(lockPath, 'wx');
      try {
        writeSync(fd, String(process.pid));
      } finally {
        closeSync(fd);
      }
      return () => rmSync(lockPath, { force: true });
    } catch (e) {
      // EPERM/EACCES can occur on Windows while the holder deletes the file.
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'EEXIST' && code !== 'EPERM' && code !== 'EACCES') throw e;
    }
    if (clearIfStale(lockPath, staleMs)) continue;
    if (Date.now() >= deadline) throw timeoutError(lockPath, timeoutMs);
    await sleep(pollMs);
  }
}
