import { useEffect, useRef } from 'react';
import type { AvatarConfig, AvatarPart } from '@hollowmere/shared';
import type { AvatarAssets } from './avatar-assets';
import { buildLayerPlan, drawLayerPlan, idleSelection, type LayerDraw } from './avatar-render';

const now = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now());

function draw(
  canvas: HTMLCanvasElement | null,
  assets: AvatarAssets,
  plan: readonly LayerDraw[],
  scale: number,
) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return false;
  return drawLayerPlan<CanvasImageSource>(
    ctx,
    plan,
    (d) => assets.images.get(d.path, d.tint),
    assets.catalog.frameSize,
    scale,
  );
}

/**
 * The layered idle Avatar facing down, animating on every display frame. The latest config is
 * read each frame, so a selection change shows on the next frame once its images are cached
 * (Req 3.3). Until every layer is loaded the previous look stays on screen.
 */
export function AvatarPreview({
  config,
  assets,
  scale,
  label,
}: {
  config: AvatarConfig;
  assets: AvatarAssets;
  scale: number;
  label: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    if (typeof requestAnimationFrame === 'undefined') return;
    const start = now();
    let handle = 0;
    const tick = () => {
      const c = configRef.current;
      const plan = buildLayerPlan(
        c,
        assets.catalog,
        idleSelection(assets.catalog, c, now() - start),
      );
      draw(canvasRef.current, assets, plan, scale);
      handle = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(handle);
  }, [assets, scale]);

  const size = assets.catalog.frameSize * scale;
  return (
    <canvas
      ref={canvasRef}
      className="avatar-canvas"
      width={size}
      height={size}
      role="img"
      aria-label={label}
    />
  );
}

/**
 * A still thumbnail of some layers of `config` (first idle frame, facing down). It redraws as
 * images arrive until every layer has been drawn.
 */
export function AvatarThumb({
  config,
  layers,
  assets,
  scale,
}: {
  config: AvatarConfig;
  layers: readonly AvatarPart[];
  assets: AvatarAssets;
  scale: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = `${config.body}|${config.outfit}|${config.head}|${config.accessory}|${config.tint}|${config.aura}|${layers.join(',')}`;

  useEffect(() => {
    const plan = buildLayerPlan(
      config,
      assets.catalog,
      { direction: 'down', animation: 'idle', frame: 0, auraFrame: 0 },
      layers,
    );
    if (draw(canvasRef.current, assets, plan, scale)) return;
    const unsubscribe = assets.images.subscribe(() => {
      if (draw(canvasRef.current, assets, plan, scale)) unsubscribe();
    });
    return unsubscribe;
    // `key` captures config and layers by value, so new arrays with equal contents do not redraw.
  }, [key, assets, scale]);

  const size = assets.catalog.frameSize * scale;
  return (
    <canvas
      ref={canvasRef}
      className="avatar-canvas"
      width={size}
      height={size}
      aria-hidden="true"
    />
  );
}
