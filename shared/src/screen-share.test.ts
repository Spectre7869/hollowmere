import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseMapFile, privateAreaIdAt, type GameMap } from './map';
import {
  DEFAULT_PROXIMITY_CONFIG,
  computeSubscriptions,
  dist,
  pairKey,
  type PairKey,
  type Presence,
} from './proximity';
import { audioAudience, screenShareAudience } from './screen-share';
import type { Status } from './validation';

const parsed = parseMapFile(
  readFileSync(new URL('../../assets/maps/hollowmere-office.json', import.meta.url), 'utf8'),
  'hollowmere-office.json',
);
if (!parsed.ok) throw new Error(parsed.error.message);
const officeMap: GameMap = parsed.value;
const privateNames = officeMap.areas.filter((a) => a.type === 'private').map((a) => a.name);
const cfg = DEFAULT_PROXIMITY_CONFIG;

const STATUSES: Status[] = ['available', 'busy', 'away', 'dnd'];

/** The Private_Area a Presence is in, by the same rule the decision uses. */
function areaOf(p: Presence): string | null {
  if (p.inPrivateAreaId === undefined) return privateAreaIdAt(officeMap, p);
  return p.inPrivateAreaId === null || p.inPrivateAreaId === '' ? null : p.inPrivateAreaId;
}

interface Scenario {
  presences: Presence[];
  previous: Set<PairKey>;
}

const tileArb = fc.record({
  col: fc.integer({ min: 0, max: officeMap.width - 1 }),
  row: fc.integer({ min: 0, max: officeMap.height - 1 }),
});

/** Positions are either anywhere on the map or in a tight cluster, so close pairs are common. */
const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({
    ids: fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{1,6}$/), { minLength: 0, maxLength: 8 }),
    centre: tileArb,
  })
  .chain(({ ids, centre }) => {
    const presenceArb = (userId: string): fc.Arbitrary<Presence> =>
      fc
        .record({
          userId: fc.constant(userId),
          pos: fc.oneof(
            tileArb,
            fc.record({
              col: fc
                .integer({ min: -5, max: 5 })
                .map((d) => Math.min(officeMap.width - 1, Math.max(0, centre.col + d))),
              row: fc
                .integer({ min: -5, max: 5 })
                .map((d) => Math.min(officeMap.height - 1, Math.max(0, centre.row + d))),
            }),
          ),
          status: fc.oneof(
            { weight: 3, arbitrary: fc.constant<Status>('available') },
            { weight: 2, arbitrary: fc.constantFrom(...STATUSES) },
          ),
          // Mostly derived from the Map; sometimes an explicit Private_Area id, none, or ''.
          area: fc.oneof(
            { weight: 6, arbitrary: fc.constant<string | null | undefined>(undefined) },
            { weight: 1, arbitrary: fc.constantFrom<string | null>(null, '', ...privateNames) },
          ),
        })
        .map(({ userId: id, pos, status, area }): Presence => ({
          userId: id,
          col: pos.col,
          row: pos.row,
          status,
          ...(area === undefined ? {} : { inPrivateAreaId: area }),
        }));

    const allPairs: PairKey[] = [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) allPairs.push(pairKey(ids[i]!, ids[j]!));
    }
    return fc.record({
      presences: fc.tuple(...ids.map(presenceArb)).map((x) => x as Presence[]),
      previous: fc.subarray(allPairs).map((keys) => new Set<PairKey>(keys)),
    });
  });

describe('screen-share audience (real computeSubscriptions on the office map)', () => {
  it('sanity: the office map has Private_Areas to exercise', () => {
    expect(privateNames.length).toBeGreaterThan(0);
  });

  // Feature: hollowmere, Property 72: Screen-share audience equals audio audience
  // **Validates: Requirements 52.5, 52.6, 52.7, 52.15, 18.6**
  it('Property 72: Screen-share audience equals audio audience', () => {
    let pairsSeen = 0;
    let privatePairsSeen = 0;
    fc.assert(
      fc.property(scenarioArb, ({ presences, previous }) => {
        const desired = computeSubscriptions(presences, officeMap, cfg, previous);
        const byId = new Map(presences.map((p) => [p.userId, p]));

        for (const u of presences) {
          const shareAud = screenShareAudience(u.userId, desired);
          const audioAud = audioAudience(u.userId, desired);

          // The two audiences are equal.
          expect(shareAud).toEqual(audioAud);

          // Never the sharer; no duplicates.
          expect(shareAud).not.toContain(u.userId);
          expect(new Set(shareAud).size).toBe(shareAud.length);

          // A DND sharer has no audience (Req 52.7).
          if (u.status === 'dnd') expect(shareAud).toEqual([]);

          for (const vId of shareAud) {
            const v = byId.get(vId);
            // Every recipient is a present User.
            expect(v).toBeDefined();
            if (!v) continue;
            pairsSeen++;

            // Never a DND recipient.
            expect(v.status).not.toBe('dnd');

            // Symmetric membership.
            expect(screenShareAudience(vId, desired)).toContain(u.userId);

            // Same Private_Area, or both outside every one (Req 18.6).
            expect(areaOf(v)).toBe(areaOf(u));

            if (areaOf(u) !== null) {
              privatePairsSeen++;
            } else {
              // Outside: within the Disconnect_Radius, and beyond the Proximity_Radius only by hysteresis.
              const d = dist(u, v);
              expect(d).toBeLessThanOrEqual(cfg.disconnectRadius);
              if (d > cfg.proximityRadius) expect(previous.has(pairKey(u.userId, vId))).toBe(true);
            }
          }

          // Anyone who is not in the audience is not paired with U in `desired`.
          for (const v of presences) {
            if (v.userId === u.userId) continue;
            expect(desired.has(pairKey(u.userId, v.userId))).toBe(shareAud.includes(v.userId));
          }
        }
      }),
      { numRuns: 300 },
    );
    // The generator must reach non-empty audiences, in and out of Private_Areas.
    expect(pairsSeen).toBeGreaterThan(0);
    expect(privatePairsSeen).toBeGreaterThan(0);
  });
});
