import { describe, expect, it } from 'vitest';
import {
  LAYER_NAMES,
  areaContaining,
  collisionSet,
  inBounds,
  isWalkable,
  parseMapFile,
  printMapFile,
  privateAreaIdAt,
  type GameMap,
} from './map';

/** A 4Ã—3 map with a wall column at col 3, one bookshelf, and two Areas. */
function sampleMap(): GameMap {
  const n = 12;
  const zeros = () => new Array<number>(n).fill(0);
  const walls = zeros();
  walls[3] = 1; // (3,0)
  walls[7] = 1; // (3,1)
  walls[11] = 2; // (3,2)
  return {
    width: 4,
    height: 3,
    tileSize: 32,
    layers: {
      floor: new Array<number>(n).fill(5),
      walls,
      objects: zeros(),
      aboveAvatar: zeros(),
      effects: zeros(),
    },
    objects: [
      {
        id: 'shelf-1',
        type: 'bookshelf',
        col: 1,
        row: 0,
        w: 1,
        h: 1,
        props: { url: 'https://example.com', label: 'Docs' },
      },
    ],
    areas: [
      { name: 'Pumpkin Patch', type: 'spawn', col: 0, row: 0, w: 1, h: 3 },
      { name: 'The Library', type: 'private', col: 1, row: 1, w: 2, h: 2 },
    ],
  };
}

/** Prints the sample map, lets the caller mutate the JSON document, and returns it as text. */
interface FileObject {
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  properties?: { name: string; type: string; value: string }[];
}
interface FileLayer {
  name: string;
  type: string;
  width?: number;
  height?: number;
  data: number[];
  objects: FileObject[];
}
interface FileDoc {
  [key: string]: unknown;
  layers?: FileLayer[];
}

function mutated(edit: (doc: FileDoc) => void): string {
  const doc = JSON.parse(printMapFile(sampleMap())) as FileDoc;
  edit(doc);
  return JSON.stringify(doc);
}

function layer(doc: FileDoc, name: string): FileLayer {
  const l = (doc.layers ?? []).find((x) => x.name === name);
  if (l === undefined) throw new Error(`no layer ${name}`);
  return l;
}

function fileObject(doc: FileDoc, layerName: string, i: number): FileObject {
  const o = layer(doc, layerName).objects[i];
  if (o === undefined) throw new Error(`no object ${i} in ${layerName}`);
  return o;
}

function expectError(json: string, field: string): void {
  const r = parseMapFile(json, 'office.json');
  expect(r.ok).toBe(false);
  if (!r.ok) {
    expect(r.error.field).toBe(field);
    expect(r.error.message).toContain('office.json');
  }
}

