import { useImageUrl } from '../ui/assets-context';

/**
 * The arrival loader (Req 1.1): a lantern swinging through drifting fog. The lantern frame
 * and glow are CSS in palette colors; the candle inside and the fog are generated assets.
 * It renders on the first React commit, so it shows as soon as the app script runs.
 */
export function LanternLoader() {
  const fog = useImageUrl('tiles/effects/fog.png');
  const candle = useImageUrl('tiles/objects/candle.png');
  const fogStyle = fog === undefined ? undefined : { backgroundImage: fog };
  return (
    <div className="lantern-loader" role="status" aria-live="polite" data-screen="loader">
      <div className="lantern-loader__fog lantern-loader__fog--back" style={fogStyle} />
      <div className="lantern" aria-hidden="true">
        <span className="lantern__ring" />
        <span className="lantern__cap" />
        <span className="lantern__glass">
          <span className="lantern__glow" />
          <span
            className="lantern__candle"
            style={candle === undefined ? undefined : { backgroundImage: candle }}
          />
        </span>
        <span className="lantern__base" />
      </div>
      <div className="lantern-loader__fog lantern-loader__fog--front" style={fogStyle} />
      <p className="lantern-loader__text">Lighting the way to Hollowmere…</p>
    </div>
  );
}
