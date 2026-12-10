import { MAX_RUPIAH } from './money';
import type { DayRecord, Slot } from './types';
import { SLOTS } from './types';
import { valueAt } from './metrics';

export interface Change {
  slot: Slot;
  value: number;
  expected: number | null; // value the user saw; the database rejects stale edits
}

export interface InputCheck {
  changes: Change[];
  edits: { slot: Slot; from: number; to: number }[];
  decreases: { earlier: Slot; later: Slot; from: number; to: number }[];
  errors: string[];
}

/** Draft values are digit strings; an empty string means "leave untouched", never zero. */
export function checkInput(record: DayRecord | undefined, draft: Record<Slot, string>): InputCheck {
  const result: InputCheck = { changes: [], edits: [], decreases: [], errors: [] };
  const next: Partial<Record<Slot, number>> = {};
  for (const slot of SLOTS) {
    const saved = record?.checkpoints[slot]?.value ?? null;
    const text = draft[slot].trim();
    const existing = valueAt(record, slot);
    if (text === '') {
      if (existing !== null) next[slot] = existing;
      continue;
    }
    if (!/^\d+$/.test(text)) {
      result.errors.push(`Checkpoint ${slot}: hanya angka bulat tanpa tanda minus.`);
      continue;
    }
    const value = Number(text);
    if (value > MAX_RUPIAH) {
      result.errors.push(`Checkpoint ${slot}: nilai terlalu besar.`);
      continue;
    }
    next[slot] = value;
    if (value === saved) continue;
    result.changes.push({ slot, value, expected: saved });
    if (existing !== null && existing !== value) result.edits.push({ slot, from: existing, to: value });
  }
  const changed = new Set(result.changes.map((c) => c.slot));
  const present = SLOTS.filter((s) => next[s] !== undefined);
  for (let i = 0; i < present.length; i++)
    for (let j = i + 1; j < present.length; j++) {
      const a = present[i]!, b = present[j]!;
      if (next[b]! < next[a]! && (changed.has(a) || changed.has(b)))
        result.decreases.push({ earlier: a, later: b, from: next[a]!, to: next[b]! });
    }
  return result;
}
