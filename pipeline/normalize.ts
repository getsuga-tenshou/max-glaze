/**
 * Pure normalizers: Jolpica/Ergast API JSON -> Dataset rows, and Jolpica CSV dump tables -> Dataset.
 * No I/O in this file. Everything coming from a dump or the API is treated as untrusted data.
 */
import type {
  DConstructor,
  DConstructorStanding,
  DDerivedFastestLap,
  DDriver,
  DDriverStanding,
  DLapsLed,
  DQualifying,
  DRace,
  DResult,
  DSprintResult,
} from './dataset.js';
import { MAX_ID } from './dataset.js';

// ---------------------------------------------------------------------------------------------
// primitives
// ---------------------------------------------------------------------------------------------

/** string|number|null|undefined -> finite number or null (never NaN). */
export function num(x: unknown): number | null {
  if (x === null || x === undefined || x === '') return null;
  const n = typeof x === 'number' ? x : Number(String(x).trim());
  return Number.isFinite(n) ? n : null;
}

export function str(x: unknown): string | null {
  if (x === null || x === undefined) return null;
  const s = String(x);
  return s === '' ? null : s;
}

export const cmpSR = (a: { season: number; round: number }, b: { season: number; round: number }) =>
  a.season - b.season || a.round - b.round;

// ---------------------------------------------------------------------------------------------
// API normalizers
// ---------------------------------------------------------------------------------------------

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export function normDriver(d: Json): DDriver {
  return {
    driverId: String(d.driverId),
    givenName: String(d.givenName ?? ''),
    familyName: String(d.familyName ?? ''),
    dob: str(d.dateOfBirth),
    nationality: String(d.nationality ?? ''),
    code: str(d.code),
    permanentNumber: str(d.permanentNumber),
  };
}

export function normConstructor(c: Json): DConstructor {
  return { constructorId: String(c.constructorId), name: String(c.name ?? ''), nationality: String(c.nationality ?? '') };
}

export function normRace(r: Json, hasSprint?: boolean): DRace {
  const loc = r.Circuit?.Location ?? {};
  return {
    season: Number(r.season),
    round: Number(r.round),
    name: String(r.raceName ?? ''),
    date: String(r.date),
    time: str(r.time),
    circuitId: String(r.Circuit?.circuitId ?? ''),
    circuitName: String(r.Circuit?.circuitName ?? ''),
    locality: String(loc.locality ?? ''),
    country: String(loc.country ?? ''),
    hasSprint: hasSprint ?? Boolean(r.Sprint || r.SprintResults),
  };
}

/** Race (with .Results) -> DResult[]. positionOrder = API order (API returns rows in finishing order). */
export function normResults(race: Json): DResult[] {
  const season = Number(race.season);
  const round = Number(race.round);
  return ((race.Results ?? []) as Json[]).map((r, i) => {
    const pos = num(r.position);
    return {
      season,
      round,
      driverId: String(r.Driver.driverId),
      constructorId: String(r.Constructor.constructorId),
      grid: num(r.grid) ?? 0,
      position: pos,
      positionText: String(r.positionText ?? (pos ?? 'R')),
      positionOrder: pos ?? i + 1,
      points: num(r.points) ?? 0,
      laps: num(r.laps) ?? 0,
      status: String(r.status ?? ''),
      fastestLapRank: num(r.FastestLap?.rank),
      fastestLapTime: str(r.FastestLap?.Time?.time),
    };
  });
}

export function normSprints(race: Json): DSprintResult[] {
  const season = Number(race.season);
  const round = Number(race.round);
  return ((race.SprintResults ?? []) as Json[]).map((r, i) => {
    const pos = num(r.position);
    return {
      season,
      round,
      driverId: String(r.Driver.driverId),
      constructorId: String(r.Constructor.constructorId),
      grid: num(r.grid) ?? 0,
      position: pos,
      positionText: String(r.positionText ?? (pos ?? 'R')),
      positionOrder: pos ?? i + 1,
      points: num(r.points) ?? 0,
      laps: num(r.laps) ?? 0,
      status: String(r.status ?? ''),
    };
  });
}

