import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { knockAreasAvailable } from './knock';
import { parseMapFile } from './map';

const parsed = parseMapFile(
  readFileSync(new URL('../../assets/maps/hollowmere-office.json', import.meta.url), 'utf8'),
  'hollowmere-office.json',
);
if (!parsed.ok) throw new Error(parsed.error.message);
const office = parsed.value;

const names = (col: number, row: number) =>
  knockAreasAvailable(office, { col, row }).map((a) => a.name);

// The Library's Door_Tiles on the office map are (25,12) and (26,12).
describe('knockAreasAvailable on the Hollowmere Office map', () => {
  it('offers The Library to an Avatar just below the Library doorway', () => {
    expect(names(25, 13)).toEqual(['The Library']);
    expect(names(26, 12)).toEqual(['The Library']);
  });

  it('offers nothing to an Avatar inside The Library, even beside its door', () => {
    expect(names(25, 11)).toEqual([]);
    expect(names(20, 5)).toEqual([]);
  });

  it('offers nothing far from every private door', () => {
    expect(names(30, 38)).toEqual([]);
    expect(names(30, 20)).toEqual([]);
  });

  it('counts a diagonal neighbor of a Door_Tile as within 1 Tile', () => {
    // (24,13) is diagonal to Door_Tile (25,12): Chebyshev 1, Manhattan 2.
    expect(names(24, 13)).toEqual(['The Library']);
    // (23,13) is 2 Tiles from the nearest Door_Tile.
    expect(names(23, 13)).toEqual([]);
  });
});
