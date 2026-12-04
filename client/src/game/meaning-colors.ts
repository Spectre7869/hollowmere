/**
 * The one place the client names the two meaning color families (Req 30.5, 30.6, 30.7,
 * art-direction "Color Meaning Rules"). Game and UI code imports these instead of the raw
 * palette constants, so each family stays tied to its meaning and
 * `meaning-colors.test.ts` can check that no other client source hard-codes it.
 *
 * - Candle orange means a human or active state: the Active_Speaker candle flame, the
 *   Active_Speaker frame glow in the Portrait_Bar (CSS, `--hm-candle-orange`), and the
 *   local Avatar highlight.
 * - Ghostly cyan means a system or interactive state: the Interactive_Object glow, the
 *   "Press X" hint, and the Ghost_Path.
 *
 * Exempt from the UI rule, and exposed here as `ENVIRONMENT_LIGHT` so they still do not
 * duplicate palette names: environment light-source art (candles, lanterns,
 * jack-o'-lanterns, string lights) may use the candle colors. Aura art may use cyan, but it
 * is drawn in the generated sprite strips, not in client code.
 */
import {
  CANDLE_AMBER,
  CANDLE_ORANGE,
  EMBER_RED,
  FLAME_YELLOW,
  GHOST_GLOW,
  GHOSTLY_CYAN,
  SPIRIT_TEAL,
} from '@hollowmere/shared';

/** Human or active state. Shown only while its meaning applies. */
export const ACTIVE_COLORS = {
  /** Flame body and the Portrait_Bar glow. */
  flame: CANDLE_ORANGE,
  /** Deep flame core and outline. */
  flameDeep: EMBER_RED,
  /** Flame tip. */
  flameTip: FLAME_YELLOW,
} as const;

/** The local Avatar highlight: a small ring under the local Avatar's feet. */
export const LOCAL_AVATAR_HIGHLIGHT = {
  color: CANDLE_ORANGE,
  alpha: 0.85,
} as const;

/** System or interactive state. Shown only while its meaning applies. */
export const SYSTEM_COLORS = {
  /** Interactive_Object glow, "Press X" label fill, Ghost_Path dashes. */
  glow: GHOSTLY_CYAN,
  /** Bright highlight on a glow or dash. */
  highlight: GHOST_GLOW,
  /** Dark shade behind a cyan label. */
  shade: SPIRIT_TEAL,
} as const;

/**
 * Environment light sources (candle and jack-o'-lantern halos and rising embers). These are
 * scenery, not indicators, so the candle colors are allowed here (Req 30.5).
 */
export const ENVIRONMENT_LIGHT = {
  halo: CANDLE_AMBER,
  haloCore: FLAME_YELLOW,
} as const;
