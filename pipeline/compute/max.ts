/** Max-specific sections: seasons, circuits, teammates, vs constructors, wins breakdown, title clinch. */
import type {
  CircuitStat, ConstructorComparison, DriverRef, RaceRef, SeasonSummary, TeammateH2H, VsConstructors,
  VsConstructorsSeason, WinsBreakdown,
} from '../../src/lib/types';
import type { Aggregates } from './aggregate';
import type { Prepared, RaceInfo, Row } from './core';
import { MAX_ID, constructorName, driverRef, round2 } from './core';

const refOfIdx = (P: Prepared, idx: number): RaceRef => (P.races[idx] as RaceInfo).ref;

export function maxRowsOf(P: Prepared, asOfIdx: number): Row[] {
  const end = asOfIdx >= 0 ? (P.rowEnd[asOfIdx] as number) : 0;
  const out: Row[] = [];
  for (let i = 0; i < end; i++) {
    const r = P.rows[i] as Row;
    if (r.driverId === MAX_ID) out.push(r);
  }
  return out;
}

export function buildWinsBreakdown(P: Prepared, maxRows: Row[], A: Aggregates, career: Record<string, number>): WinsBreakdown {
  const a = A.agg.get(MAX_ID);
  let lowest: { grid: number; idx: number } | null = null;
  const comebacks: { grid: number; idx: number }[] = [];
  for (const r of maxRows) {
    if (!r.win) continue;
    if (!lowest || r.effGrid >= lowest.grid) lowest = { grid: r.effGrid, idx: r.idx };
    if (r.effGrid >= 6) comebacks.push({ grid: r.effGrid, idx: r.idx });
  }
  comebacks.sort((x, y) => y.grid - x.grid || y.idx - x.idx);
  return {
    fromPole: a?.winsFromPole ?? 0,
    fromFrontRow: a?.winsFromFrontRow ?? 0,
    fromOutsideTop10: a?.winsFromOutside10 ?? 0,
    lowestGridWin: lowest ? { grid: lowest.grid, race: refOfIdx(P, lowest.idx) } : null,
    lightsToFlag: a?.lightsToFlag ?? 0,
    hatTricks: career.hatTricks ?? 0,
    grandSlams: career.grandSlams ?? 0,
    comebackWins: comebacks.map((c) => ({ grid: c.grid, race: refOfIdx(P, c.idx) })),
  };
}

export function buildCircuits(P: Prepared, maxRows: Row[], asOfIdx: number): CircuitStat[] {
  const m = new Map<string, CircuitStat>();
  const get = (idx: number): CircuitStat => {
    const race = (P.races[idx] as RaceInfo).race;
    let c = m.get(race.circuitId);
    if (!c) m.set(race.circuitId, (c = { circuitId: race.circuitId, name: race.circuitName, country: race.country, starts: 0, wins: 0, poles: 0, podiums: 0, lastWin: null }));
    return c;
  };
  for (const r of maxRows) {
    const c = get(r.idx);
    c.starts++;
    if (r.podium) c.podiums++;
    if (r.win) { c.wins++; c.lastWin = refOfIdx(P, r.idx); }
  }
  for (let i = 0; i <= asOfIdx; i++) {
    if ((P.races[i] as RaceInfo).poleDriverId === MAX_ID) get(i).poles++;
  }
  return [...m.values()].sort((a, b) => b.wins - a.wins || b.starts - a.starts || a.name.localeCompare(b.name));
}

export function buildTeammates(P: Prepared, maxRows: Row[]): TeammateH2H[] {
  const m = new Map<string, { seasons: Set<number>; races: number; rAhead: [number, number]; qAhead: [number, number]; pts: [number, number] }>();
  for (const mr of maxRows) {
    const start = mr.idx > 0 ? (P.rowEnd[mr.idx - 1] as number) : 0;
    const end = P.rowEnd[mr.idx] as number;
    const sStart = mr.idx > 0 ? (P.sprintEnd[mr.idx - 1] as number) : 0;
    const sEnd = P.sprintEnd[mr.idx] as number;
    const quali = P.qualiByRace.get(mr.idx);
    for (let i = start; i < end; i++) {
      const o = P.rows[i] as Row;
      if (o.driverId === MAX_ID || o.constructorId !== mr.constructorId) continue;
      let e = m.get(o.driverId);
      if (!e) m.set(o.driverId, (e = { seasons: new Set(), races: 0, rAhead: [0, 0], qAhead: [0, 0], pts: [0, 0] }));
      e.seasons.add(mr.season);
      e.races++;
      if (mr.pos !== null && o.pos !== null && mr.pos !== o.pos) e.rAhead[mr.pos < o.pos ? 0 : 1]++;
      const qm = quali?.get(MAX_ID), qo = quali?.get(o.driverId);
      if (qm !== undefined && qo !== undefined && qm !== qo) e.qAhead[qm < qo ? 0 : 1]++;
      e.pts[0] += mr.points;
      e.pts[1] += o.points;
      for (let j = sStart; j < sEnd; j++) {
        const s = P.sprints[j]!;
        if (s.driverId === MAX_ID) e.pts[0] += s.points;
        else if (s.driverId === o.driverId) e.pts[1] += s.points;
      }
    }
  }
  const out: TeammateH2H[] = [];
  for (const [id, e] of m) {
    out.push({
      teammate: driverRef(P.ds, id), seasons: [...e.seasons].sort((a, b) => a - b), races: e.races,
      raceAhead: { max: e.rAhead[0], mate: e.rAhead[1] }, qualiAhead: { max: e.qAhead[0], mate: e.qAhead[1] },
      points: { max: round2(e.pts[0]), mate: round2(e.pts[1]) },
    });
  }
  return out.sort((a, b) => b.races - a.races || a.teammate.name.localeCompare(b.teammate.name));
}

