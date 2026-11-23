/**
 * Indexing layer: turns a Dataset into flat, race-ordered fact rows ONCE (cached per dataset), so that
 * computeSnapshot(asOf) only needs to slice by race index. Pure apart from the WeakMap cache.
 */
import type { DRace, Dataset } from '../dataset';
import { MAX_ID } from '../dataset';
import type { DriverRef, RaceRef } from '../../src/lib/types';

export const raceKey = (season: number, round: number): number => season * 1000 + round;
export const MODERN_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export type CuratedKey = 'fastestLaps' | 'hatTricks' | 'grandSlams' | 'lapsLed';
export const CURATED_KEYS: CuratedKey[] = ['fastestLaps', 'hatTricks', 'grandSlams', 'lapsLed'];

export interface RaceInfo {
  idx: number;
  race: DRace;
  key: number;
  entrants: number;
  poleDriverId: string | null;
  poleConstructorId: string | null;
  winnerId: string | null;
  ref: RaceRef;
}

export interface Row {
  idx: number;
  season: number;
  round: number;
  driverId: string;
  constructorId: string;
  grid: number;
  effGrid: number; // grid 0 => entrants
  pos: number | null; // classified position only
  win: boolean;
  podium: boolean;
  pointsFinish: boolean;
  dnf: boolean;
  pole: boolean; // this driver took the race's pole
  frontRow: boolean;
  fl: boolean;
  lapsLed: number;
  ledEveryLap: boolean;
  points: number;
}

export interface SprintRow {
  idx: number;
  season: number;
  driverId: string;
  constructorId: string;
  grid: number;
  pos: number | null;
  points: number;
}

export interface QualiRow {
  idx: number;
  driverId: string;
  constructorId: string;
  position: number;
}

export interface Prepared {
  ds: Dataset;
  sig: string;
  races: RaceInfo[];
  idxByKey: Map<number, number>;
  rows: Row[];
  rowEnd: Int32Array; // rowEnd[i] = number of rows with idx <= i
  sprints: SprintRow[];
  sprintEnd: Int32Array;
  quali: QualiRow[];
  qualiEnd: Int32Array;
  flStart: number;
  lapsStart: number;
  gsStart: number;
  baselines: Record<CuratedKey, Map<string, number>>;
  curated: Partial<Record<CuratedKey, Dataset['curated'][number]>>;
  titles: { season: number; driverId: string; idx: number }[];
  seasonRange: Map<number, { first: number; last: number; complete: boolean }>;
  debutSeason: Map<string, number>;
  /** race idx -> driverId -> quali position */
  qualiByRace: Map<number, Map<string, number>>;
}

export function classifiedPos(position: number | null, positionText: string): number | null {
  if (/^\d+$/.test(positionText)) return position ?? parseInt(positionText, 10);
  return null;
}

export function isStart(positionText: string, status: string): boolean {
  if (positionText === 'W' || positionText === 'F') return false;
  return !/did not (start|qualify|prequalify)|withdrew/i.test(status);
}

function signature(ds: Dataset): string {
  let h = 0;
  for (const r of ds.results) h = (h * 31 + r.points * 7 + (r.position ?? 0) + r.grid + r.round) % 1000000007;
  for (const r of ds.sprints) h = (h * 31 + r.points * 7 + (r.position ?? 0)) % 1000000007;
  for (const r of ds.qualifying) h = (h * 31 + r.position + r.round) % 1000000007;
  for (const r of ds.lapsLed) h = (h * 31 + r.lapsLed + (r.ledEveryLap ? 1 : 0)) % 1000000007;
  return [
    ds.races.length, ds.results.length, ds.sprints.length, ds.qualifying.length, ds.lapsLed.length,
    ds.derivedFastestLaps.length, ds.driverStandings.length, ds.constructorStandings.length,
    ds.curated.length, ds.schedule.length, ds.lapsLedCoverage, h,
  ].join('|');
}

const cache = new WeakMap<Dataset, Prepared>();

export function prepare(ds: Dataset): Prepared {
  const sig = signature(ds);
  const hit = cache.get(ds);
  if (hit && hit.sig === sig) return hit;
  const p = build(ds, sig);
  cache.set(ds, p);
  return p;
}

function refOf(r: DRace): RaceRef {
  return { season: r.season, round: r.round, name: r.name, date: r.date, circuitId: r.circuitId, circuitName: r.circuitName, country: r.country };
}

function prefixEnds(n: number, idxs: number[]): Int32Array {
  const end = new Int32Array(n);
  let j = 0;
  for (let i = 0; i < n; i++) {
    while (j < idxs.length && (idxs[j] as number) <= i) j++;
    end[i] = j;
  }
  return end;
}

