import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { err, ok, parseMapFile, type Result } from '@hollowmere/shared';

/** The only Template in P0 (Req 2.1, 2.7). */
export const HOLLOWMERE_OFFICE_TEMPLATE = 'Hollowmere Office';

/** The Hollowmere Office Template Map_File in the repository's generated assets. */
export const HOLLOWMERE_OFFICE_MAP_PATH = fileURLToPath(
  new URL('../../assets/maps/hollowmere-office.json', import.meta.url),
);

/**
 * Validated Template Map_File documents keyed by Template name. Each document is
 * deep-frozen, so a Space can only get a copy of it, never the original.
 */
export type TemplateCatalog = ReadonlyMap<string, unknown>;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * Builds a catalog entry from a Map_File's text. The text must pass `parseMapFile`;
 * the stored document is the file's own JSON, so a Space's copy is the Map_File as shipped.
 */
export function templateFromMapText(
  templateName: string,
  mapText: string,
  fileName: string,
): Result<[string, unknown]> {
  const parsed = parseMapFile(mapText, fileName);
  if (!parsed.ok) return parsed;
  return ok([templateName, deepFreeze(JSON.parse(mapText) as unknown)]);
}

/** Reads and validates every Template's Map_File once, at startup. */
export async function loadTemplateCatalog(
  officeMapPath: string = HOLLOWMERE_OFFICE_MAP_PATH,
): Promise<Result<TemplateCatalog>> {
  let text: string;
  try {
    text = await readFile(officeMapPath, 'utf8');
  } catch {
    return err(
      'template',
      `Template "${HOLLOWMERE_OFFICE_TEMPLATE}" Map_File could not be read; run npm run assets`,
    );
  }
  const entry = templateFromMapText(HOLLOWMERE_OFFICE_TEMPLATE, text, 'hollowmere-office.json');
  if (!entry.ok) return entry;
  return ok(new Map([entry.value]));
}
