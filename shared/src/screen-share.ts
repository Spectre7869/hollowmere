/**
 * Screen-share audience (Req 52.5, 52.6, 52.7, 52.15, 18.6).
 *
 * A Screen_Share rides the same pairwise subscription set as audio, so its
 * audience is the audio audience by construction: both are the Users paired
 * with the sharer in `desired`, the set of canonical PairKeys that
 * `computeSubscriptions` returns. That set already excludes Do Not Disturb
 * Users (Req 13.4, 18.7) and never pairs a User inside a Private_Area with one
 * outside it or in another one (Req 18.6).
 */
import { pairKey, type PairKey } from './proximity';

/**
 * The User ids paired with `userId` in `desired`, sorted, without duplicates and
 * never including `userId`. User ids must not contain `|` (the PairKey separator).
 */
export function peersOf(userId: string, desired: ReadonlySet<PairKey>): string[] {
  const out = new Set<string>();
  for (const key of desired) {
    const sep = key.indexOf('|');
    if (sep < 0) continue;
    const a = key.slice(0, sep);
    const b = key.slice(sep + 1);
    if (a === b) continue;
    // Compare with the canonical key so a malformed key never matches.
    if (key !== pairKey(a, b)) continue;
    if (a === userId) out.add(b);
    else if (b === userId) out.add(a);
  }
  return [...out].sort();
}

/** The Users who hear and see `userId` (the audio audience). */
export function audioAudience(userId: string, desired: ReadonlySet<PairKey>): string[] {
  return peersOf(userId, desired);
}

/** The Users who receive `sharerId`'s Screen_Share. Equal to `audioAudience` (Req 52.5, 52.15). */
export function screenShareAudience(sharerId: string, desired: ReadonlySet<PairKey>): string[] {
  return peersOf(sharerId, desired);
}
