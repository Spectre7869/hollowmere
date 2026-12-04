import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { doorTiles, parseMapFile, type Area, type GameMap, type Tile } from '@hollowmere/shared';
import { doorKnockActions } from './door-knock-state';

const text = readFileSync(
  new URL('../../../assets/maps/hollowmere-office.json', import.meta.url),
  'utf8',
);
const parsed = parseMapFile(text, 'hollowmere-office.json');
if (!parsed.ok) throw new Error(parsed.error.message);
const office: GameMap = parsed.value;

const inside = (a: Area, t: Tile) =>
  t.col >= a.col && t.col < a.col + a.w && t.row >= a.row && t.row < a.row + a.h;
const ids = (tile: Tile) => doorKnockActions(office, tile).map((a) => a.areaId);

const library = office.areas.find((a) => a.name === 'The Library');
if (library === undefined) throw new Error('The office map has no Library');
const door = doorTiles(office, library)[0];
if (door === undefined) throw new Error('The Library has no Door_Tile');
// The neighbour of the door inside the room, and the one leading away from it.
const steps = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
];
const step = steps.find((d) => inside(library, { col: door.col + d.col, row: door.row + d.row }));
if (step === undefined) throw new Error('The Library door does not open into the room');
const inRoom = { col: door.col + step.col, row: door.row + step.row };
const outside1 = { col: door.col - step.col, row: door.row - step.row };
const outside2 = { col: door.col - 2 * step.col, row: door.row - 2 * step.row };

describe('doorKnockActions on the office map (Req 45.1, 45.9)', () => {
  it('offers "Knock on The Library" on its Door_Tile and 1 Tile outside it', () => {
    expect(ids(door)).toContain('The Library');
    expect(ids(outside1)).toContain('The Library');
    expect(doorKnockActions(office, outside1)).toContainEqual({
      areaId: 'The Library',
      label: 'Knock on The Library',
    });
  });

  it('offers no Library Knock inside the Library or 2 Tiles from its door', () => {
    expect(ids(inRoom)).not.toContain('The Library');
    expect(ids(outside2)).not.toContain('The Library');
  });

  it('offers nothing at the spawn, before the Map loads, or before the Tile is known', () => {
    const patch = office.areas.find((a) => a.type === 'spawn')!;
    const spawn = {
      col: patch.col + Math.floor(patch.w / 2),
      row: patch.row + Math.floor(patch.h / 2),
    };
    expect(doorKnockActions(office, spawn)).toEqual([]);
    expect(doorKnockActions(null, door)).toEqual([]);
    expect(doorKnockActions(office, null)).toEqual([]);
  });

  it('only ever offers Private_Areas that do not contain the Tile', () => {
    for (const area of office.areas.filter((a) => a.type === 'private')) {
      for (const d of doorTiles(office, area)) {
        const offered = doorKnockActions(office, d).map((a) => a.areaId);
        expect(offered).toContain(area.name);
        for (const id of offered) {
          const a = office.areas.find((x) => x.name === id)!;
          expect(a.type).toBe('private');
          expect(inside(a, d)).toBe(false);
        }
      }
    }
  });
});