function build(ds: Dataset, sig: string): Prepared {
  const racesSorted = [...ds.races].sort((a, b) => a.season - b.season || a.round - b.round);
  const idxByKey = new Map<number, number>();
  const races: RaceInfo[] = racesSorted.map((race, idx) => {
    const key = raceKey(race.season, race.round);
    idxByKey.set(key, idx);
    return { idx, race, key, entrants: 0, poleDriverId: null, poleConstructorId: null, winnerId: null, ref: refOf(race) };
  });

  // qualifying
  const qualiRaw = ds.qualifying
    .map((q) => ({ q, idx: idxByKey.get(raceKey(q.season, q.round)) }))
    .filter((x): x is { q: typeof x.q; idx: number } => x.idx !== undefined)
    .sort((a, b) => a.idx - b.idx || a.q.position - b.q.position);
  const quali: QualiRow[] = qualiRaw.map(({ q, idx }) => ({ idx, driverId: q.driverId, constructorId: q.constructorId, position: q.position }));
  const qualiByRace = new Map<number, Map<string, number>>();
  const qualiP1 = new Map<number, QualiRow>();
  for (const q of quali) {
    let m = qualiByRace.get(q.idx);
    if (!m) qualiByRace.set(q.idx, (m = new Map()));
    if (!m.has(q.driverId)) m.set(q.driverId, q.position);
    if (q.position === 1 && !qualiP1.has(q.idx)) qualiP1.set(q.idx, q);
  }

  // derived fastest laps (1996-2003), min time per race
  const derived = new Map<number, { driverId: string; t: number }>();
  for (const d of ds.derivedFastestLaps) {
    const idx = idxByKey.get(raceKey(d.season, d.round));
    if (idx === undefined) continue;
    const cur = derived.get(idx);
    if (!cur || d.timeMs < cur.t) derived.set(idx, { driverId: d.driverId, t: d.timeMs });
  }
  const flStart = ds.derivedFastestLaps.length
    ? Math.min(2004, ...ds.derivedFastestLaps.map((d) => d.season))
    : 2004;
  const lapsStart = ds.lapsLedFromSeason;
  const gsStart = Math.max(flStart, lapsStart);

  const lapsLedMap = new Map<string, { lapsLed: number; every: boolean }>();
  for (const l of ds.lapsLed) {
    const idx = idxByKey.get(raceKey(l.season, l.round));
    if (idx === undefined) continue;
    lapsLedMap.set(idx + '|' + l.driverId, { lapsLed: l.lapsLed, every: l.ledEveryLap });
  }

  // result rows
  const resSorted = ds.results
    .map((r) => ({ r, idx: idxByKey.get(raceKey(r.season, r.round)) }))
    .filter((x): x is { r: typeof x.r; idx: number } => x.idx !== undefined)
    .sort((a, b) => a.idx - b.idx || a.r.positionOrder - b.r.positionOrder);

  // pass 1: entrants, winner, pole
  for (const { r, idx } of resSorted) {
    if (!isStart(r.positionText, r.status)) continue;
    const ri = races[idx] as RaceInfo;
    ri.entrants++;
    if (classifiedPos(r.position, r.positionText) === 1 && ri.winnerId === null) ri.winnerId = r.driverId;
  }
  const gridOne = new Map<number, { driverId: string; constructorId: string }>();
  for (const { r, idx } of resSorted) {
    if (r.grid === 1 && isStart(r.positionText, r.status) && !gridOne.has(idx)) gridOne.set(idx, { driverId: r.driverId, constructorId: r.constructorId });
  }
  for (const ri of races) {
    const sprintRule = ri.race.season === 2021 && ri.race.hasSprint;
    const q = qualiP1.get(ri.idx);
    if (!sprintRule && q) {
      ri.poleDriverId = q.driverId;
      ri.poleConstructorId = q.constructorId;
    } else {
      const g = gridOne.get(ri.idx);
      if (g) {
        ri.poleDriverId = g.driverId;
        ri.poleConstructorId = g.constructorId;
      }
    }
  }

  const rows: Row[] = [];
  const debutSeason = new Map<string, number>();
  for (const { r, idx } of resSorted) {
    if (!isStart(r.positionText, r.status)) continue;
    const ri = races[idx] as RaceInfo;
    const pos = classifiedPos(r.position, r.positionText);
    const fl = r.season >= 2004
      ? r.fastestLapRank === 1
      : (derived.get(idx)?.driverId === r.driverId);
    const led = lapsLedMap.get(idx + '|' + r.driverId);
    const win = pos === 1;
    const pole = ri.poleDriverId === r.driverId;
    if (!debutSeason.has(r.driverId)) debutSeason.set(r.driverId, r.season);
    rows.push({
      idx, season: r.season, round: r.round, driverId: r.driverId, constructorId: r.constructorId,
      grid: r.grid, effGrid: r.grid === 0 ? ri.entrants : r.grid,
      pos, win, podium: pos !== null && pos <= 3, pointsFinish: r.points > 0, dnf: pos === null,
      pole, frontRow: r.grid === 1 || r.grid === 2, fl,
      lapsLed: led?.lapsLed ?? 0, ledEveryLap: !!led?.every && win && r.season >= lapsStart,
      points: r.points,
    });
  }

  const sprintsRaw = ds.sprints
    .map((s) => ({ s, idx: idxByKey.get(raceKey(s.season, s.round)) }))
    .filter((x): x is { s: typeof x.s; idx: number } => x.idx !== undefined)
    .sort((a, b) => a.idx - b.idx || a.s.positionOrder - b.s.positionOrder);
  const sprints: SprintRow[] = sprintsRaw.map(({ s, idx }) => ({
    idx, season: s.season, driverId: s.driverId, constructorId: s.constructorId, grid: s.grid,
    pos: classifiedPos(s.position, s.positionText), points: s.points,
  }));

  // season ranges + completeness
  const seasonRange = new Map<number, { first: number; last: number; complete: boolean }>();
  for (const ri of races) {
    const cur = seasonRange.get(ri.race.season);
    if (!cur) seasonRange.set(ri.race.season, { first: ri.idx, last: ri.idx, complete: true });
    else cur.last = ri.idx;
  }
  const schedSeason = ds.schedule[0]?.season;
  if (schedSeason !== undefined) {
    const sr = seasonRange.get(schedSeason);
    const done = races.filter((r) => r.race.season === schedSeason).length;
    if (sr && done < ds.schedule.length) sr.complete = false;
  }
  const titles: Prepared['titles'] = [];
  for (const st of ds.driverStandings) {
    if (st.position !== 1) continue;
    const sr = seasonRange.get(st.season);
    if (!sr || !sr.complete) continue;
    titles.push({ season: st.season, driverId: st.driverId, idx: sr.last });
  }
  titles.sort((a, b) => a.idx - b.idx);

  const p: Prepared = {
    ds, sig, races, idxByKey, rows, rowEnd: prefixEnds(races.length, rows.map((r) => r.idx)),
    sprints, sprintEnd: prefixEnds(races.length, sprints.map((r) => r.idx)),
    quali, qualiEnd: prefixEnds(races.length, quali.map((r) => r.idx)),
    flStart, lapsStart, gsStart,
    baselines: { fastestLaps: new Map(), hatTricks: new Map(), grandSlams: new Map(), lapsLed: new Map() },
    curated: {}, titles, seasonRange, debutSeason, qualiByRace,
  };

  // baselines (computed on the FULL dataset so replay uses constant baselines)
  for (const c of ds.curated) {
    p.curated[c.key] = c;
    const asOfIdx = lastIdxAtOrBefore(p, c.asOf.season, c.asOf.round);
    const counts = new Map<string, number>();
    const end = asOfIdx >= 0 ? (p.rowEnd[asOfIdx] as number) : 0;
    for (let i = 0; i < end; i++) {
      const row = rows[i] as Row;
      const v = rowStat(row, c.key);
      if (v) counts.set(row.driverId, (counts.get(row.driverId) ?? 0) + v);
    }
    const start = statStart(p, c.key);
    for (const t of c.totals) {
      const debut = debutSeason.get(t.driverId);
      if (debut === undefined || debut >= start) continue; // no pre-coverage career => no baseline
      if (ds.lapsLedCoverage === 'max-only' && c.key === 'lapsLed') continue;
      if (ds.lapsLedCoverage === 'max-only' && c.key === 'grandSlams') continue;
      p.baselines[c.key].set(t.driverId, Math.max(0, t.value - (counts.get(t.driverId) ?? 0)));
    }
  }
  return p;
}