interface TableRow { constructorId: string; name: string; points: number; wins: number; position: number }

export function seasonTable(P: Prepared, A: Aggregates, season: number): TableRow[] {
  const ds = P.ds;
  const sr = P.seasonRange.get(season);
  const official = ds.constructorStandings.filter((c) => c.season === season);
  let raw: { constructorId: string; points: number; wins: number; position: number | null }[];
  if (sr && sr.complete && sr.last <= A.asOfIdx && official.length) {
    raw = official.map((o) => ({ constructorId: o.constructorId, points: o.points, wins: o.wins, position: o.position }));
  } else {
    raw = [...(A.consSeason.get(season) ?? new Map()).entries()].map(([constructorId, v]) => ({ constructorId, points: v.points, wins: v.wins, position: null }));
  }
  raw.sort((a, b) => b.points - a.points || a.constructorId.localeCompare(b.constructorId));
  let rank = 1;
  return raw.map((r, i) => {
    if (i > 0 && r.points !== (raw[i - 1] as { points: number }).points) rank = i + 1;
    return { constructorId: r.constructorId, name: constructorName(ds, r.constructorId), points: r.points, wins: r.wins, position: r.position ?? rank };
  });
}

function seasonStandingsPoints(P: Prepared, A: Aggregates, season: number): { id: string; points: number }[] {
  const sr = P.seasonRange.get(season);
  const official = P.ds.driverStandings.filter((s) => s.season === season);
  if (sr && sr.complete && sr.last <= A.asOfIdx && official.length) return official.map((s) => ({ id: s.driverId, points: s.points }));
  const out: { id: string; points: number }[] = [];
  for (const s of A.seasons.values()) if (s.season === season) out.push({ id: s.driverId, points: s.points });
  return out;
}

/** GPs still available when title was clinched (null when not computable) */
export function clinchRacesLeft(P: Prepared, season: number): number | null {
  const sr = P.seasonRange.get(season);
  if (!sr) return null;
  const nGp = sr.last - sr.first + 1;
  const cum = new Map<string, number>();
  const fl = season >= 2019 && season <= 2024 ? 1 : 0;
  const sprintMax = season === 2021 ? 3 : season >= 2022 ? 8 : 0;
  let ri = sr.first === 0 ? 0 : (P.rowEnd[sr.first - 1] as number);
  let si = sr.first === 0 ? 0 : (P.sprintEnd[sr.first - 1] as number);
  for (let idx = sr.first; idx <= sr.last; idx++) {
    const rEnd = P.rowEnd[idx] as number;
    for (; ri < rEnd; ri++) { const r = P.rows[ri] as Row; cum.set(r.driverId, (cum.get(r.driverId) ?? 0) + r.points); }
    const sEnd = P.sprintEnd[idx] as number;
    for (; si < sEnd; si++) { const s = P.sprints[si]!; cum.set(s.driverId, (cum.get(s.driverId) ?? 0) + s.points); }
    const gpLeft = sr.last - idx;
    let sprintsLeft = 0;
    for (let j = idx + 1; j <= sr.last; j++) if ((P.races[j] as RaceInfo).race.hasSprint) sprintsLeft++;
    const avail = gpLeft * (25 + fl) + sprintsLeft * sprintMax;
    const mine = cum.get(MAX_ID) ?? 0;
    let best = 0;
    for (const [id, v] of cum) if (id !== MAX_ID && v > best) best = v;
    if (mine - best > avail) return gpLeft;
  }
  return 0;
}

