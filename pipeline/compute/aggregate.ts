import type { Prepared, Row } from './core';
import { MODERN_POINTS } from './core';

export const STREAK_KINDS = [
  { key: 'consecutiveWins', label: 'Consecutive race wins' },
  { key: 'consecutivePodiums', label: 'Consecutive podium finishes' },
  { key: 'consecutivePoints', label: 'Consecutive points finishes' },
  { key: 'consecutiveFrontRows', label: 'Consecutive front-row starts' },
] as const;

export interface Agg {
  id: string;
  starts: number;
  wins: number;
  poles: number;
  podiums: number;
  points: number;
  fl: number; // computed fastest laps (no baseline)
  titles: number;
  frontRows: number;
  pointsFinishes: number;
  top5: number;
  dnfs: number;
  racesLed: number;
  lapsLed: number;
  hat: number;
  gs: number;
  lightsToFlag: number;
  winsFromPole: number;
  winsFromFrontRow: number;
  winsFromOutside10: number;
  sprintWins: number;
  sprintPodiums: number;
  sprintPoles: number;
  /** first-occurrence race idx (-1 none) */
  first: { start: number; points: number; podium: number; pole: number; win: number; fl: number };
  len: number[];
  from: number[];
  best: number[];
  bFrom: number[];
  bTo: number[];
}

export interface SeasonAgg {
  driverId: string;
  season: number;
  starts: number;
  wins: number;
  podiums: number;
  poles: number;
  points: number;
  modern: number;
  cons: number;
  curCons: number;
}

export interface ConsAgg {
  id: string;
  starts: number;
  wins: number;
  podiums: number;
  poles: number;
}

export interface Aggregates {
  asOfIdx: number;
  agg: Map<string, Agg>;
  seasons: Map<string, SeasonAgg>; // `${driverId}|${season}`
  cons: Map<string, ConsAgg>;
  consSeason: Map<number, Map<string, { points: number; wins: number }>>;
}

export function newAgg(id: string): Agg {
  return {
    id, starts: 0, wins: 0, poles: 0, podiums: 0, points: 0, fl: 0, titles: 0, frontRows: 0, pointsFinishes: 0, top5: 0,
    dnfs: 0, racesLed: 0, lapsLed: 0, hat: 0, gs: 0, lightsToFlag: 0, winsFromPole: 0, winsFromFrontRow: 0,
    winsFromOutside10: 0, sprintWins: 0, sprintPodiums: 0, sprintPoles: 0,
    first: { start: -1, points: -1, podium: -1, pole: -1, win: -1, fl: -1 },
    len: [0, 0, 0, 0], from: [0, 0, 0, 0], best: [0, 0, 0, 0], bFrom: [0, 0, 0, 0], bTo: [0, 0, 0, 0],
  };
}

