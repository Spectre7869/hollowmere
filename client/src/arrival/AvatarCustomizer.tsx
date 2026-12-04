import { useCallback, useEffect, useId, useReducer, useRef, type FormEvent } from 'react';
import {
  DISPLAY_NAME_RULE_MESSAGE,
  err,
  randomAvatarConfig,
  type AvatarConfig,
  type AvatarPart,
  type RandomSource,
} from '@hollowmere/shared';
import type { AvatarAssets } from '../avatar/avatar-assets';
import { AvatarPreview, AvatarThumb } from '../avatar/AvatarCanvas';
import { idleImagePaths, neighborImagePaths } from '../avatar/avatar-render';
import { HauntedPanel } from '../ui/HauntedPanel';
import { WaxSealButton } from '../ui/WaxSealButton';
import {
  canSave,
  customizerReducer,
  initialCustomizerState,
  validName,
  type CustomizerAction,
  type CustomizerState,
} from './customizer-state';
import { SAVE_FAILED_MESSAGE, type SaveProfile } from './profile-api';

/** Preview scale: 32-px frames drawn at 5× (160 px) with nearest-neighbor sampling. */
export const PREVIEW_SCALE = 5;
/** Option thumbnails at 2× (64 px). */
export const THUMB_SCALE = 2;

/** Shown under the name field whenever the name breaks the 1–32 rule (Req 3.6). */
export const NAME_RULE_TEXT = `Your ${DISPLAY_NAME_RULE_MESSAGE}.`;

interface SelectorOption {
  id: string;
  name: string;
}

interface SelectorSpec {
  part: AvatarPart;
  label: string;
  options: readonly SelectorOption[];
  /** Layers drawn in each option's thumbnail; empty for colour swatches. */
  thumbLayers: readonly AvatarPart[];
}

const AURA_NAMES: Readonly<Record<string, string>> = {
  none: 'None',
  wisps: 'Wisps',
  embers: 'Embers',
  coldMist: 'Cold Mist',
  greenGlow: 'Green Glow',
  bats: 'Bats',
};

/** The six selectors in Avatar_Config order (Req 3.1, 3.2). */
/** The step label in the Summoning header (Req 62.4). */
export const SUMMONING_STEP = '1 of 2';

export function selectorSpecs(avatar: AvatarAssets): SelectorSpec[] {
  const c = avatar.catalog;
  return [
    { part: 'body', label: 'Body', options: c.bodies, thumbLayers: ['body'] },
    { part: 'outfit', label: 'Outfit', options: c.outfits, thumbLayers: ['body', 'outfit'] },
    { part: 'head', label: 'Head', options: c.headwear, thumbLayers: ['body', 'head'] },
    {
      part: 'accessory',
      label: 'Accessory',
      options: c.accessories,
      thumbLayers: ['body', 'accessory'],
    },
    { part: 'tint', label: 'Tint', options: c.tints, thumbLayers: [] },
    {
      part: 'aura',
      label: 'Aura',
      options: c.auras.map((a) => ({ id: a.id, name: AURA_NAMES[a.id] ?? a.id })),
      thumbLayers: ['body', 'aura'],
    },
  ];
}

export interface AvatarCustomizerViewProps {
  state: CustomizerState;
  avatar: AvatarAssets;
  onName(name: string): void;
  onSelect(part: AvatarPart, id: string): void;
  onRandomize(): void;
  onSubmit(): void;
}