export function buildSeasons(P: Prepared, A: Aggregates, maxRows: Row[]): { seasons: SeasonSummary[]; vs: VsConstructorsSeason[] } {
  const ds = P.ds;
  const bySeason = new Map<number, Row[]>();
  for (const r of maxRows) {
    const l = bySeason.get(r.season) ?? [];
    l.push(r);
    bySeason.set(r.season, l);
  }
  const seasons: SeasonSummary[] = [];
  const vs: VsConstructorsSeason[] = [];
  const titleSeasons = new Set(P.titles.filter((t) => t.driverId === MAX_ID && t.idx <= A.asOfIdx).map((t) => t.season));
  for (const [season, rows] of [...bySeason].sort((a, b) => a[0] - b[0])) {
    const sa = A.seasons.get(MAX_ID + '|' + season)!;
    const cnt = new Map<string, number>();
    for (const r of rows) cnt.set(r.constructorId, (cnt.get(r.constructorId) ?? 0) + 1);
    const cid = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    const mates = new Map<string, DriverRef>();
    let lapsLed = 0, fls = 0, dnfs = 0;
    for (const r of rows) {
      lapsLed += r.lapsLed; if (r.fl) fls++; if (r.dnf) dnfs++;
      const start = r.idx > 0 ? (P.rowEnd[r.idx - 1] as number) : 0;
      for (let i = start; i < (P.rowEnd[r.idx] as number); i++) {
        const o = P.rows[i] as Row;
        if (o.constructorId === r.constructorId && o.driverId !== MAX_ID && !mates.has(o.driverId)) mates.set(o.driverId, driverRef(ds, o.driverId));
      }
    }
    const sprintWins = P.sprints.filter((s) => s.idx <= A.asOfIdx && s.season === season && s.driverId === MAX_ID && s.pos === 1).length;
    const standings = seasonStandingsPoints(P, A, season);
    const mine = standings.find((s) => s.id === MAX_ID)?.points ?? sa.points;
    const others = standings.filter((s) => s.id !== MAX_ID);
    const bestOther = others.reduce((m, s) => Math.max(m, s.points), 0);
    const official = ds.driverStandings.find((s) => s.season === season && s.driverId === MAX_ID);
    const sr = P.seasonRange.get(season);
    const completeOfficial = !!(sr && sr.complete && sr.last <= A.asOfIdx && official);
    const pos = completeOfficial && official!.position ? official!.position : 1 + others.filter((s) => s.points > mine).length;
    const table = seasonTable(P, A, season);
    const teamRow = table.find((t) => t.constructorId === cid);
    const teamPoints = A.consSeason.get(season)?.get(cid)?.points ?? teamRow?.points ?? 0;
    let maxTeamPts = 0;
    for (const r of rows) if (r.constructorId === cid) maxTeamPts += r.points;
    for (const s of P.sprints) if (s.idx <= A.asOfIdx && s.season === season && s.driverId === MAX_ID && s.constructorId === cid) maxTeamPts += s.points;
    const alone = 1 + table.filter((t) => t.points > sa.points).length;
    const outscored = table.filter((t) => t.constructorId !== cid && t.points < sa.points).length;
    const champion = titleSeasons.has(season);
    seasons.push({
      season, constructorId: cid, team: constructorName(ds, cid), starts: sa.starts, wins: sa.wins, poles: sa.poles, podiums: sa.podiums,
      fastestLaps: fls, points: round2(sa.points), sprintWins, dnfs, lapsLed,
      winPct: sa.starts ? round2((sa.wins / sa.starts) * 100) : 0, championshipPosition: pos, champion,
      titleMargin: round2(mine - bestOther), clinchedWithRacesLeft: champion ? clinchRacesLeft(P, season) : null,
      teammates: [...mates.values()], teamPoints: round2(teamPoints),
      shareOfTeamPoints: teamPoints > 0 ? round2((maxTeamPts / teamPoints) * 100) : 0,
      aloneConstructorsPosition: alone, teamsOutscored: outscored, constructorsCount: table.length,
    });
    let otherWins = 0;
    if (sr) for (let i = sr.first; i <= Math.min(sr.last, A.asOfIdx); i++) {
      const w = (P.races[i] as RaceInfo).winnerId;
      if (w && w !== MAX_ID) otherWins++;
    }
    vs.push({ season, maxPoints: round2(sa.points), maxWins: sa.wins, otherWinsCombined: otherWins, table, aloneConstructorsPosition: alone, teamsOutscored: outscored });
  }
  return { seasons, vs };
}

export function buildVsAllTime(P: Prepared, A: Aggregates): VsConstructors['allTime'] {
  const a = A.agg.get(MAX_ID);
  const mw = a?.wins ?? 0, mp = a?.podiums ?? 0, mpo = a?.poles ?? 0;
  const list: ConstructorComparison[] = [];
  for (const c of A.cons.values()) {
    if (c.starts <= 0) continue;
    list.push({ constructorId: c.id, name: constructorName(P.ds, c.id), wins: c.wins, podiums: c.podiums, poles: c.poles, maxHasMoreWins: mw > c.wins });
  }
  const byWins = (x: ConstructorComparison, y: ConstructorComparison) => y.wins - x.wins || x.name.localeCompare(y.name);
  return {
    constructorsTotal: list.length,
    constructorsWithFewerWins: list.filter((c) => c.wins < mw).length,
    constructorsWithFewerPodiums: list.filter((c) => c.podiums < mp).length,
    constructorsWithFewerPoles: list.filter((c) => c.poles < mpo).length,
    notableBeaten: list.filter((c) => c.wins >= 1 && c.wins < mw).sort(byWins).slice(0, 12),
    stillAhead: list.filter((c) => c.wins > mw).sort(byWins),
  };
}
