/**
 * Shared data contract between the stats pipeline (pipeline/) and the site (src/).
 * The pipeline WRITES data/snapshot.json, data/events.json, data/meta.json conforming to these types.
 * The site READS them at build time. Change this file only by coordinator decision.
 */

export interface RaceRef {
  season: number;
  round: number;
  /** e.g. "Dutch Grand Prix" */
  name: string;
  /** ISO date YYYY-MM-DD */
  date: string;
  circuitId: string;
  circuitName: string;
  country: string;
}

export interface DriverRef {
  driverId: string;
  name: string; // "Lewis Hamilton"
  nationality?: string;
}

export type Unit = 'count' | 'percent' | 'points' | 'laps' | 'days' | 'races';
export type DataSource = 'computed' | 'computed+curated' | 'curated';

export interface RankEntry extends DriverRef {
  value: number;
  rank: number; // 1-based, ties share the rank
}

/** A career stat ranked across every driver in F1 history. */
export interface RankedStat {
  key: string; // 'wins', 'poles', 'podiums', 'winPct', ...
  label: string; // 'Race wins'
  unit: Unit;
  better: 'higher' | 'lower';
  max: { value: number; rank: number; tied: boolean; display: string };
  /** Driver(s) directly ahead of Max (null if Max is P1). */
  ahead: RankEntry | null;
  /** Driver directly behind Max. */
  behind: RankEntry | null;
  /** Top 10 (inclusive of ties at P10). */
  top: RankEntry[];
  /** Entries at rank 1. */
  holders: RankEntry[];
  /** Qualifier, e.g. 'Min. 50 starts' or 'Fastest-lap data computed from 2004, curated before'. */
  note?: string;
  source: DataSource;
}

export interface Streak {
  key: string; // 'consecutiveWins', 'consecutivePodiums', 'consecutivePoints', 'consecutiveFrontRows'
  label: string;
  /** Max's best-ever streak */
  value: number;
  from: RaceRef;
  to: RaceRef;
  /** Max's current, still-running streak */
  current: number;
  /** All-time rank of Max's best streak among all drivers */
  rank: number;
  record: { holder: DriverRef; value: number; from: RaceRef; to: RaceRef }[];
}

export interface SeasonSummary {
  season: number;
  constructorId: string;
  team: string;
  starts: number;
  wins: number;
  poles: number;
  podiums: number;
  fastestLaps: number;
  points: number; // race + sprint
  sprintWins: number;
  dnfs: number;
  lapsLed: number;
  winPct: number; // 0-100
  championshipPosition: number;
  champion: boolean;
  /** Points gap to P2 (if champion) or to champion (negative) */
  titleMargin: number;
  /** Races remaining when the title was mathematically clinched (null if not champion) */
  clinchedWithRacesLeft: number | null;
  teammates: DriverRef[];
  teamPoints: number;
  /** Max's share of his team's points, 0-100 */
  shareOfTeamPoints: number;
  /** Where Max's points ALONE would rank in that season's constructors' table (1-based) */
  aloneConstructorsPosition: number;
  /** Number of other constructors Max outscored on his own */
  teamsOutscored: number;
  constructorsCount: number;
}

/** Best single-season figure, all drivers, all seasons. */
export interface SeasonRecord {
  key: string; // 'seasonWins', 'seasonPodiums', 'seasonPoints', 'seasonWinPct', 'seasonPoles', 'seasonModernPoints', 'titleMargin', 'seasonConsecutiveWins'
  label: string;
  unit: Unit;
  maxBest: { season: number; value: number; display: string };
  maxRank: number;
  record: { holder: DriverRef; season: number; value: number }[];
  top: { holder: DriverRef; season: number; value: number; rank: number }[];
  note?: string;
}

export interface YoungestRecord {
  key: string; // 'firstStart', 'firstPoints', 'firstPodium', 'firstPole', 'firstWin', 'firstFastestLap', 'firstTitle'
  label: string;
  max: { ageDays: number; display: string; race: RaceRef } | null;
  rank: number; // 1 = youngest ever
  record: { holder: DriverRef; ageDays: number; display: string; race: RaceRef };
}

export interface CircuitStat {
  circuitId: string;
  name: string;
  country: string;
  starts: number;
  wins: number;
  poles: number;
  podiums: number;
  lastWin: RaceRef | null;
}

export interface TeammateH2H {
  teammate: DriverRef;
  seasons: number[];
  races: number; // races both started
  raceAhead: { max: number; mate: number }; // both classified
  qualiAhead: { max: number; mate: number };
  points: { max: number; mate: number };
}

export interface ConstructorComparison {
  constructorId: string;
  name: string;
  wins: number;
  podiums: number;
  poles: number;
  /** Max's career total for the same metric is greater */
  maxHasMoreWins: boolean;
}

