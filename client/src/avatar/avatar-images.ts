/**
 * Decoded Avatar layer images, cached by path, with tinted variants cached by path and tint.
 * Loading goes through the allowlisted AssetLoader; decoding and tinting are injected so the
 * cache works the same in the browser and in tests.
 */
import type { Result } from '@hollowmere/shared';

export interface AvatarImageDeps<Img> {
  /** Fetches image bytes (normally `AssetLoader.loadImage`). */
  load(path: string): Promise<Result<Blob>>;
  decode(blob: Blob): Promise<Img>;
  /** Returns a copy of `image` with the tint's color swap applied, or null if none applies. */
  tint(image: Img, tintId: string): Img | null;
  /** Called once per image that fails to load or decode. */
  onError?(path: string, message: string): void;
}

export type ImageListener = () => void;

export class AvatarImageCache<Img> {
  private readonly images = new Map<string, Img>();
  private readonly tinted = new Map<string, Img>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  private readonly listeners = new Set<ImageListener>();

  constructor(private readonly deps: AvatarImageDeps<Img>) {}

  /** The image for `path`, tinted with `tintId` when given; undefined until it is loaded. */
  get(path: string, tintId: string | null = null): Img | undefined {
    const base = this.images.get(path);
    if (base === undefined || tintId === null) return base;
    const key = `${path}|${tintId}`;
    let image = this.tinted.get(key);
    if (image === undefined) {
      image = this.deps.tint(base, tintId) ?? base;
      this.tinted.set(key, image);
    }
    return image;
  }

  has(path: string): boolean {
    return this.images.has(path);
  }

  /** Loads every path not yet loaded or loading; resolves when all have settled. */
  preload(paths: readonly string[]): Promise<void> {
    return Promise.all(paths.map((p) => this.loadOne(p))).then(() => undefined);
  }

  /** Called after each image finishes loading. */
  subscribe = (listener: ImageListener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private loadOne(path: string): Promise<void> {
    if (this.images.has(path) || this.failed.has(path)) return Promise.resolve();
    const existing = this.pending.get(path);
    if (existing !== undefined) return existing;
    const job = (async () => {
      try {
        const blob = await this.deps.load(path);
        if (!blob.ok) throw new Error(blob.error.message);
        this.images.set(path, await this.deps.decode(blob.value));
      } catch (cause) {
        this.failed.add(path);
        this.deps.onError?.(path, cause instanceof Error ? cause.message : String(cause));
        return;
      } finally {
        this.pending.delete(path);
      }
      for (const listener of [...this.listeners]) listener();
    })();
    this.pending.set(path, job);
    return job;
  }
}
