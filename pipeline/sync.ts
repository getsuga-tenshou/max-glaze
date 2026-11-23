/**
 * Incremental sync. Pure with respect to disk: takes a Dataset, talks to the API, returns a new Dataset.
 */
import type { DDriver, DConstructor, DLapsLed, DQualifying, DRace, DResult, DSprintResult, Dataset } from './dataset.js';
import { MAX_ID } from './dataset.js';
import { JolpicaClient } from './jolpica.js';
import {
  cmpSR,
  computeLapsLed,
  flattenLaps,
  isRoundComplete,
  normConstructor,
  normConstructorStandings,
  normDriver,
  normDriverStandings,
  normQualifying,
  normRace,
  normResults,
  normSprints,
  qualKey,
  raceLapsOf,
  resultKey,
  sameRows,
} from './normalize.js';

export interface SyncOptions {
  now: Date;
  client?: JolpicaClient;
  log?: (s: string) => void;
}
export interface SyncResult {
  dataset: Dataset;
  /** Rounds whose stored data changed this run (new races + corrected races + back-filled lap data). */
  changed: { season: number; round: number }[];
  /** Subset of `changed`: already-processed rounds whose results/sprint/qualifying differ from what we stored. */
  corrections: { season: number; round: number }[];
}

export interface RoundData {
  results: DResult[];
  sprints: DSprintResult[];
  qualifying: DQualifying[];
  drivers: DDriver[];
  constructors: DConstructor[];
}

/** Hours after the scheduled start before we expect results to be published. */
export const FINISH_DELAY_HOURS = 2;

export function raceStartMs(r: Pick<DRace, 'date' | 'time'>): number {
  return Date.parse(`${r.date}T${r.time ?? '23:59:59Z'}`);
}

export function isFinished(r: Pick<DRace, 'date' | 'time'>, now: Date): boolean {
  return raceStartMs(r) + FINISH_DELAY_HOURS * 3600_000 <= now.getTime();
}

function firstRace(mr: any): any | undefined {
  return mr?.RaceTable?.Races?.[0];
}

function collectEntities(races: any[], drivers: Map<string, DDriver>, constructors: Map<string, DConstructor>) {
  for (const race of races)
    for (const key of ['Results', 'SprintResults', 'QualifyingResults'])
      for (const row of race[key] ?? []) {
        if (row.Driver) drivers.set(row.Driver.driverId, normDriver(row.Driver));
        if (row.Constructor) constructors.set(row.Constructor.constructorId, normConstructor(row.Constructor));
      }
}

/** Fetch results, sprint and qualifying for one round. */
export async function fetchRoundData(client: JolpicaClient, season: number, round: number, hasSprint: boolean): Promise<RoundData> {
  const out: RoundData = { results: [], sprints: [], qualifying: [], drivers: [], constructors: [] };
  const dm = new Map<string, DDriver>();
  const cm = new Map<string, DConstructor>();
  const res = firstRace(await client.getAll(`${season}/${round}/results`));
  if (res) {
    out.results = normResults(res);
    collectEntities([res], dm, cm);
  }
  if (hasSprint) {
    const sp = firstRace(await client.getAll(`${season}/${round}/sprint`));
    if (sp) {
      out.sprints = normSprints(sp);
      collectEntities([sp], dm, cm);
    }
  }
  const q = firstRace(await client.getAll(`${season}/${round}/qualifying`));
  if (q) {
    out.qualifying = normQualifying(q);
    collectEntities([q], dm, cm);
  }
  out.drivers = [...dm.values()];
  out.constructors = [...cm.values()];
  return out;
}