export function rowStat(row: Row, key: CuratedKey): number {
  switch (key) {
    case 'fastestLaps': return row.fl ? 1 : 0;
    case 'hatTricks': return row.pole && row.win && row.fl ? 1 : 0;
    case 'grandSlams': return row.pole && row.win && row.fl && row.ledEveryLap ? 1 : 0;
    case 'lapsLed': return row.lapsLed;
  }
}

export function statStart(p: Prepared, key: CuratedKey): number {
  switch (key) {
    case 'fastestLaps': case 'hatTricks': return p.flStart;
    case 'grandSlams': return p.gsStart;
    case 'lapsLed': return p.lapsStart;
  }
}

/** index of the last race <= (season, round); -1 if none */
export function lastIdxAtOrBefore(p: Prepared, season: number, round: number): number {
  const k = raceKey(season, round);
  let lo = 0, hi = p.races.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((p.races[mid] as RaceInfo).key <= k) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export function driverRef(ds: Dataset, id: string): DriverRef {
  const d = ds.drivers[id];
  if (!d) return { driverId: id, name: id };
  return { driverId: id, name: `${d.givenName} ${d.familyName}`.trim(), nationality: d.nationality };
}

export function constructorName(ds: Dataset, id: string): string {
  return ds.constructors[id]?.name ?? id;
}

const MS_DAY = 86400000;
function utc(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function ageDays(dob: string, date: string): number {
  return Math.round((utc(date) - utc(dob)) / MS_DAY);
}

/** "18y 228d" */
export function ageDisplay(dob: string, date: string): string {
  const [by, bm, bd] = dob.split('-').map(Number) as [number, number, number];
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  let years = y - by;
  if (m < bm || (m === bm && d < bd)) years--;
  const anniv = Date.UTC(by + years, bm - 1, bd);
  const days = Math.round((utc(date) - anniv) / MS_DAY);
  return `${years}y ${days}d`;
}

export function fmtNum(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(Math.round(v * 100) / 100);
}

export const round2 = (v: number): number => Math.round(v * 100) / 100;
export { MAX_ID };