export function normQualifying(race: Json): DQualifying[] {
  const season = Number(race.season);
  const round = Number(race.round);
  const out: DQualifying[] = [];
  for (const q of (race.QualifyingResults ?? []) as Json[]) {
    const position = num(q.position);
    if (position === null) continue;
    out.push({ season, round, driverId: String(q.Driver.driverId), constructorId: String(q.Constructor.constructorId), position });
  }
  return out;
}

export function normDriverStandings(list: Json): DDriverStanding[] {
  const season = Number(list.season);
  return ((list.DriverStandings ?? []) as Json[]).map((s) => ({
    season,
    driverId: String(s.Driver.driverId),
    position: num(s.position),
    points: num(s.points) ?? 0,
    wins: num(s.wins) ?? 0,
    constructorIds: ((s.Constructors ?? []) as Json[]).map((c) => String(c.constructorId)),
  }));
}

export function normConstructorStandings(list: Json): DConstructorStanding[] {
  const season = Number(list.season);
  return ((list.ConstructorStandings ?? []) as Json[]).map((s) => ({
    season,
    constructorId: String(s.Constructor.constructorId),
    position: num(s.position),
    points: num(s.points) ?? 0,
    wins: num(s.wins) ?? 0,
  }));
}

/**
 * Round completeness (sync): >= 10 result rows AND Max has a row (finished, retired, or a non-start status).
 * Anything else is "not yet published" and must be retried on the next run.
 */
export function isRoundComplete(results: DResult[]): boolean {
  return results.length >= 10 && results.some((r) => r.driverId === MAX_ID);
}

/** Flatten laps pages -> (lap, driverId, position). Tolerates a lap split across pages. */
export function flattenLaps(races: Json[]): { lap: number; driverId: string; position: number | null }[] {
  const out: { lap: number; driverId: string; position: number | null }[] = [];
  for (const race of races)
    for (const lap of (race.Laps ?? []) as Json[])
      for (const t of (lap.Timings ?? []) as Json[])
        out.push({ lap: Number(lap.number), driverId: String(t.driverId), position: num(t.position) });
  return out;
}

/**
 * Laps led per driver for one race. `onlyDriver` restricts output to one driver (max-only coverage), who always
 * gets a row (lapsLed may be 0) when he started; otherwise one row per driver who led >= 1 lap.
 * lap data lacking positions (all null) => returns [] (unknown, not zero).
 */
export function computeLapsLed(
  season: number,
  round: number,
  timings: { lap: number; driverId: string; position: number | null }[],
  raceLaps: number,
  onlyDriver?: string,
): DLapsLed[] {
  if (!timings.some((t) => t.position !== null)) return [];
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const t of timings) {
    const key = `${t.driverId}|${t.lap}`;
    if (t.position === 1 && !seen.has(key)) {
      seen.add(key);
      counts.set(t.driverId, (counts.get(t.driverId) ?? 0) + 1);
    }
  }
  const rows: DLapsLed[] = [];
  const mk = (driverId: string, lapsLed: number): DLapsLed => ({
    season,
    round,
    driverId,
    lapsLed,
    raceLaps,
    ledEveryLap: raceLaps > 0 && lapsLed >= raceLaps,
  });
  if (onlyDriver) {
    if (timings.some((t) => t.driverId === onlyDriver)) rows.push(mk(onlyDriver, counts.get(onlyDriver) ?? 0));
  } else {
    for (const [d, n] of counts) rows.push(mk(d, n));
  }
  return rows.sort((a, b) => b.lapsLed - a.lapsLed || a.driverId.localeCompare(b.driverId));
}

/** Winner's completed laps (race distance), falling back to the max lap number seen. */
export function raceLapsOf(results: DResult[], timings?: { lap: number }[]): number {
  const w = results.find((r) => r.position === 1 || r.positionOrder === 1);
  if (w && w.laps > 0) return w.laps;
  return timings?.reduce((m, t) => Math.max(m, t.lap), 0) ?? 0;
}

// ---------------------------------------------------------------------------------------------
// comparison helpers (used by sync to detect corrections)
// ---------------------------------------------------------------------------------------------

const FINISHED_RE = /^(Finished|Lapped|\+\d+ Laps?)$/i;
/** Dump statuses are Ergast-like but not identical; compare only the coarse class. */
export const statusClass = (s: string) => (FINISHED_RE.test(s) ? 'finished' : 'other');