export function aggregate(P: Prepared, asOfIdx: number): Aggregates {
  const agg = new Map<string, Agg>();
  const seasons = new Map<string, SeasonAgg>();
  const cons = new Map<string, ConsAgg>();
  const consSeason = new Map<number, Map<string, { points: number; wins: number }>>();
  const A = (id: string): Agg => {
    let a = agg.get(id);
    if (!a) agg.set(id, (a = newAgg(id)));
    return a;
  };
  const S = (id: string, season: number): SeasonAgg => {
    const k = id + '|' + season;
    let s = seasons.get(k);
    if (!s) seasons.set(k, (s = { driverId: id, season, starts: 0, wins: 0, podiums: 0, poles: 0, points: 0, modern: 0, cons: 0, curCons: 0 }));
    return s;
  };
  const C = (id: string): ConsAgg => {
    let c = cons.get(id);
    if (!c) cons.set(id, (c = { id, starts: 0, wins: 0, podiums: 0, poles: 0 }));
    return c;
  };
  const CS = (season: number, cid: string) => {
    let m = consSeason.get(season);
    if (!m) consSeason.set(season, (m = new Map()));
    let e = m.get(cid);
    if (!e) m.set(cid, (e = { points: 0, wins: 0 }));
    return e;
  };

  if (asOfIdx < 0) return { asOfIdx, agg, seasons, cons, consSeason };

  const end = P.rowEnd[asOfIdx] as number;
  const seasonRun = new Map<string, number>(); // driver -> season of current run
  for (let i = 0; i < end; i++) {
    const r = P.rows[i] as Row;
    const a = A(r.driverId);
    const s = S(r.driverId, r.season);
    const c = C(r.constructorId);
    const cs = CS(r.season, r.constructorId);
    a.starts++; s.starts++; c.starts++;
    if (a.first.start < 0) a.first.start = r.idx;
    a.points += r.points; s.points += r.points; cs.points += r.points;
    if (r.pos !== null && r.pos <= 10) s.modern += MODERN_POINTS[r.pos - 1] as number;
    if (r.win) {
      a.wins++; s.wins++; c.wins++; cs.wins++;
      if (a.first.win < 0) a.first.win = r.idx;
      if (r.pole) a.winsFromPole++;
      if (r.frontRow) a.winsFromFrontRow++;
      if (r.effGrid > 10) a.winsFromOutside10++;
      if (r.ledEveryLap) a.lightsToFlag++;
    }
    if (r.podium) {
      a.podiums++; s.podiums++; c.podiums++;
      if (a.first.podium < 0) a.first.podium = r.idx;
    }
    if (r.pointsFinish) {
      a.pointsFinishes++;
      if (a.first.points < 0) a.first.points = r.idx;
    }
    if (r.pos !== null && r.pos <= 5) a.top5++;
    if (r.dnf) a.dnfs++;
    if (r.frontRow) a.frontRows++;
    if (r.lapsLed > 0) a.racesLed++;
    a.lapsLed += r.lapsLed;
    if (r.fl) {
      a.fl++;
      if (a.first.fl < 0) a.first.fl = r.idx;
    }
    if (r.pole && r.win && r.fl) a.hat++;
    if (r.pole && r.win && r.fl && r.ledEveryLap) a.gs++;

    // streaks (over the driver's own starts)
    const conds = [r.win, r.podium, r.pointsFinish, r.frontRow];
    for (let k = 0; k < 4; k++) {
      if (conds[k]) {
        if (a.len[k] === 0) a.from[k] = r.idx;
        a.len[k] = (a.len[k] as number) + 1;
        if ((a.len[k] as number) >= (a.best[k] as number)) {
          a.best[k] = a.len[k] as number;
          a.bFrom[k] = a.from[k] as number;
          a.bTo[k] = r.idx;
        }
      } else a.len[k] = 0;
    }
    // in-season consecutive wins
    if (seasonRun.get(r.driverId) !== r.season) {
      seasonRun.set(r.driverId, r.season);
      s.curCons = 0;
    }
    if (r.win) {
      s.curCons++;
      if (s.curCons > s.cons) s.cons = s.curCons;
    } else s.curCons = 0;
  }

  // poles (race level; the pole-sitter need not have started)
  for (let i = 0; i <= asOfIdx; i++) {
    const ri = P.races[i]!;
    if (!ri.poleDriverId) continue;
    const a = A(ri.poleDriverId);
    a.poles++;
    S(ri.poleDriverId, ri.race.season).poles++;
    if (ri.poleConstructorId) C(ri.poleConstructorId).poles++;
    if (a.first.pole < 0) a.first.pole = ri.idx;
  }

  // sprints
  const sEnd = P.sprintEnd[asOfIdx] as number;
  for (let i = 0; i < sEnd; i++) {
    const r = P.sprints[i]!;
    const a = A(r.driverId);
    a.points += r.points;
    S(r.driverId, r.season).points += r.points;
    CS(r.season, r.constructorId).points += r.points;
    if (r.pos === 1) a.sprintWins++;
    if (r.pos !== null && r.pos <= 3) a.sprintPodiums++;
    if (r.grid === 1) a.sprintPoles++;
  }

  for (const t of P.titles) {
    if (t.idx > asOfIdx) break;
    A(t.driverId).titles++;
  }
  return { asOfIdx, agg, seasons, cons, consSeason };
}

/** Career total of a stat incl. curated baseline (computed+curated stats). */
export function statTotal(P: Prepared, a: Agg, key: 'fastestLaps' | 'hatTricks' | 'grandSlams' | 'lapsLed'): number {
  const base = P.baselines[key].get(a.id) ?? 0;
  switch (key) {
    case 'fastestLaps': return a.fl + base;
    case 'hatTricks': return a.hat + base;
    case 'grandSlams': return a.gs + base;
    case 'lapsLed': return a.lapsLed + base;
  }
}
