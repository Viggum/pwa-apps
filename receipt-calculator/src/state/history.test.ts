import { expect, it } from 'vitest';
import { addRow, deleteRow, emptyCalculation, setShare } from './calculation.ts';
import { canUndo, commit, MAX_UNDO, startHistory, undo } from './history.ts';

it('undoes a deletion and a split choice, one step at a time (VR-12)', () => {
  const { calc, id } = addRow(emptyCalculation(), { name: 'RIVI', totalCents: 100 });
  let history = startHistory(calc);
  expect(canUndo(history)).toBe(false);
  history = commit(history, setShare(history.present, id, 'half'));
  history = commit(history, deleteRow(history.present, id));
  expect(history.present.rows).toEqual([]);
  history = undo(history);
  expect(history.present.rows[0]!.share).toBe('half');
  history = undo(history);
  expect(history.present).toBe(calc);
  expect(undo(history)).toBe(history);
});

it('does not record a no-op and keeps at most MAX_UNDO steps', () => {
  let history = startHistory(emptyCalculation());
  expect(commit(history, history.present)).toBe(history);
  for (let i = 0; i < MAX_UNDO + 10; i++) history = commit(history, addRow(history.present, { name: 'R', totalCents: i }).calc);
  expect(history.past).toHaveLength(MAX_UNDO);
});
