import { contain, fitSize, pointBounds, toImagePoint, visibleBounds } from './crop';

describe('crop geometry', () => {
  it('shrinks to the longer side and never enlarges', () => {
    expect(fitSize({ width: 4000, height: 2000 }, 1024)).toEqual({ width: 1024, height: 512 });
    expect(fitSize({ width: 300, height: 600 }, 512)).toEqual({ width: 256, height: 512 });
    expect(fitSize({ width: 40, height: 30 }, 512)).toEqual({ width: 40, height: 30 });
    expect(fitSize({ width: 9000, height: 2 }, 512)).toEqual({ width: 512, height: 1 });
  });

  it('centres the image in its box', () => {
    expect(contain({ width: 200, height: 200 }, { width: 100, height: 50 })).toEqual({
      scale: 2,
      x: 0,
      y: 50,
    });
  });

  it('turns screen positions into image pixels, inside the image', () => {
    const box = { x: 10, y: 20, width: 200, height: 200 };
    const image = { width: 400, height: 200 };
    // Drawn at half size, 50 px below the top of the box.
    expect(toImagePoint({ x: 60, y: 95 }, box, image)).toEqual({ x: 100, y: 50 });
    expect(toImagePoint({ x: 0, y: 500 }, box, image)).toEqual({ x: 0, y: 200 });
  });

  it('bounds the points with whole pixels', () => {
    expect(
      pointBounds([
        { x: 8.6, y: 2.2 },
        { x: 1.4, y: 9.9 },
      ]),
    ).toEqual({ x: 1, y: 2, width: 8, height: 8 });
  });

  it('finds what is visible in an RGBA image', () => {
    // 4 x 3, with two visible pixels: (1, 1) and (2, 2).
    const data = new Uint8ClampedArray(4 * 3 * 4);
    expect(visibleBounds(data, 4)).toBeNull();
    data[(1 * 4 + 1) * 4 + 3] = 255;
    data[(2 * 4 + 2) * 4 + 3] = 1;
    expect(visibleBounds(data, 4)).toEqual({ x: 1, y: 1, width: 2, height: 2 });
  });
});
