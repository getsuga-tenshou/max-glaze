import type { GlazeEvent, Snapshot } from '../src/lib/types';
import { computeSnapshot } from './compute';
import { prepare } from './compute/core';
import type { Dataset } from './dataset';
import { MAX_ID } from './dataset';
import { detectEvents } from './detect';

/** Newest-first ordering used for events.json. */
export function sortEvents(events: GlazeEvent[]): GlazeEvent[] {
  return [...events].sort(
    (a, b) => b.race.season - a.race.season || b.race.round - a.race.round || b.importance - a.importance || a.id.localeCompare(b.id),
  );
}

/** Dedupe by id (later wins) and sort newest first. */
export function mergeEvents(events: GlazeEvent[]): GlazeEvent[] {
  const m = new Map<string, GlazeEvent>();
  for (const e of events) m.set(e.id, e);
  return sortEvents([...m.values()]);
}

/**
 * Replay Max's career race by race: for every race he started, diff the snapshot as of the previous
 * race with the snapshot as of this race. Returns deduped events, newest first.
 */
export function replayHistory(ds: Dataset, now: Date = new Date()): GlazeEvent[] {
  const P = prepare(ds);
  const maxRaces = new Set<number>();
  for (const r of P.rows) if (r.driverId === MAX_ID) maxRaces.add(r.idx);
  const snaps = new Map<number, Snapshot | null>();
  const snapAt = (i: number): Snapshot | null => {
    if (i < 0) return null;
    if (!snaps.has(i)) {
      const ref = (P.races[i] as { ref: { season: number; round: number } }).ref;
      snaps.set(i, computeSnapshot(ds, { asOf: { season: ref.season, round: ref.round }, now }));
    }
    return snaps.get(i) ?? null;
  };
  const all: GlazeEvent[] = [];
  for (const idx of [...maxRaces].sort((a, b) => a - b)) {
    const after = snapAt(idx) as Snapshot;
    const before = snapAt(idx - 1);
    all.push(...detectEvents(before, after, (P.races[idx] as { ref: GlazeEvent['race'] }).ref));
    snaps.delete(idx - 1);
  }
  return mergeEvents(all);
}
