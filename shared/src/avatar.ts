/**
 * Avatar_Config logic (Req 3.2, 3.7–3.10).
 *
 * An Avatar_Config is the six parts {body, outfit, head, accessory, tint, aura}.
 * Which part ids exist is defined by a `PartCatalog`. The catalog is passed in
 * rather than embedded, so `shared` stays pure and the generated part catalog
 * JSON under `assets/characters/` is the single source of truth for part ids.
 * Load that JSON with `parsePartCatalog`, then pass the result to
 * `deserializeAvatar`, `validateAvatarConfig`, `isValidAvatarConfig`, and
 * `randomAvatarConfig`.
 *
 * Serialization is canonical: keys are always written in the order
 * body, outfit, head, accessory, tint, aura with no whitespace, so a
 * deserialize → serialize round-trip is byte-stable.
 *
 * Tints are Hollowmere_Palette ids (kebab-case, e.g. `moss-green`). The candle
 * family is reserved for the Active_Speaker flame and the local Avatar highlight
 * (art-direction.md, Color Meaning Rules), so it is never a valid tint.
 */
import { HOLLOWMERE_PALETTE, type PaletteFamily } from './palette';
import { err, ok, type Result } from './result';
import type { RandomSource } from './spawn';

export const BODY_TYPES = [
  'bedsheet',
  'skeleton',
  'zombie',
  'vampire',
  'witch',
  'plagueDoctor',
  'porcelainDoll',
  'headlessGentleman',
] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const AURAS = ['none', 'wisps', 'embers', 'coldMist', 'greenGlow', 'bats'] as const;
export type Aura = (typeof AURAS)[number];

export interface AvatarConfig {
  body: BodyType;
  outfit: string;
  head: string;
  accessory: string;
  tint: string;
  aura: Aura;
}

/** The six Avatar_Config parts, in canonical serialization order. */
export const AVATAR_PARTS = ['body', 'outfit', 'head', 'accessory', 'tint', 'aura'] as const;
export type AvatarPart = (typeof AVATAR_PARTS)[number];

/**
 * Every selectable id per part. Key names follow the asset directories
 * (`characters/outfits`, `characters/headwear`, `characters/accessories`).
 */
export interface PartCatalog {
  bodies: readonly BodyType[];
  outfits: readonly string[];
  headwear: readonly string[];
  accessories: readonly string[];
  /** Hollowmere_Palette ids allowed as tints. */
  tints: readonly string[];
  auras: readonly Aura[];
}

export type PartCatalogKey = keyof PartCatalog;

/** Which catalog list holds the ids for each Avatar_Config part. */
export const CATALOG_KEY_FOR_PART: Readonly<Record<AvatarPart, PartCatalogKey>> = Object.freeze({
  body: 'bodies',
  outfit: 'outfits',
  head: 'headwear',
  accessory: 'accessories',
  tint: 'tints',
  aura: 'auras',
});

const CATALOG_KEYS: readonly PartCatalogKey[] = AVATAR_PARTS.map((p) => CATALOG_KEY_FOR_PART[p]);

/** Palette families that may not be used as an Avatar tint. */
export const RESERVED_TINT_FAMILIES: readonly PaletteFamily[] = Object.freeze(['candle']);

const ALLOWED_TINTS: ReadonlySet<string> = new Set(
  HOLLOWMERE_PALETTE.filter((e) => !RESERVED_TINT_FAMILIES.includes(e.family)).map((e) => e.id),
);

/** True when `id` is a Hollowmere_Palette id outside the reserved tint families. */
export function isAllowedTint(id: unknown): id is string {
  return typeof id === 'string' && ALLOWED_TINTS.has(id);
}

const BODY_SET: ReadonlySet<unknown> = new Set<unknown>(BODY_TYPES);
const AURA_SET: ReadonlySet<unknown> = new Set<unknown>(AURAS);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Reads one catalog list: an array of id strings or of objects with a string `id`. */
function parseCatalogList(value: unknown, key: PartCatalogKey): Result<string[]> {
  if (!Array.isArray(value) || value.length === 0) {
    return err(key, `${key} must be a non-empty array`);
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const id: unknown = isPlainObject(item) ? item['id'] : item;
    if (typeof id !== 'string' || id.length === 0) {
      return err(key, `${key} entries must be non-empty id strings`);
    }
    if (seen.has(id)) return err(key, `${key} lists "${id}" more than once`);
    if (key === 'bodies' && !BODY_SET.has(id)) return err(key, `unknown Body_Type "${id}"`);
    if (key === 'auras' && !AURA_SET.has(id)) return err(key, `unknown Aura "${id}"`);
    if (key === 'tints' && !isAllowedTint(id)) {
      return err(key, `tint "${id}" is not an allowed Hollowmere_Palette id`);
    }
    seen.add(id);
    ids.push(id);
  }
  return ok(ids);
}