/** Fetch laps and compute laps-led rows for a race (empty if the lap data is not available). */
export async function fetchLapsLed(
  client: JolpicaClient,
  season: number,
  round: number,
  results: DResult[],
  coverage: Dataset['lapsLedCoverage'],
): Promise<DLapsLed[]> {
  const maxRow = results.find((r) => r.driverId === MAX_ID);
  if (coverage === 'max-only' && (!maxRow || maxRow.positionText === 'W' || maxRow.positionText === 'F')) return [];
  const path = coverage === 'all-drivers' ? `${season}/${round}/laps` : `${season}/${round}/drivers/${MAX_ID}/laps`;
  const mr = await client.getAll(path);
  const timings = flattenLaps(mr?.RaceTable?.Races ?? []);
  const rows = computeLapsLed(season, round, timings, raceLapsOf(results, timings), coverage === 'max-only' ? MAX_ID : undefined);
  if (coverage === 'all-drivers' && rows.length && maxRow && maxRow.positionText !== 'W' && maxRow.positionText !== 'F' && !rows.some((r) => r.driverId === MAX_ID))
    rows.push({ season, round, driverId: MAX_ID, lapsLed: 0, raceLaps: rows[0].raceLaps, ledEveryLap: false });
  return rows;
}

const raceKey = (x: { season: number; round: number }) => `${x.season}|${x.round}`;

