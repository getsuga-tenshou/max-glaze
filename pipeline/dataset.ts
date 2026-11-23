/**
 * Normalized, committed dataset (data/raw/*.json) produced by the fetch layer (jolpica/bootstrap/sync)
 * and consumed by the pure compute layer (pipeline/compute/*). Owned by the coordinator.
 *
 * Conventions:
 *  - All arrays sorted by (season, round) ascending, then by positionOrder / position.
 *  - Numbers are numbers (parse API strings). Missing numeric => null, never NaN.
 *  - driverId / constructorId / circuitId are Jolpica (Ergast) ids, e.g. 'max_verstappen', 'red_bull'.
 */

export interface DRace {
  season: number;
  round: number;
  name: string; // raceName
  date: string; // YYYY-MM-DD
  time: string | null; // HH:MM:SSZ if known
  circuitId: string;
  circuitName: string;
  locality: string;
  country: string;
  hasSprint: boolean;
}

export interface DDriver {
  driverId: string;
  givenName: string;
  familyName: string;
  dob: string | null; // YYYY-MM-DD
  nationality: string;
  code: string | null;
  permanentNumber: string | null;
}

export interface DConstructor {
  constructorId: string;
  name: string;
  nationality: string;
}

/** One row per classified/entered driver in a Grand Prix (from /results). */
export interface DResult {
  season: number;
  round: number;
  driverId: string;
  constructorId: string;
  grid: number; // 0 = pit lane / no grid slot
  position: number | null; // finishing position as number when available
  positionText: string; // 'R','D','E','W','F','N' or a number string
  positionOrder: number; // 1..n ordering incl. non-classified
  points: number;
  laps: number;
  status: string; // 'Finished', '+1 Lap', 'Engine', 'Did not qualify', ...
  fastestLapRank: number | null; // FastestLap.rank (reliable from 2004)
  fastestLapTime: string | null;
}

/** Sprint race rows (from /sprint), 2021+. */
export interface DSprintResult {
  season: number;
  round: number;
  driverId: string;
  constructorId: string;
  grid: number;
  position: number | null;
  positionText: string;
  positionOrder: number;
  points: number;
  laps: number;
  status: string;
}

/** Qualifying classification (from /qualifying), available ~1994+. */
export interface DQualifying {
  season: number;
  round: number;
  driverId: string;
  constructorId: string;
  position: number;
}

/**
 * Per-race lap leadership derived from lap data (1996+).
 * Rows exist for every (race, driver) who led >= 1 lap, PLUS a row for Max in every race he started
 * (lapsLed may be 0). `coverage` tells the compute layer whether all drivers or only Max are covered.
 */
export interface DLapsLed {
  season: number;
  round: number;
  driverId: string;
  lapsLed: number;
  raceLaps: number; // laps completed by the winner
  ledEveryLap: boolean;
}

/** Fastest lap per race derived from lap_times when FastestLap rank is unavailable (1996–2003). */
export interface DDerivedFastestLap {
  season: number;
  round: number;
  driverId: string;
  timeMs: number;
}

/** Final drivers' standings per season (all positions). */
export interface DDriverStanding {
  season: number;
  driverId: string;
  position: number | null; // null if unclassified
  points: number;
  wins: number;
  constructorIds: string[];
}

/** Final constructors' standings per season (1958+). */
export interface DConstructorStanding {
  season: number;
  constructorId: string;
  position: number | null;
  points: number;
  wins: number;
}

/**
 * Curated all-time totals for stats the API cannot fully derive (see seed/curated.json).
 * `asOf` is the last race included in these totals.
 */
export interface DCuratedStat {
  key: 'fastestLaps' | 'hatTricks' | 'grandSlams' | 'lapsLed';
  asOf: { season: number; round: number };
  sourceUrl: string;
  retrieved: string; // YYYY-MM-DD
  totals: { driverId: string; name: string; value: number }[];
}

export interface Dataset {
  races: DRace[]; // every championship race held so far (completed only)
  schedule: DRace[]; // current season full calendar (incl. future rounds)
  drivers: Record<string, DDriver>;
  constructors: Record<string, DConstructor>;
  results: DResult[];
  sprints: DSprintResult[];
  qualifying: DQualifying[];
  lapsLed: DLapsLed[];
  lapsLedCoverage: 'all-drivers' | 'max-only';
  lapsLedFromSeason: number; // 1996
  derivedFastestLaps: DDerivedFastestLap[]; // empty if lap_times unavailable
  driverStandings: DDriverStanding[];
  constructorStandings: DConstructorStanding[];
  curated: DCuratedStat[];
}

/** File layout of the committed dataset. */
export const RAW_FILES = {
  races: 'data/raw/races.json',
  schedule: 'data/raw/schedule.json',
  drivers: 'data/raw/drivers.json',
  constructors: 'data/raw/constructors.json',
  results: 'data/raw/results.json',
  sprints: 'data/raw/sprints.json',
  qualifying: 'data/raw/qualifying.json',
  lapsLed: 'data/raw/laps-led.json',
  derivedFastestLaps: 'data/raw/derived-fastest-laps.json',
  driverStandings: 'data/raw/driver-standings.json',
  constructorStandings: 'data/raw/constructor-standings.json',
  coverage: 'data/raw/coverage.json', // { lapsLedCoverage, lapsLedFromSeason }
  curated: 'seed/curated.json',
} as const;

export const MAX_ID = 'max_verstappen';