/**
 * Validates a part catalog loaded from JSON. Each of the six lists must be a
 * non-empty array of unique ids; entries may be plain id strings or objects
 * with a string `id` (other entry fields are ignored). Other top-level keys
 * are ignored. Bodies and auras must be known ids; tints must pass `isAllowedTint`.
 */
export function parsePartCatalog(value: unknown): Result<PartCatalog> {
  if (!isPlainObject(value)) return err('catalog', 'part catalog must be a JSON object');
  const lists: Partial<Record<PartCatalogKey, string[]>> = {};
  for (const key of CATALOG_KEYS) {
    const list = parseCatalogList(value[key], key);
    if (!list.ok) return list;
    lists[key] = list.value;
  }
  return ok({
    bodies: lists.bodies as BodyType[],
    outfits: lists.outfits as string[],
    headwear: lists.headwear as string[],
    accessories: lists.accessories as string[],
    tints: lists.tints as string[],
    auras: lists.auras as Aura[],
  });
}

/**
 * Validates an already-parsed value as an Avatar_Config (Req 3.10). The value
 * must be an object with exactly the six parts, each a string id listed in the
 * catalog. The first failing part is named in the error field; a non-object
 * or an extra key fails with field `avatarConfig`.
 */
export function validateAvatarConfig(value: unknown, catalog: PartCatalog): Result<AvatarConfig> {
  if (!isPlainObject(value)) return err('avatarConfig', 'Avatar_Config must be a JSON object');
  for (const part of AVATAR_PARTS) {
    if (!hasOwn(value, part)) return err(part, `${part} is missing`);
    const id = value[part];
    if (typeof id !== 'string') return err(part, `${part} must be a string id`);
    const allowed: readonly string[] = catalog[CATALOG_KEY_FOR_PART[part]];
    if (!allowed.includes(id)) return err(part, `unknown ${part} "${id}"`);
    if (part === 'tint' && !isAllowedTint(id)) return err(part, `tint "${id}" is not allowed`);
  }
  for (const key of Object.keys(value)) {
    if (!(AVATAR_PARTS as readonly string[]).includes(key)) {
      return err('avatarConfig', `unexpected field "${key}"`);
    }
  }
  return ok({
    body: value['body'] as BodyType,
    outfit: value['outfit'] as string,
    head: value['head'] as string,
    accessory: value['accessory'] as string,
    tint: value['tint'] as string,
    aura: value['aura'] as Aura,
  });
}

/** True when `c` is a valid Avatar_Config for `catalog`. */
export function isValidAvatarConfig(c: unknown, catalog: PartCatalog): c is AvatarConfig {
  return validateAvatarConfig(c, catalog).ok;
}

/** Canonical JSON with all six parts in fixed order (Req 3.8). */
export function serializeAvatar(c: AvatarConfig): string {
  return JSON.stringify({
    body: c.body,
    outfit: c.outfit,
    head: c.head,
    accessory: c.accessory,
    tint: c.tint,
    aura: c.aura,
  });
}

/**
 * Parses and validates serialized Avatar_Config JSON (Req 3.9, 3.10). Invalid
 * JSON fails with field `avatarConfig`; missing or unknown parts fail with the
 * part name as the field.
 */
export function deserializeAvatar(s: string, catalog: PartCatalog): Result<AvatarConfig> {
  if (typeof s !== 'string') return err('avatarConfig', 'Avatar_Config must be a JSON string');
  let parsed: unknown;
  try {
    parsed = JSON.parse(s);
  } catch {
    return err('avatarConfig', 'Avatar_Config is not valid JSON');
  }
  return validateAvatarConfig(parsed, catalog);
}

function pick<T>(list: readonly T[], rng: RandomSource, key: PartCatalogKey): T {
  if (list.length === 0) throw new RangeError(`part catalog ${key} is empty`);
  const r = rng.next();
  const raw = Number.isFinite(r) ? Math.floor(r * list.length) : 0;
  return list[Math.min(list.length - 1, Math.max(0, raw))] as T;
}

/**
 * A random valid Avatar_Config for the Avatar_Customizer's default selection
 * (Req 3.7). Draws one `rng.next()` per part in canonical order. Every catalog
 * list must be non-empty (any catalog from `parsePartCatalog` is); an empty
 * list is a programming error and throws `RangeError`. Out-of-range rng values
 * are clamped to a valid index.
 */
export function randomAvatarConfig(rng: RandomSource, catalog: PartCatalog): AvatarConfig {
  return {
    body: pick(catalog.bodies, rng, 'bodies'),
    outfit: pick(catalog.outfits, rng, 'outfits'),
    head: pick(catalog.headwear, rng, 'headwear'),
    accessory: pick(catalog.accessories, rng, 'accessories'),
    tint: pick(catalog.tints, rng, 'tints'),
    aura: pick(catalog.auras, rng, 'auras'),
  };
}
