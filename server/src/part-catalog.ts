import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { err, parsePartCatalog, type PartCatalog, type Result } from '@hollowmere/shared';

/** The generated part catalog: the single source of valid Avatar_Config part ids. */
export const PART_CATALOG_PATH = fileURLToPath(
  new URL('../../assets/characters/part-catalog.json', import.meta.url),
);

/** Reads and validates the part catalog once, at startup, like the Template catalog. */
export async function loadPartCatalog(
  path: string = PART_CATALOG_PATH,
): Promise<Result<PartCatalog>> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    return err('catalog', 'characters/part-catalog.json could not be read; run npm run assets');
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return err('catalog', 'characters/part-catalog.json is not valid JSON');
  }
  return parsePartCatalog(json);
}
