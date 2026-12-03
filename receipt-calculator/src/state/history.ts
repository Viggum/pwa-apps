/**
 * Undo (VR-12): every change keeps the previous calculation, so a deletion, a split
 * choice or an edit can be taken back. Kept in memory only; a restored calculation
 * starts with an empty history.
 */
import type { Calculation } from './calculation.ts';

export const MAX_UNDO = 50;

export interface History {
  present: Calculation;
  /** Earlier states, oldest first. */
  past: Calculation[];
}

export const startHistory = (calc: Calculation): History => ({ present: calc, past: [] });

/** Records a change. A change to an identical object (no-op) is not recorded. */
export function commit(history: History, next: Calculation): History {
  if (next === history.present) return history;
  return { present: next, past: [...history.past, history.present].slice(-MAX_UNDO) };
}

export const canUndo = (history: History): boolean => history.past.length > 0;

export function undo(history: History): History {
  const previous = history.past.at(-1);
  return previous === undefined ? history : { present: previous, past: history.past.slice(0, -1) };
}
