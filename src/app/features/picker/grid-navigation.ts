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
 * `shift` is how many columns the first row starts to the right: something else sits there.
 */
export function moveActive(
  rowLengths: readonly number[],
  index: number,
  key: ArrowKey,
  shift = 0,
): number {
  const total = rowLengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return -1;
  if (index < 0) return key === 'ArrowDown' || key === 'ArrowRight' ? 0 : -1;
  if (key === 'ArrowLeft') return Math.max(index - 1, 0);
  if (key === 'ArrowRight') return Math.min(index + 1, total - 1);

  let row = 0;
  let start = 0;
  while (index >= start + rowLengths[row]) start += rowLengths[row++];
  const offset = (at: number) => (at === 0 ? shift : 0);
  const column = index - start + offset(row);
  /** The closest item to the same column of another row, which starts at `first`. */
  const into = (target: number, first: number) =>
    first + Math.min(Math.max(column - offset(target), 0), rowLengths[target] - 1);

  if (key === 'ArrowUp') {
    return row === 0 ? -1 : into(row - 1, start - rowLengths[row - 1]);
  }
  return row === rowLengths.length - 1 ? index : into(row + 1, start + rowLengths[row]);
}
