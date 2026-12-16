import {patternImage, shapeMask, variantImage, workImage} from './assets';
import type {Work} from './types';

export type WorkAppearance = Pick<Work, 'kind' | 'recipe' | 'variant' | 'appearance'>;

// Crafting saves a fraction of the work box width (e.g. .15), while CSS uses %.
export function patternOffsetPercent(appearance?: Readonly<Record<string, number>>): number {
  const value = appearance?.patternOffset;
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(-15, Math.min(15, value * 100)) : 0;
}

function describe(work: WorkAppearance, size: number) {
  return {
    size: Number.isFinite(size) ? Math.max(16, Math.min(1024, Math.round(size))) : 256,
    base: workImage(work.kind, work.recipe),
    pattern: work.kind === 'ceramic' ? patternImage(work.recipe) : null,
    variant: work.kind === 'ceramic' ? variantImage(work.variant) : null,
    mask: work.kind === 'ceramic' ? shapeMask(work.recipe.shape) : null,
    offset: work.kind === 'ceramic' ? patternOffsetPercent(work.appearance) : 0
  };
}

/** A texture key shared by visually identical works, independent of name/instance id. */
export function workAppearanceKey(work: WorkAppearance, size = 256): string {
  return 'work-appearance:' + JSON.stringify(describe(work, size));
}

const images = new Map<string, Promise<HTMLImageElement>>();
const renders = new Map<string, Promise<HTMLCanvasElement>>();
const MAX_RENDER_CACHE = 96;

function loadImage(path: string): Promise<HTMLImageElement> {
  const url = new URL(path, document.baseURI).href;
  const prior = images.get(url);
  if (prior) return prior;
  const result = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('作品图片加载失败：' + path));
    image.src = url;
  });
  images.set(url, result);
  result.catch(() => { if (images.get(url) === result) images.delete(url); });
  return result;
}

function canvas(size: number): HTMLCanvasElement {
  const result = document.createElement('canvas');
  result.width = result.height = size;
  return result;
}

function context(image: HTMLCanvasElement): CanvasRenderingContext2D {
  const result = image.getContext('2d');
  if (!result) throw new Error('浏览器暂时无法绘制作品。');
  result.imageSmoothingEnabled = false;
  return result;
}

function contain(target: CanvasRenderingContext2D, image: HTMLImageElement, size: number, offset = 0) {
  const scale = Math.min(size / image.naturalWidth, size / image.naturalHeight);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  target.drawImage(image, (size - width) / 2 + offset, (size - height) / 2, width, height);
}

/**
 * Compose the same transparent layers used in the bag/result preview for a scene texture.
 * The cached canvas is read-only to callers; Phaser can register it with textures.addCanvas.
 * Nothing is persisted in the save and a failed asset load can be retried on the next call.
 */
export function renderWorkAppearance(work: WorkAppearance, size = 256): Promise<HTMLCanvasElement> {
  // Capture parameters before awaiting; callers may move/rename a work during image loading.
  const params = describe(work, size), key = 'work-appearance:' + JSON.stringify(params);
  const prior = renders.get(key);
  if (prior) { renders.delete(key); renders.set(key, prior); return prior; }
  const result = (async () => {
    const [base, pattern, variant, mask] = await Promise.all([
      loadImage(params.base),
      params.pattern ? loadImage(params.pattern) : null,
      params.variant ? loadImage(params.variant) : null,
      params.mask && (params.pattern || params.variant) ? loadImage(params.mask) : null
    ]);
    const output = canvas(params.size), out = context(output);
    contain(out, base, params.size);
    if (mask) {
      // Clip each layer separately, preserving normal source-over layering at their overlap.
      const layer = canvas(params.size), paint = context(layer);
      for (const [image, offset] of [[pattern, params.offset * params.size / 100], [variant, 0]] as const) {
        if (!image) continue;
        paint.clearRect(0, 0, params.size, params.size);
        paint.globalCompositeOperation = 'source-over';
        contain(paint, image, params.size, offset);
        paint.globalCompositeOperation = 'destination-in';
        contain(paint, mask, params.size);
        out.drawImage(layer, 0, 0);
      }
    }
    return output;
  })();
  renders.set(key, result);
  if (renders.size > MAX_RENDER_CACHE) renders.delete(renders.keys().next().value!);
  result.catch(() => { if (renders.get(key) === result) renders.delete(key); });
  return result;
}