describe('parseMapFile / printMapFile', () => {
  it('round-trips a map and prints byte-stable output', () => {
    const map = sampleMap();
    const printed = printMapFile(map);
    const parsed = parseMapFile(printed, 'office.json');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual(map);
    expect(printMapFile(parsed.value)).toBe(printed);
  });

  it('prints a Tiled-compatible document with all layers, objects, and areas', () => {
    const doc = JSON.parse(printMapFile(sampleMap()));
    expect(doc).toMatchObject({
      type: 'map',
      orientation: 'orthogonal',
      width: 4,
      height: 3,
      tilewidth: 32,
      tileheight: 32,
    });
    for (const ln of LAYER_NAMES) {
      expect(layer(doc, ln)).toMatchObject({ type: 'tilelayer', width: 4, height: 3 });
      expect(layer(doc, ln).data).toHaveLength(12);
    }
    const obj = layer(doc, 'mapObjects').objects[0];
    expect(obj).toMatchObject({
      name: 'shelf-1',
      type: 'bookshelf',
      x: 32,
      y: 0,
      width: 32,
      height: 32,
    });
    expect(obj?.properties).toEqual([
      { name: 'label', type: 'string', value: 'Docs' },
      { name: 'url', type: 'string', value: 'https://example.com' },
    ]);
    expect(layer(doc, 'areas').objects.map((a) => [a.name, a.type])).toEqual([
      ['Pumpkin Patch', 'spawn'],
      ['The Library', 'private'],
    ]);
  });

  it('prints the same bytes regardless of props insertion order', () => {
    const a = sampleMap();
    const b = sampleMap();
    b.objects[0]!.props = { label: 'Docs', url: 'https://example.com' };
    expect(printMapFile(a)).toBe(printMapFile(b));
  });

  it('treats missing object and area groups as empty', () => {
    const json = mutated((d) => {
      d.layers = (d.layers ?? []).filter((l) => l.type === 'tilelayer');
    });
    const r = parseMapFile(json, 'office.json');
    expect(r.ok && r.value.objects.length === 0 && r.value.areas.length === 0).toBe(true);
  });

  it('rejects invalid JSON', () => {
    expectError('{not json', 'json');
    expectError('[]', 'json');
  });

  it.each([0, 513, 2.5, '4', null])('rejects width %s', (w) => {
    expectError(
      mutated((d) => (d.width = w)),
      'width',
    );
  });

  it.each([0, 513])('rejects height %s', (h) => {
    expectError(
      mutated((d) => (d.height = h)),
      'height',
    );
  });

  it('accepts the 1 and 512 boundaries', () => {
    for (const size of [1, 512]) {
      const n = size * size;
      const map: GameMap = {
        width: size,
        height: size,
        tileSize: 32,
        layers: {
          floor: new Array(n).fill(0),
          walls: new Array(n).fill(0),
          objects: new Array(n).fill(0),
          aboveAvatar: new Array(n).fill(0),
          effects: new Array(n).fill(0),
        },
        objects: [],
        areas: [],
      };
      expect(parseMapFile(printMapFile(map), 'm.json').ok).toBe(true);
    }
  });

  it('rejects a tile size other than 32Ã—32', () => {
    expectError(
      mutated((d) => (d.tilewidth = 16)),
      'tilewidth',
    );
    expectError(
      mutated((d) => (d.tileheight = 64)),
      'tileheight',
    );
  });

  it('rejects a missing required layer', () => {
    expectError(
      mutated((d) => (d.layers = (d.layers ?? []).filter((l) => l.name !== 'aboveAvatar'))),
      'layers.aboveAvatar',
    );
    expectError(
      mutated((d) => delete d.layers),
      'layers',
    );
  });

  it('rejects a layer whose tile count is not width Ã— height', () => {
    expectError(
      mutated((d) => layer(d, 'effects').data.pop()),
      'layers.effects.data',
    );
    expectError(
      mutated((d) => (layer(d, 'walls').data[0] = -1)),
      'layers.walls.data',
    );
  });

  it('reports the first failing field', () => {
    expectError(
      mutated((d) => {
        d.height = 0;
        d.tilewidth = 8;
      }),
      'height',
    );
  });

  it('rejects an Area with an unknown type, naming the Area', () => {
    expectError(
      mutated((d) => (fileObject(d, 'areas', 1).type = 'secret')),
      'areas[The Library]',
    );
  });

  it('rejects an Area outside the Map bounds, naming the Area', () => {
    expectError(
      mutated((d) => (fileObject(d, 'areas', 1).width = 128)),
      'areas[The Library]',
    );
    expectError(
      mutated((d) => (fileObject(d, 'areas', 0).x = -32)),
      'areas[Pumpkin Patch]',
    );
  });

  it('rejects a MapObject outside the Map bounds, naming the MapObject', () => {
    expectError(
      mutated((d) => (fileObject(d, 'mapObjects', 0).y = 96)),
      'objects[shelf-1]',
    );
  });

  it('rejects a MapObject with an unknown type, naming the MapObject', () => {
    expectError(
      mutated((d) => (fileObject(d, 'mapObjects', 0).type = 'piano')),
      'objects[shelf-1]',
    );
  });
});

describe('map queries', () => {
  const map = sampleMap();

  it('collisionSet holds exactly the nonzero walls indices', () => {
    expect([...collisionSet(map)].sort((a, b) => a - b)).toEqual([3, 7, 11]);
  });

  it('collisionSet is identical for two independent parses of the same file', () => {
    const text = printMapFile(map);
    const a = parseMapFile(text, 'a.json');
    const b = parseMapFile(text, 'b.json');
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(collisionSet(a.value)).toEqual(collisionSet(b.value));
  });

  it('inBounds and isWalkable', () => {
    expect(inBounds(map, { col: 0, row: 0 })).toBe(true);
    expect(inBounds(map, { col: 3, row: 2 })).toBe(true);
    expect(inBounds(map, { col: 4, row: 0 })).toBe(false);
    expect(inBounds(map, { col: -1, row: 0 })).toBe(false);
    expect(inBounds(map, { col: 0.5, row: 0 })).toBe(false);
    expect(isWalkable(map, { col: 2, row: 1 })).toBe(true);
    expect(isWalkable(map, { col: 3, row: 1 })).toBe(false);
    expect(isWalkable(map, { col: 0, row: 3 })).toBe(false);
  });

  it('areaContaining and privateAreaIdAt', () => {
    expect(areaContaining(map, { col: 0, row: 2 })?.name).toBe('Pumpkin Patch');
    expect(areaContaining(map, { col: 2, row: 2 })?.name).toBe('The Library');
    expect(areaContaining(map, { col: 3, row: 0 })).toBeNull();
    expect(privateAreaIdAt(map, { col: 1, row: 1 })).toBe('The Library');
    expect(privateAreaIdAt(map, { col: 0, row: 1 })).toBeNull();
    expect(privateAreaIdAt(map, { col: 3, row: 2 })).toBeNull();
  });
});