export function resultKey(r: DResult | DSprintResult): string {
  return JSON.stringify([
    r.driverId,
    r.constructorId,
    r.grid,
    r.position,
    r.positionText,
    r.points,
    r.laps,
    statusClass(r.status),
    'fastestLapRank' in r ? r.fastestLapRank : null,
  ]);
}

export function qualKey(q: DQualifying): string {
  return JSON.stringify([q.driverId, q.constructorId, q.position]);
}

/** Order-independent equality of two keyed row sets. */
export function sameRows<T>(a: T[], b: T[], key: (x: T) => string): boolean {
  if (a.length !== b.length) return false;
  const ka = a.map(key).sort();
  const kb = b.map(key).sort();
  return ka.every((k, i) => k === kb[i]);
}

// ---------------------------------------------------------------------------------------------
// CSV (dump) parsing
// ---------------------------------------------------------------------------------------------

/** RFC4180-ish CSV parser -> array of header-keyed records. Pure string processing, nothing is evaluated. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (quoted) {
      if (c === 34) {
        if (text.charCodeAt(i + 1) === 34) {
          field += '"';
          i++;
        } else quoted = false;
      } else field += text[i];
    } else if (c === 34) quoted = true;
    else if (c === 44) {
      row.push(field);
      field = '';
    } else if (c === 10) {
      if (field.endsWith('\r')) field = field.slice(0, -1);
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += text[i];
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows[0];
  const out: Record<string, string>[] = [];
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length === 1 && rows[r][0] === '') continue;
    const rec: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) rec[header[c]] = rows[r][c] ?? '';
    out.push(rec);
  }
  return out;
}

/** '00:01:16.29' / '1 day, 00:01:16' style durations -> ms (null if unparsable). */
export function parseDurationMs(s: string): number | null {
  const m = /^(?:(\d+) days?,? )?(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(s.trim());
  if (!m) return null;
  const ms = (Number(m[1] ?? 0) * 24 + Number(m[2])) * 3600_000 + Number(m[3]) * 60_000 + Math.round(Number(m[4]) * 1000);
  return Number.isFinite(ms) ? ms : null;
}

export type DumpTables = Record<
  | 'circuit'
  | 'driver'
  | 'driverchampionship'
  | 'lap'
  | 'round'
  | 'roundentry'
  | 'season'
  | 'session'
  | 'sessionentry'
  | 'team'
  | 'teamchampionship'
  | 'teamdriver',
  Record<string, string>[]
>;

export interface DumpResult {
  races: DRace[];
  drivers: Record<string, DDriver>;
  constructors: Record<string, DConstructor>;
  results: DResult[];
  sprints: DSprintResult[];
  qualifying: DQualifying[];
  lapsLed: DLapsLed[];
  derivedFastestLaps: DDerivedFastestLap[];
  driverStandings: DDriverStanding[];
  constructorStandings: DConstructorStanding[];
  diagnostics: {
    racesWithoutLapPositions: { season: number; round: number }[];
    racesLapsLedSumMismatch: { season: number; round: number; sum: number; raceLaps: number }[];
    lastRace: { season: number; round: number } | null;
  };
}

const QUAL_CASCADE = ['Q3', 'Q2', 'Q1'] as const;
const QUALIFYING_FROM_SEASON = 1994;

function positionTextFor(cl: boolean, pos: number, status: number | null, detail: string): string {
  if (cl) return String(pos);
  if (status === 20) return 'D';
  if (status === 30) return 'W';
  if (status === 40 || status === 41) return 'F';
  if (/not classified/i.test(detail)) return 'N';
  if (/exclu/i.test(detail)) return 'E';
  return 'R';
}

/** Convert the CSV dump tables (Jolpica DB schema) into normalized dataset parts. */
export function normalizeDump(t: DumpTables): DumpResult {
  const byId = <R extends Record<string, string>>(rows: R[]) => new Map(rows.map((r) => [r.id, r]));
  const seasonYear = new Map(t.season.map((s) => [s.id, Number(s.year)]));
  const circuits = byId(t.circuit);
  const driversById = byId(t.driver);
  const teamsById = byId(t.team);
  const teamDriver = byId(t.teamdriver);
  const roundEntry = byId(t.roundentry);

  const drivers: Record<string, DDriver> = {};
  for (const d of t.driver)
    drivers[d.reference] = {
      driverId: d.reference,
      givenName: d.forename,
      familyName: d.surname,
      dob: str(d.date_of_birth),
      nationality: d.nationality,
      code: str(d.abbreviation),
      permanentNumber: str(d.permanent_car_number),
    };
  const constructors: Record<string, DConstructor> = {};
  for (const c of t.team)
    constructors[c.reference] = { constructorId: c.reference, name: c.name, nationality: c.nationality };

  // sessions per round
  const sessionsByRound = new Map<string, Record<string, string>[]>();
  for (const s of t.session) {
    if (s.is_cancelled === 't') continue;
    const l = sessionsByRound.get(s.round_id) ?? [];
    l.push(s);
    sessionsByRound.set(s.round_id, l);
  }
  const entriesBySession = new Map<string, Record<string, string>[]>();
  for (const e of t.sessionentry) {
    const l = entriesBySession.get(e.session_id) ?? [];
    l.push(e);
    entriesBySession.set(e.session_id, l);
  }
  const who = (e: Record<string, string>) => {
    const re = roundEntry.get(e.round_entry_id);
    const td = re && teamDriver.get(re.team_driver_id);
    const dr = td && driversById.get(td.driver_id);
    const tm = td && teamsById.get(td.team_id);
    if (!dr || !tm) return null;
    return { driverId: dr.reference, constructorId: tm.reference };
  };

  const races: DRace[] = [];
  const results: DResult[] = [];
  const sprints: DSprintResult[] = [];
  const qualifying: DQualifying[] = [];
  const raceSessionByRound = new Map<string, { season: number; round: number; sessionId: string }>();

  for (const rd of t.round) {
    if (rd.is_cancelled === 't') continue;
    const season = seasonYear.get(rd.season_id);
    if (season === undefined) continue;
    const round = Number(rd.number);
    const sessions = sessionsByRound.get(rd.id) ?? [];
    const raceS = sessions.find((s) => s.type === 'R');
    if (!raceS) continue;
    const raceEntries = entriesBySession.get(raceS.id) ?? [];
    if (!raceEntries.some((e) => e.position !== '')) continue; // not run / not yet published

    const sprintS = sessions.find((s) => s.type === 'SR');
    const circ = circuits.get(rd.circuit_id);
    const ts = raceS.has_time_data === 't' ? /(\d{2}:\d{2}:\d{2})/.exec(raceS.timestamp)?.[1] : undefined;
    races.push({
      season,
      round,
      name: rd.name,
      date: rd.date,
      time: ts ? `${ts}Z` : null,
      circuitId: circ?.reference ?? '',
      circuitName: circ?.name ?? '',
      locality: circ?.locality ?? '',
      country: circ?.country ?? '',
      hasSprint: Boolean(sprintS),
    });
    raceSessionByRound.set(rd.id, { season, round, sessionId: raceS.id });

    // --- race results
    const winnerLaps = Math.max(0, ...raceEntries.filter((e) => e.position === '1').map((e) => Number(e.laps_completed) || 0));
    const rows: DResult[] = [];
    for (const e of raceEntries) {
      const w = who(e);
      if (!w || e.position === '') continue;
      const pos = Number(e.position);
      const status = num(e.status);
      const detail = e.detail ?? '';
      const lapsDone = num(e.laps_completed) ?? 0;
      let statusText = detail;
      if (status === 1 && /^lapped$/i.test(detail) && winnerLaps > lapsDone) {
        const d = winnerLaps - lapsDone;
        statusText = `+${d} ${d === 1 ? 'Lap' : 'Laps'}`;
      }
      if (!statusText) statusText = status === 0 ? 'Finished' : status === 40 ? 'Did not qualify' : status === 41 ? 'Did not prequalify' : '';
      rows.push({
        season,
        round,
        driverId: w.driverId,
        constructorId: w.constructorId,
        grid: num(e.grid) ?? 0,
        position: pos,
        positionText: positionTextFor(e.is_classified === 't', pos, status, detail),
        positionOrder: pos,
        points: num(e.points) ?? 0,
        laps: lapsDone,
        status: statusText,
        fastestLapRank: num(e.fastest_lap_rank),
        fastestLapTime: null, // not present in the dump
      });
    }
    rows.sort((a, b) => a.positionOrder - b.positionOrder);
    results.push(...rows);

    // --- sprint
    if (sprintS) {
      const srows: DSprintResult[] = [];
      for (const e of entriesBySession.get(sprintS.id) ?? []) {
        const w = who(e);
        if (!w || e.position === '') continue;
        const pos = Number(e.position);
        const status = num(e.status);
        const detail = e.detail ?? '';
        srows.push({
          season,
          round,
          driverId: w.driverId,
          constructorId: w.constructorId,
          grid: num(e.grid) ?? 0,
          position: pos,
          positionText: positionTextFor(e.is_classified === 't', pos, status, detail),
          positionOrder: pos,
          points: num(e.points) ?? 0,
          laps: num(e.laps_completed) ?? 0,
          status: detail || (status === 0 ? 'Finished' : ''),
        });
      }
      srows.sort((a, b) => a.positionOrder - b.positionOrder);
      sprints.push(...srows);
    }

    // --- qualifying (final classification) — Ergast only publishes it from 1994
    if (season >= QUALIFYING_FROM_SEASON) {
      const qpos = new Map<string, { constructorId: string; position: number }>();
      const cascade = QUAL_CASCADE.map((ty) => sessions.find((s) => s.type === ty)).filter(Boolean) as Record<string, string>[];
      if (cascade.length) {
        // Q3 order first, then Q2 drop-outs, then Q1 drop-outs (each ordered by that session's position).
        let next = 1;
        for (const s of cascade) {
          const es = (entriesBySession.get(s.id) ?? [])
            .filter((e) => e.position !== '')
            .sort((a, b) => Number(a.position) - Number(b.position));
          for (const e of es) {
            const w = who(e);
            if (!w || qpos.has(w.driverId)) continue;
            qpos.set(w.driverId, { constructorId: w.constructorId, position: next++ });
          }
        }
      } else {
        const single = sessions.find((s) => s.type === 'QA') ?? sessions.find((s) => s.type === 'QB');
        if (single) {
          for (const e of (entriesBySession.get(single.id) ?? []).filter((x) => x.position !== '')) {
            const w = who(e);
            if (w) qpos.set(w.driverId, { constructorId: w.constructorId, position: Number(e.position) });
          }
        }
      }
      for (const [driverId, v] of qpos) qualifying.push({ season, round, driverId, constructorId: v.constructorId, position: v.position });
    }
  }

  // --- lap data: laps led (1996+), derived fastest laps (1996-2003)
  const raceBySession = new Map<string, { season: number; round: number }>();
  for (const v of raceSessionByRound.values()) raceBySession.set(v.sessionId, { season: v.season, round: v.round });
  const entryInfo = new Map<string, { sessionId: string; driverId: string }>();
  for (const e of t.sessionentry) {
    if (!raceBySession.has(e.session_id)) continue;
    const w = who(e);
    if (w) entryInfo.set(e.id, { sessionId: e.session_id, driverId: w.driverId });
  }
  const lapsByRace = new Map<string, { lap: number; driverId: string; position: number | null; ms: number | null }[]>();
  for (const l of t.lap) {
    const info = entryInfo.get(l.session_entry_id);
    if (!info) continue;
    if (l.is_deleted === 't') continue;
    const list = lapsByRace.get(info.sessionId) ?? [];
    list.push({ lap: Number(l.number), driverId: info.driverId, position: num(l.position), ms: l.time ? parseDurationMs(l.time) : null });
    lapsByRace.set(info.sessionId, list);
  }
  const resultsByRace = new Map<string, DResult[]>();
  for (const r of results) {
    const k = `${r.season}|${r.round}`;
    (resultsByRace.get(k) ?? resultsByRace.set(k, []).get(k)!).push(r);
  }
  const lapsLed: DLapsLed[] = [];
  const derived: DDerivedFastestLap[] = [];
  const diagnostics: DumpResult['diagnostics'] = { racesWithoutLapPositions: [], racesLapsLedSumMismatch: [], lastRace: null };
  for (const { season, round, sessionId } of raceSessionByRound.values()) {
    if (season < 1996) continue;
    const rr = resultsByRace.get(`${season}|${round}`) ?? [];
    const laps = lapsByRace.get(sessionId) ?? [];
    const raceLaps = raceLapsOf(rr, laps);
    const rows = computeLapsLed(season, round, laps, raceLaps);
    if (!rows.length) {
      diagnostics.racesWithoutLapPositions.push({ season, round });
    } else {
      // Max gets a (possibly zero) row whenever he started
      if (rr.some((r) => r.driverId === MAX_ID && r.positionText !== 'W' && r.positionText !== 'F') && !rows.some((r) => r.driverId === MAX_ID))
        rows.push({ season, round, driverId: MAX_ID, lapsLed: 0, raceLaps, ledEveryLap: false });
      const sum = rows.reduce((a, r) => a + r.lapsLed, 0);
      if (sum !== raceLaps) diagnostics.racesLapsLedSumMismatch.push({ season, round, sum, raceLaps });
      lapsLed.push(...rows);
    }
    if (season <= 2003) {
      let best: { driverId: string; ms: number; lap: number } | null = null;
      for (const l of laps)
        if (l.ms !== null && l.ms > 0 && (!best || l.ms < best.ms || (l.ms === best.ms && l.lap < best.lap))) best = { driverId: l.driverId, ms: l.ms, lap: l.lap };
      if (best) derived.push({ season, round, driverId: best.driverId, timeMs: best.ms });
    }
  }

  // --- standings (final round of each season)
  const driverStandings: DDriverStanding[] = [];
  const dRows = t.driverchampionship.filter((r) => r.adjustment_type === '0' || r.adjustment_type === '');
  const lastRoundByYear = new Map<number, number>();
  for (const r of dRows) {
    const y = Number(r.year);
    lastRoundByYear.set(y, Math.max(lastRoundByYear.get(y) ?? 0, Number(r.round_number)));
  }
  const teamsOfDriver = new Map<string, string[]>();
  for (const r of results) {
    const k = `${r.season}|${r.driverId}`;
    const l = teamsOfDriver.get(k) ?? [];
    if (!l.includes(r.constructorId)) l.push(r.constructorId);
    teamsOfDriver.set(k, l);
  }
  for (const r of dRows) {
    const y = Number(r.year);
    if (Number(r.round_number) !== lastRoundByYear.get(y)) continue;
    const dr = driversById.get(r.driver_id);
    if (!dr) continue;
    driverStandings.push({
      season: y,
      driverId: dr.reference,
      position: num(r.position),
      points: num(r.points) ?? 0,
      wins: num(r.win_count) ?? 0,
      constructorIds: teamsOfDriver.get(`${y}|${dr.reference}`) ?? [],
    });
  }
  const constructorStandings: DConstructorStanding[] = [];
  const cRows = t.teamchampionship.filter((r) => (r.adjustment_type === '0' || r.adjustment_type === '') && Number(r.year) >= 1958);
  const lastRoundC = new Map<number, number>();
  for (const r of cRows) lastRoundC.set(Number(r.year), Math.max(lastRoundC.get(Number(r.year)) ?? 0, Number(r.round_number)));
  for (const r of cRows) {
    const y = Number(r.year);
    if (Number(r.round_number) !== lastRoundC.get(y)) continue;
    const tm = teamsById.get(r.team_id);
    if (!tm) continue;
    constructorStandings.push({ season: y, constructorId: tm.reference, position: num(r.position), points: num(r.points) ?? 0, wins: num(r.win_count) ?? 0 });
  }

  races.sort(cmpSR);
  results.sort((a, b) => cmpSR(a, b) || a.positionOrder - b.positionOrder);
  sprints.sort((a, b) => cmpSR(a, b) || a.positionOrder - b.positionOrder);
  qualifying.sort((a, b) => cmpSR(a, b) || a.position - b.position);
  lapsLed.sort((a, b) => cmpSR(a, b) || b.lapsLed - a.lapsLed);
  derived.sort(cmpSR);
  diagnostics.lastRace = races.length ? { season: races[races.length - 1].season, round: races[races.length - 1].round } : null;
  return { races, drivers, constructors, results, sprints, qualifying, lapsLed, derivedFastestLaps: derived, driverStandings, constructorStandings, diagnostics };
}