export async function sync(ds: Dataset, opts: SyncOptions): Promise<SyncResult> {
  const log = opts.log ?? (() => {});
  const client = opts.client ?? new JolpicaClient({ log });
  const out: Dataset = structuredClone(ds);
  const changed = new Map<string, { season: number; round: number }>();
  const corrections = new Map<string, { season: number; round: number }>();
  const drivers = new Map<string, DDriver>();
  const constructors = new Map<string, DConstructor>();

  // 1. schedule of the current season (incl. future rounds)
  const sched = await client.getAll('current');
  const raceList: any[] = sched?.RaceTable?.Races ?? [];
  if (!raceList.length) {
    log('no current-season schedule available; nothing to do');
    return { dataset: out, changed: [], corrections: [] };
  }
  out.schedule = raceList.map((r) => normRace(r, Boolean(r.Sprint))).sort(cmpSR);
  const season = out.schedule[0].season;

  const processed = new Set(out.races.map(raceKey));
  const replaceRound = (s: number, r: number, d: { results: DResult[]; sprints: DSprintResult[]; qualifying: DQualifying[] }, hasSprint: boolean) => {
    const keep = <T extends { season: number; round: number }>(a: T[]) => a.filter((x) => !(x.season === s && x.round === r));
    out.results = [...keep(out.results), ...d.results];
    out.qualifying = [...keep(out.qualifying), ...d.qualifying];
    out.sprints = hasSprint ? [...keep(out.sprints), ...d.sprints] : out.sprints;
  };
  const setLaps = (s: number, r: number, rows: DLapsLed[]) => {
    out.lapsLed = [...out.lapsLed.filter((x) => !(x.season === s && x.round === r)), ...rows];
  };

  // 2. new finished rounds
  const fresh = new Set<string>();
  for (const race of out.schedule) {
    const k = raceKey(race);
    if (processed.has(k)) continue;
    if (!isFinished(race, opts.now)) continue;
    const data = await fetchRoundData(client, race.season, race.round, race.hasSprint);
    if (!isRoundComplete(data.results)) {
      log(`round ${k}: results incomplete (${data.results.length} rows); will retry next run`);
      continue;
    }
    log(`round ${k}: new race (${race.name})`);
    replaceRound(race.season, race.round, data, race.hasSprint);
    out.races.push(race);
    for (const d of data.drivers) drivers.set(d.driverId, d);
    for (const c of data.constructors) constructors.set(c.constructorId, c);
    try {
      setLaps(race.season, race.round, await fetchLapsLed(client, race.season, race.round, data.results, out.lapsLedCoverage));
    } catch (e) {
      log(`round ${k}: lap data unavailable (${(e as Error).message}); will be retried`);
    }
    fresh.add(k);
    changed.set(k, { season: race.season, round: race.round });
  }

  // 3. re-fetch the last 2 processed rounds of the current season (stewards' corrections, late lap data)
  const lastTwo = out.races
    .filter((r) => r.season === season && !fresh.has(raceKey(r)))
    .sort(cmpSR)
    .slice(-2);
  for (const race of lastTwo) {
    const k = raceKey(race);
    const sched1 = out.schedule.find((s) => s.round === race.round);
    const hasSprint = sched1?.hasSprint ?? race.hasSprint;
    const data = await fetchRoundData(client, race.season, race.round, hasSprint);
    if (!isRoundComplete(data.results)) {
      log(`round ${k}: re-fetch returned incomplete data; keeping stored data`);
      continue;
    }
    const old = {
      results: out.results.filter((x) => x.season === race.season && x.round === race.round),
      sprints: out.sprints.filter((x) => x.season === race.season && x.round === race.round),
      qualifying: out.qualifying.filter((x) => x.season === race.season && x.round === race.round),
    };
    const diff =
      !sameRows(old.results, data.results, resultKey) ||
      (hasSprint && data.sprints.length > 0 && !sameRows(old.sprints, data.sprints, resultKey)) ||
      (data.qualifying.length > 0 && !sameRows(old.qualifying, data.qualifying, qualKey));
    if (diff) {
      log(`round ${k}: CORRECTION detected`);
      replaceRound(race.season, race.round, data, hasSprint);
      for (const d of data.drivers) drivers.set(d.driverId, d);
      for (const c of data.constructors) constructors.set(c.constructorId, c);
      corrections.set(k, { season: race.season, round: race.round });
      changed.set(k, { season: race.season, round: race.round });
    }
    const haveLaps = out.lapsLed.some((x) => x.season === race.season && x.round === race.round);
    if (diff || !haveLaps) {
      try {
        const rows = await fetchLapsLed(client, race.season, race.round, diff ? data.results : old.results, out.lapsLedCoverage);
        const prev = out.lapsLed.filter((x) => x.season === race.season && x.round === race.round);
        if (rows.length && !sameRows(prev, rows, (x) => JSON.stringify(x))) {
          setLaps(race.season, race.round, rows);
          changed.set(k, { season: race.season, round: race.round });
        }
      } catch (e) {
        log(`round ${k}: lap data unavailable (${(e as Error).message})`);
      }
    }
  }

  // 4. current-season final standings (only meaningful once at least one race was processed)
  if (out.races.some((r) => r.season === season)) {
    const ds1 = await client.getAll(`${season}/driverStandings`);
    const dl = ds1?.StandingsTable?.StandingsLists?.[0];
    if (dl?.DriverStandings?.length) {
      for (const s of dl.DriverStandings) drivers.set(s.Driver.driverId, normDriver(s.Driver));
      out.driverStandings = [...out.driverStandings.filter((x) => x.season !== season), ...normDriverStandings(dl)];
    }
    const cs = await client.getAll(`${season}/constructorStandings`);
    const cl = cs?.StandingsTable?.StandingsLists?.[0];
    if (cl?.ConstructorStandings?.length) {
      for (const s of cl.ConstructorStandings) constructors.set(s.Constructor.constructorId, normConstructor(s.Constructor));
      out.constructorStandings = [...out.constructorStandings.filter((x) => x.season !== season), ...normConstructorStandings(cl)];
    }
  }

  // 5. entities seen for the first time
  for (const [id, d] of drivers) if (!out.drivers[id]) out.drivers[id] = d;
  for (const [id, c] of constructors) if (!out.constructors[id]) out.constructors[id] = c;

  out.races.sort(cmpSR);
  const sortSR = (a: { season: number; round: number }, b: { season: number; round: number }) => cmpSR(a, b);
  out.results.sort((a, b) => sortSR(a, b) || a.positionOrder - b.positionOrder);
  out.sprints.sort((a, b) => sortSR(a, b) || a.positionOrder - b.positionOrder);
  out.qualifying.sort((a, b) => sortSR(a, b) || a.position - b.position);
  out.lapsLed.sort((a, b) => sortSR(a, b) || b.lapsLed - a.lapsLed || a.driverId.localeCompare(b.driverId));

  return { dataset: out, changed: [...changed.values()].sort(cmpSR), corrections: [...corrections.values()].sort(cmpSR) };
}
