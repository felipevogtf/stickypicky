import { moveActive, toRows } from './grid-navigation';

describe('grid navigation', () => {
  it('splits into rows', () => {
    expect(toRows([1, 2, 3, 4, 5], 4)).toEqual([[1, 2, 3, 4], [5]]);
  });

  it('enters and leaves the grid from the search box', () => {
    expect(moveActive([4], -1, 'ArrowDown')).toBe(0);
    expect(moveActive([4], -1, 'ArrowRight')).toBe(0);
    expect(moveActive([4], -1, 'ArrowUp')).toBe(-1);
    expect(moveActive([4], 2, 'ArrowUp')).toBe(-1);
    expect(moveActive([], -1, 'ArrowDown')).toBe(-1);
  });

  it('clamps at the ends', () => {
    expect(moveActive([4, 2], 0, 'ArrowLeft')).toBe(0);
    expect(moveActive([4, 2], 5, 'ArrowRight')).toBe(5);
    expect(moveActive([4, 2], 5, 'ArrowDown')).toBe(5);
  });

  it('keeps the column across short rows and sections', () => {
    // Sections of 5 and 3 items: rows 4, 1, 3.
    expect(moveActive([4, 1, 3], 3, 'ArrowDown')).toBe(4);
    expect(moveActive([4, 1, 3], 4, 'ArrowDown')).toBe(5);
    expect(moveActive([4, 1, 3], 7, 'ArrowUp')).toBe(4);
    expect(moveActive([4, 1, 3], 4, 'ArrowUp')).toBe(0);
  });
});
