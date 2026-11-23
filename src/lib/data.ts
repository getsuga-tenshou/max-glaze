import type { Snapshot, EventsFile, GlazeEvent } from './types';

const snapReal = import.meta.glob<{ default: Snapshot }>('/data/snapshot.json', { eager: true });
const evReal = import.meta.glob<{ default: EventsFile }>('/data/events.json', { eager: true });
const snapSample = import.meta.glob<{ default: Snapshot }>('/data/fixtures/snapshot.sample.json', { eager: true });
const evSample = import.meta.glob<{ default: EventsFile }>('/data/fixtures/events.sample.json', { eager: true });

const first = <T>(o: Record<string, { default: T }>): T | undefined => Object.values(o)[0]?.default;

export const snapshotIsSample = !first(snapReal);
export const snapshot: Snapshot = (first(snapReal) ?? first(snapSample)) as Snapshot;
export const eventsFile: EventsFile = (first(evReal) ?? first(evSample) ?? { schemaVersion: 1, updatedAt: '', events: [] }) as EventsFile;
export const events: GlazeEvent[] = eventsFile.events ?? [];

/** Defensive accessors: every consumer tolerates empty arrays and nulls. */
export const s = {
  career: snapshot?.career ?? {},
  rankings: snapshot?.rankings ?? [],
  streaks: snapshot?.streaks ?? [],
  seasons: snapshot?.seasons ?? [],
  seasonRecords: snapshot?.seasonRecords ?? [],
  youngest: snapshot?.youngest ?? [],
  circuits: snapshot?.circuits ?? [],
  teammates: snapshot?.teammates ?? [],
  vs: snapshot?.vsConstructors ?? {
    allTime: { constructorsTotal: 0, constructorsWithFewerWins: 0, constructorsWithFewerPodiums: 0, constructorsWithFewerPoles: 0, notableBeaten: [], stillAhead: [] },
    seasons: [],
  },
  wb: snapshot?.winsBreakdown ?? { fromPole: 0, fromFrontRow: 0, fromOutsideTop10: 0, lowestGridWin: null, lightsToFlag: 0, hatTricks: 0, grandSlams: 0, comebackWins: [] },
  held: snapshot?.recordsHeld ?? [],
  headlines: snapshot?.headlines ?? [],
};

export const c = (k: string, fallback = 0): number => (typeof s.career[k] === 'number' ? s.career[k] : fallback);
export const ranking = (key: string) => s.rankings.find((r) => r.key === key);
export const nf = (n: number | null | undefined, digits = 0) =>
  n == null || Number.isNaN(n) ? '-' : n.toLocaleString('en-US', { maximumFractionDigits: digits });
export const dateFmt = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso);
  return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
export const ordinal = (n: number) => {
  const v = n % 100;
  const sfx = ['th', 'st', 'nd', 'rd'];
  return n + (sfx[(v - 20) % 10] || sfx[v] || sfx[0]);
};
export const ageOn = (dob: string, on: string) => {
  const a = new Date(dob), b = new Date(on);
  let y = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--;
  return y;
};
