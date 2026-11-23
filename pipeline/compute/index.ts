import type { Dataset } from '../dataset';
import { MAX_ID } from '../dataset';
import type { RaceRef, RecordHeld, Snapshot } from '../../src/lib/types';
import { aggregate, newAgg } from './aggregate';
import { careerValues, buildRankings, display } from './rankings';
import type { Cfg } from './rankings';
import { buildSeasonRecords, buildStreaks, buildYoungest } from './records';
import {
  buildCircuits, buildSeasons, buildTeammates, buildVsAllTime, buildWinsBreakdown, maxRowsOf,
} from './max';
import { buildHeadlines } from './headlines';
import type { RaceInfo } from './core';
import { constructorName, lastIdxAtOrBefore, prepare } from './core';

export interface ComputeOptions {
  asOf?: { season: number; round: number };
  now?: Date;
  /** Override thresholds (tests). Defaults: 50 career starts, 8 season starts. */
  minStarts?: number;
  minSeasonStarts?: number;
}

export function computeSnapshot(ds: Dataset, opts: ComputeOptions = {}): Snapshot {
  const P = prepare(ds);
  const now = opts.now ?? new Date();
  const cfg: Cfg = { minStarts: opts.minStarts ?? 50, minSeasonStarts: opts.minSeasonStarts ?? 8 };
  const asOfIdx = opts.asOf ? lastIdxAtOrBefore(P, opts.asOf.season, opts.asOf.round) : P.races.length - 1;
  if (asOfIdx < 0) throw new Error('computeSnapshot: no races at or before the requested asOf');
  const asOf = (P.races[asOfIdx] as RaceInfo).ref;
  const A = aggregate(P, asOfIdx);
  const maxA = A.agg.get(MAX_ID);
  const maxRows = maxRowsOf(P, asOfIdx);
  const mdriver = ds.drivers[MAX_ID];
  const debut: RaceRef = maxRows[0] ? (P.races[maxRows[0].idx] as RaceInfo).ref : asOf;
  const firstWinRow = maxRows.find((r) => r.win);
  const firstWin: RaceRef = firstWinRow ? (P.races[firstWinRow.idx] as RaceInfo).ref : debut;

  const career = careerValues(P, maxA ?? newAgg(MAX_ID));
  // lowest winning grid (career)
  const winsBreakdown = buildWinsBreakdown(P, maxRows, A, career);
  career.lowestGridWin = winsBreakdown.lowestGridWin?.grid ?? 0;
  career.seasons = new Set(maxRows.map((r) => r.season)).size;

  const rankings = buildRankings(P, A, cfg);
  const streaks = buildStreaks(P, A, debut);
  const seasonRecords = buildSeasonRecords(P, A, cfg);
  const youngest = buildYoungest(P, A);
  const circuits = buildCircuits(P, maxRows, asOfIdx);
  const teammates = buildTeammates(P, maxRows);
  const { seasons, vs } = buildSeasons(P, A, maxRows);
  const vsConstructors = { allTime: buildVsAllTime(P, A), seasons: vs };

  // records held
  const recordsHeld: RecordHeld[] = [];
  for (const r of rankings) {
    if (r.max.rank === 1 && r.max.value > 0) recordsHeld.push({ key: r.key, label: r.label, value: r.max.value, display: r.max.display, kind: 'career', tied: r.max.tied });
  }
  for (const r of seasonRecords) {
    if (r.maxRank === 1 && r.maxBest.value > 0) {
      recordsHeld.push({ key: r.key, label: r.label, value: r.maxBest.value, display: `${r.maxBest.display} (${r.maxBest.season})`, kind: 'season', tied: r.record.length > 1 });
    }
  }
  for (const st of streaks) {
    if (st.rank === 1 && st.value > 0) recordsHeld.push({ key: st.key, label: st.label, value: st.value, display: String(st.value), kind: 'streak', tied: st.record.length > 1 });
  }
  for (const y of youngest) {
    if (y.max && y.rank === 1) recordsHeld.push({ key: y.key, label: y.label, value: y.max.ageDays, display: y.max.display, kind: 'youngest', tied: y.record.holder.driverId !== MAX_ID });
  }

  const headlines = buildHeadlines({ career, rankings, streaks, seasons, seasonRecords, youngest, vsConstructors, winsBreakdown, circuits, recordsHeld });

  // next race / current season
  const today = now.toISOString().slice(0, 10);
  const next = ds.schedule.find((r) => !P.idxByKey.has(r.season * 1000 + r.round) && r.date >= today) ?? null;
  const schedSeason = ds.schedule[0]?.season;
  let currentSeason: Snapshot['currentSeason'] = null;
  if (schedSeason !== undefined) {
    const completed = P.races.filter((r) => r.idx <= asOfIdx && r.race.season === schedSeason).length;
    const mine = seasons.find((s) => s.season === schedSeason);
    currentSeason = {
      season: schedSeason, roundsCompleted: completed, roundsTotal: ds.schedule.length,
      position: mine ? mine.championshipPosition : null, points: mine ? mine.points : 0,
    };
  }

  const lastRow = maxRows[maxRows.length - 1];
  return {
    schemaVersion: 1,
    generatedAt: now.toISOString(),
    asOf,
    driver: {
      driverId: 'max_verstappen',
      name: mdriver ? `${mdriver.givenName} ${mdriver.familyName}` : 'Max Verstappen',
      code: mdriver?.code ?? 'VER',
      permanentNumber: mdriver?.permanentNumber ?? '1',
      dob: mdriver?.dob ?? '',
      nationality: mdriver?.nationality ?? 'Dutch',
      currentTeam: lastRow ? constructorName(ds, lastRow.constructorId) : '',
      debut,
      firstWin,
    },
    career,
    rankings,
    streaks,
    seasons,
    seasonRecords,
    youngest,
    circuits,
    teammates,
    vsConstructors,
    winsBreakdown,
    recordsHeld,
    headlines,
    nextRace: next
      ? { season: next.season, round: next.round, name: next.name, date: next.date, circuitId: next.circuitId, circuitName: next.circuitName, country: next.country, ...(next.time ? { time: next.time } : {}) }
      : null,
    currentSeason,
  };
}

export { display };
