/**
 * Avatar_Customizer ("Summoning") state (Req 3.1, 3.6, 3.7, 3.11, 3.13). Pure: the screen
 * holds it in `useReducer` and performs the save request itself.
 *
 * Every selector always has exactly one option selected because the state always holds a
 * complete, valid Avatar_Config: it starts from the saved config or a random valid one, and
 * a selection is applied only when the id is in the catalog.
 */
import {
  CATALOG_KEY_FOR_PART,
  deserializeAvatar,
  randomAvatarConfig,
  validateAvatarConfig,
  validateDisplayName,
  type AvatarConfig,
  type AvatarPart,
  type PartCatalog,
  type RandomSource,
} from '@hollowmere/shared';

export interface CustomizerState {
  /** Name field text, as typed. */
  name: string;
  config: AvatarConfig;
  saving: boolean;
  /** Save failure message, shown until the next change or save. */
  error: string | null;
}

export type CustomizerAction =
  | { type: 'name'; name: string }
  | { type: 'select'; part: AvatarPart; id: string }
  | { type: 'randomize'; config: AvatarConfig }
  | { type: 'save-start' }
  | { type: 'save-failed'; message: string };

/** The saved Avatar_Config when it is valid for the catalog, else null. */
export function savedAvatarConfig(saved: unknown, catalog: PartCatalog): AvatarConfig | null {
  if (saved === null || saved === undefined) return null;
  const result =
    typeof saved === 'string'
      ? deserializeAvatar(saved, catalog)
      : validateAvatarConfig(saved, catalog);
  return result.ok ? result.value : null;
}

/** Preselects the saved name and config (Req 3.11), or a random valid config (Req 3.7). */
export function initialCustomizerState(
  user: { displayName: string | null; avatarConfig: unknown },
  catalog: PartCatalog,
  rng: RandomSource,
): CustomizerState {
  return {
    name: user.displayName ?? '',
    config: savedAvatarConfig(user.avatarConfig, catalog) ?? randomAvatarConfig(rng, catalog),
    saving: false,
    error: null,
  };
}

export function customizerReducer(
  catalog: PartCatalog,
  state: CustomizerState,
  action: CustomizerAction,
): CustomizerState {
  switch (action.type) {
    case 'name':
      return { ...state, name: action.name, error: null };
    case 'select': {
      const allowed: readonly string[] = catalog[CATALOG_KEY_FOR_PART[action.part]];
      if (!allowed.includes(action.id) || state.config[action.part] === action.id) return state;
      const next = validateAvatarConfig({ ...state.config, [action.part]: action.id }, catalog);
      return next.ok ? { ...state, config: next.value, error: null } : state;
    }
    case 'randomize': {
      const next = validateAvatarConfig(action.config, catalog);
      return next.ok ? { ...state, config: next.value, error: null } : state;
    }
    case 'save-start':
      return canSave(state) ? { ...state, saving: true, error: null } : state;
    case 'save-failed':
      // Keep every selection and the name; save stays enabled for a retry (Req 3.13).
      return { ...state, saving: false, error: action.message };
  }
}

/** The trimmed name when it passes the 1–32 rule (Req 3.6), else null. */
export function validName(state: CustomizerState): string | null {
  const name = validateDisplayName(state.name);
  return name.ok ? name.value : null;
}

/** Save is enabled with a valid name and no save in flight. */
export function canSave(state: CustomizerState): boolean {
  return !state.saving && validName(state) !== null;
}