export interface VsConstructorsSeason {
  season: number;
  maxPoints: number;
  maxWins: number;
  /** Wins by every other constructor combined (excludes Max's own wins, includes his teammate's) */
  otherWinsCombined: number;
  table: { constructorId: string; name: string; points: number; wins: number; position: number }[];
  aloneConstructorsPosition: number;
  teamsOutscored: number;
}

export interface VsConstructors {
  allTime: {
    constructorsTotal: number;
    constructorsWithFewerWins: number;
    constructorsWithFewerPodiums: number;
    constructorsWithFewerPoles: number;
    /** Famous constructors Max (alone) has beaten on career wins, sorted by their wins desc */
    notableBeaten: ConstructorComparison[];
    /** Constructors still ahead of Max on wins */
    stillAhead: ConstructorComparison[];
  };
  seasons: VsConstructorsSeason[];
}

export interface WinsBreakdown {
  fromPole: number;
  fromFrontRow: number;
  fromOutsideTop10: number;
  lowestGridWin: { grid: number; race: RaceRef } | null;
  lightsToFlag: number;
  hatTricks: number;
  grandSlams: number;
  comebackWins: { grid: number; race: RaceRef }[]; // wins from grid >= 6, sorted by grid desc
}

export interface RecordHeld {
  key: string;
  label: string;
  value: number;
  display: string;
  kind: 'career' | 'season' | 'streak' | 'youngest' | 'other';
  tied: boolean;
}

export interface Snapshot {
  schemaVersion: 1;
  generatedAt: string; // ISO datetime
  asOf: RaceRef; // latest race included
  driver: {
    driverId: 'max_verstappen';
    name: string;
    code: string; // 'VER'
    permanentNumber: string;
    dob: string;
    nationality: string;
    currentTeam: string;
    debut: RaceRef;
    firstWin: RaceRef;
  };
  /** Raw career totals keyed by stat key (wins, poles, podiums, starts, points, fastestLaps, titles, frontRows,
   *  pointsFinishes, top5, dnfs, racesLed, lapsLed, hatTricks, grandSlams, lightsToFlag, sprintWins, sprintPodiums,
   *  sprintPoles, winPct, polePct, podiumPct, pointsPerStart, ...) */
  career: Record<string, number>;
  rankings: RankedStat[];
  streaks: Streak[];
  seasons: SeasonSummary[];
  seasonRecords: SeasonRecord[];
  youngest: YoungestRecord[];
  circuits: CircuitStat[];
  teammates: TeammateH2H[];
  vsConstructors: VsConstructors;
  winsBreakdown: WinsBreakdown;
  recordsHeld: RecordHeld[];
  /** Short generated glaze lines, e.g. "Max alone would have finished P2 in the 2023 Constructors' Championship." */
  headlines: string[];
  nextRace: (RaceRef & { time?: string }) | null;
  currentSeason: {
    season: number;
    roundsCompleted: number;
    roundsTotal: number;
    position: number | null;
    points: number;
  } | null;
}

export type EventType =
  | 'NEW_RECORD'
  | 'EQUALS_RECORD'
  | 'EXTENDS_RECORD'
  | 'RANK_UP'
  | 'SEASON_RECORD'
  | 'MILESTONE'
  | 'RACE_FEAT';

export interface GlazeEvent {
  /** `${season}-${round}:${type}:${statKey}` (stable, idempotent) */
  id: string;
  type: EventType;
  race: RaceRef;
  statKey: string;
  title: string; // "New all-time record: most wins in a season"
  detail: string; // "19 wins in 2023, beating his own 15 from 2022."
  value?: number;
  passed?: (DriverRef & { value: number })[];
  importance: 1 | 2 | 3; // 3 = headline
}

export interface EventsFile {
  schemaVersion: 1;
  updatedAt: string;
  events: GlazeEvent[]; // newest first
}

export interface Meta {
  schemaVersion: 1;
  lastProcessed: { season: number; round: number } | null;
  lastChecked: string;
  heartbeat: string | null;
  source: 'jolpica-f1';
  bootstrapMethod: 'dump' | 'api' | null;
}

/** Photo manifest entry (src/data/photos.json) — every image must be freely licensed. */
export interface Photo {
  id: string;
  slot: 'hero' | 'season' | 'driver' | 'threeWays' | 'celebration' | 'atmosphere' | 'avatar' | 'background';
  /** Path under src/assets/photos/ */
  file: string;
  alt: string;
  title: string;
  author: string;
  license: string; // 'CC BY-SA 4.0'
  licenseUrl: string;
  sourceUrl: string; // Commons/Flickr file page
  season?: number;
  /** Object-position hint for cropping, e.g. '60% 50%' */
  focus?: string;
  modified: boolean; // cropped/recompressed => true (ShareAlike applies)
}
