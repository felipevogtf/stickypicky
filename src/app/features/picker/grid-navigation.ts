export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/** Splits each section into rows of at most `columns` items. */
export function toRows<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return rows;
}

/**
 * Next active index over a flat list laid out as rows of the given lengths.
 * -1 means "no active item", i.e. the search box.
 */
export function moveActive(rowLengths: readonly number[], index: number, key: ArrowKey): number {
  const total = rowLengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return -1;
  if (index < 0) return key === 'ArrowDown' || key === 'ArrowRight' ? 0 : -1;
  if (key === 'ArrowLeft') return Math.max(index - 1, 0);
  if (key === 'ArrowRight') return Math.min(index + 1, total - 1);

  let row = 0;
  let start = 0;
  while (index >= start + rowLengths[row]) start += rowLengths[row++];
  const column = index - start;

  if (key === 'ArrowUp') {
    if (row === 0) return -1;
    const previous = rowLengths[row - 1];
    return start - previous + Math.min(column, previous - 1);
  }
  if (row === rowLengths.length - 1) return index;
  return start + rowLengths[row] + Math.min(column, rowLengths[row + 1] - 1);
}
