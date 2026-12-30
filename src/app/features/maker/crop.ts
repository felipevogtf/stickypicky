/** The geometry of cutting a picture, apart from the canvas so that it can be tested. */

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export type Rect = Point & Size;

export const whole = ({ width, height }: Size): Rect => ({ x: 0, y: 0, width, height });

/** Shrinks until the longer side is at most `max`; never enlarges. */
export function fitSize({ width, height }: Size, max: number): Size {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Where `object-fit: contain` draws an image inside a box, relative to the box. */
export function contain(box: Size, image: Size): Point & { scale: number } {
  const scale = Math.min(box.width / image.width, box.height / image.height);
  return {
    scale,
    x: (box.width - image.width * scale) / 2,
    y: (box.height - image.height * scale) / 2,
  };
}

/**
 * From a pointer position to image pixels, without leaving the image. Both `point` and `box` are in
 * CSS pixels, so the screen's pixel ratio does not take part.
 */
export function toImagePoint(point: Point, box: Rect, image: Size): Point {
  const { scale, x, y } = contain(box, image);
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
  return {
    x: clamp((point.x - box.x - x) / scale, image.width),
    y: clamp((point.y - box.y - y) / scale, image.height),
  };
}

/** The whole pixels that hold every point. */
export function pointBounds(points: readonly Point[]): Rect {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  return { x, y, width: Math.ceil(Math.max(...xs)) - x, height: Math.ceil(Math.max(...ys)) - y };
}

/** The part of an RGBA image that is not fully transparent, or `null` if none of it is. */
export function visibleBounds(data: Uint8ClampedArray, width: number): Rect | null {
  let left = Infinity;
  let top = Infinity;
  let right = -1;
  let bottom = -1;
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (!data[alpha]) continue;
    const pixel = (alpha - 3) / 4;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
