import type { EventsFile, Snapshot } from '../src/lib/types';

export class ValidationError extends Error {
  constructor(public problems: string[]) {
    super(`Validation failed:\n - ${problems.join('\n - ')}`);
    this.name = 'ValidationError';
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function snapshotProblems(s: Snapshot): string[] {
  const p: string[] = [];
  const o = s as unknown as Record<string, unknown>;
  if (s?.schemaVersion !== 1) p.push('snapshot.schemaVersion must be 1');
  for (const k of ['rankings', 'streaks', 'seasons', 'seasonRecords', 'youngest', 'circuits', 'teammates', 'recordsHeld', 'headlines']) {
    if (!Array.isArray(o[k])) p.push(`snapshot.${k} must be an array`);
  }
  if (!s?.asOf || !isNum(s.asOf.season) || !isNum(s.asOf.round)) p.push('snapshot.asOf missing');
  if (!s?.driver || s.driver.driverId !== 'max_verstappen') p.push('snapshot.driver.driverId must be max_verstappen');
  if (!s?.career || typeof s.career !== 'object') p.push('snapshot.career missing');
  else {
    for (const [k, v] of Object.entries(s.career)) if (!isNum(v)) p.push(`snapshot.career.${k} is not a finite number`);
    for (const k of ['starts', 'wins', 'poles', 'podiums', 'points', 'fastestLaps', 'titles']) if (!(k in s.career)) p.push(`snapshot.career.${k} missing`);
    const c = s.career;
    if ((c.wins ?? 0) > (c.starts ?? 0)) p.push('career.wins exceeds career.starts');
    if ((c.podiums ?? 0) > (c.starts ?? 0)) p.push('career.podiums exceeds career.starts');
    if ((c.wins ?? 0) > (c.podiums ?? 0)) p.push('career.wins exceeds career.podiums');
  }
  for (const r of s?.rankings ?? []) {
    if (!r.key || !r.max || !isNum(r.max.value) || !isNum(r.max.rank)) p.push(`ranking ${r.key}: malformed`);
    else if (r.max.rank === 1 && r.holders.length === 0) p.push(`ranking ${r.key}: rank 1 but no holders`);
  }
  for (const k of ['starts', 'wins', 'poles', 'podiums', 'points', 'titles', 'winPct']) {
    if (!(s?.rankings ?? []).some((r) => r.key === k)) p.push(`ranking ${k} missing`);
  }
  for (const r of s?.seasonRecords ?? []) if (!r.key || !r.maxBest || !isNum(r.maxBest.value)) p.push(`seasonRecord ${r.key}: malformed`);
  for (const st of s?.streaks ?? []) if (!isNum(st.value) || !isNum(st.current)) p.push(`streak ${st.key}: malformed`);
  for (const x of s?.seasons ?? []) {
    if (x.wins > x.starts) p.push(`season ${x.season}: wins exceed starts`);
    if (!isNum(x.points)) p.push(`season ${x.season}: points not finite`);
  }
  if (!Array.isArray(s?.headlines) || s.headlines.some((h) => typeof h !== 'string' || !h)) p.push('headlines must be non-empty strings');
  return p;
}

export function eventsProblems(e: EventsFile): string[] {
  const p: string[] = [];
  if (e?.schemaVersion !== 1) p.push('events.schemaVersion must be 1');
  if (!Array.isArray(e?.events)) return [...p, 'events.events must be an array'];
  const ids = new Set<string>();
  for (const ev of e.events) {
    if (ids.has(ev.id)) p.push(`duplicate event id ${ev.id}`);
    ids.add(ev.id);
    const expected = `${ev.race?.season}-${ev.race?.round}:${ev.type}:${ev.statKey}`;
    if (ev.id !== expected) p.push(`event id ${ev.id} does not match ${expected}`);
    if (![1, 2, 3].includes(ev.importance)) p.push(`event ${ev.id}: bad importance`);
    if (!ev.title || !ev.detail) p.push(`event ${ev.id}: empty title/detail`);
  }
  for (let i = 1; i < e.events.length; i++) {
    const a = e.events[i - 1]!.race, b = e.events[i]!.race;
    if (a.season < b.season || (a.season === b.season && a.round < b.round)) {
      p.push('events are not sorted newest first');
      break;
    }
  }
  return p;
}

export interface InvariantOptions {
  /** races whose data was corrected upstream; wins may drop only if non-empty */
  corrections?: { season: number; round: number }[];
  /** full recompute from the dataset: wins may differ (definition changes) */
  recompute?: boolean;
}

export function invariantProblems(prev: Snapshot | null, next: Snapshot, opts: InvariantOptions = {}): string[] {
  if (!prev) return [];
  const p: string[] = [];
  if (next.career.starts < prev.career.starts) p.push(`Max starts decreased (${prev.career.starts} -> ${next.career.starts})`);
  if (next.career.wins < prev.career.wins && !(opts.corrections?.length || opts.recompute)) {
    p.push(`Max wins decreased (${prev.career.wins} -> ${next.career.wins}) without a flagged correction`);
  }
  const pa = prev.asOf, na = next.asOf;
  if (na.season < pa.season || (na.season === pa.season && na.round < pa.round)) p.push('snapshot.asOf moved backwards');
  return p;
}

/** Throws ValidationError listing every problem. */
export function validateAll(args: { snapshot: Snapshot; events: EventsFile; prev?: Snapshot | null; opts?: InvariantOptions }): void {
  const problems = [
    ...snapshotProblems(args.snapshot),
    ...eventsProblems(args.events),
    ...invariantProblems(args.prev ?? null, args.snapshot, args.opts),
  ];
  if (problems.length) throw new ValidationError(problems);
}