/** The Summoning screen for a given state; all behavior lives in the callbacks. */
export function AvatarCustomizerView({
  state,
  avatar,
  onName,
  onSelect,
  onRandomize,
  onSubmit,
}: AvatarCustomizerViewProps) {
  const id = useId();
  const nameId = `${id}-name`;
  const ruleId = `${id}-rule`;
  const nameOk = validName(state) !== null;
  const body = avatar.catalog.bodies.find((b) => b.id === state.config.body);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <div className="arrival-screen" data-screen="customizer">
      <HauntedPanel title="Summoning" titleId="customizer-title" wide step={SUMMONING_STEP}>
        {/* The body scrolls; the footer with Continue always stays in view (Req 62.4). */}
        <form className="arrival-card" onSubmit={submit} aria-busy={state.saving}>
          <div className="customizer arrival-card__body">
            <div className="customizer__preview">
              <div className="customizer__pedestal">
                <AvatarPreview
                  config={state.config}
                  assets={avatar}
                  scale={PREVIEW_SCALE}
                  label={`Preview: ${body?.name ?? state.config.body}`}
                />
              </div>
              <button type="button" className="haunted-button" onClick={onRandomize}>
                Randomize
              </button>
            </div>

            <div className="customizer__controls">
              <div className="haunted-form">
                <label className="haunted-form__label" htmlFor={nameId}>
                  Your name
                </label>
                <input
                  id={nameId}
                  className="haunted-form__input"
                  value={state.name}
                  maxLength={64}
                  autoComplete="nickname"
                  aria-invalid={!nameOk}
                  aria-describedby={nameOk ? undefined : ruleId}
                  onChange={(e) => onName(e.target.value)}
                />
                {!nameOk && (
                  <p id={ruleId} className="haunted-form__error" data-testid="name-rule">
                    {NAME_RULE_TEXT}
                  </p>
                )}
              </div>

              {selectorSpecs(avatar).map((spec) => {
                const selected = state.config[spec.part];
                const selectedName = spec.options.find((o) => o.id === selected)?.name ?? selected;
                return (
                  <fieldset key={spec.part} className="selector" data-part={spec.part}>
                    <legend className="selector__legend">
                      {spec.label}: <span className="selector__current">{selectedName}</span>
                    </legend>
                    <div className="selector__options">
                      {spec.options.map((option) => (
                        <label key={option.id} className="selector__option" title={option.name}>
                          <input
                            type="radio"
                            className="selector__radio"
                            name={`${id}-${spec.part}`}
                            value={option.id}
                            checked={option.id === selected}
                            onChange={() => onSelect(spec.part, option.id)}
                          />
                          <span className="selector__thumb">
                            {spec.thumbLayers.length === 0 ? (
                              <span
                                className="selector__swatch"
                                style={{ background: `var(--hm-${option.id})` }}
                              />
                            ) : (
                              <AvatarThumb
                                config={{ ...state.config, [spec.part]: option.id }}
                                layers={spec.thumbLayers}
                                assets={avatar}
                                scale={THUMB_SCALE}
                              />
                            )}
                          </span>
                          <span className="visually-hidden">{option.name}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </div>
          <div className="arrival-card__footer">
            {state.error !== null && (
              <p className="haunted-form__error" role="alert" data-testid="save-error">
                {state.error}
              </p>
            )}
            <WaxSealButton type="submit" disabled={!canSave(state)}>
              {state.saving ? 'Saving…' : 'Continue'}
            </WaxSealButton>
          </div>
        </form>
      </HauntedPanel>
    </div>
  );
}

export interface AvatarCustomizerProps {
  user: { displayName: string | null; avatarConfig: unknown };
  avatar: AvatarAssets;
  save: SaveProfile;
  /** Called after the profile is stored; the arrival flow then shows the Seance_Mirror. */
  onSaved(displayName: string, avatarConfig: AvatarConfig): void;
  rng?: RandomSource;
}

const defaultRng: RandomSource = { next: () => Math.random() };

/**
 * The Avatar_Customizer ("Summoning", Req 3): preselects the saved look or a random valid
 * one, previews it live, and saves it with the name before the Seance_Mirror.
 */
export function AvatarCustomizer({
  user,
  avatar,
  save,
  onSaved,
  rng = defaultRng,
}: AvatarCustomizerProps) {
  const parts = avatar.catalog.parts;
  const reducer = useCallback(
    (s: CustomizerState, a: CustomizerAction) => customizerReducer(parts, s, a),
    [parts],
  );
  const [state, dispatch] = useReducer(reducer, undefined, () =>
    initialCustomizerState(user, parts, rng),
  );

  // Load the current look first, then every look one selection away, so a change draws
  // from cache on the next display frame (Req 3.3).
  useEffect(() => {
    const { catalog, images } = avatar;
    void images
      .preload(idleImagePaths(catalog, state.config))
      .then(() => images.preload(neighborImagePaths(catalog, state.config)));
  }, [avatar, state.config]);

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = async () => {
    const name = validName(state);
    if (name === null || !canSave(state)) return;
    const config = state.config;
    dispatch({ type: 'save-start' });
    const saved = await save(name, config).catch(() => err('profile', SAVE_FAILED_MESSAGE));
    if (!mounted.current) return;
    if (saved.ok) onSaved(saved.value.displayName, config);
    else dispatch({ type: 'save-failed', message: saved.error.message });
  };

  return (
    <AvatarCustomizerView
      state={state}
      avatar={avatar}
      onName={(name) => dispatch({ type: 'name', name })}
      onSelect={(part, id) => dispatch({ type: 'select', part, id })}
      onRandomize={() => dispatch({ type: 'randomize', config: randomAvatarConfig(rng, parts) })}
      onSubmit={() => void submit()}
    />
  );
}
