import type { DriverRef, RaceRef, SeasonRecord, Streak, Unit, YoungestRecord } from '../../src/lib/types';
import type { Aggregates } from './aggregate';
import { STREAK_KINDS } from './aggregate';
import type { Prepared } from './core';
import { MAX_ID, ageDays, ageDisplay, driverRef, round2 } from './core';
import type { Cfg } from './rankings';
import { display, rankDesc } from './rankings';

export function buildStreaks(P: Prepared, A: Aggregates, debut: RaceRef): Streak[] {
  const maxA = A.agg.get(MAX_ID);
  const out: Streak[] = [];
  STREAK_KINDS.forEach((kind, k) => {
    const mBest = maxA?.best[k] ?? 0;
    let overall = 0;
    let rank = 1;
    for (const a of A.agg.values()) {
      const b = a.best[k] as number;
      if (b > overall) overall = b;
      if (b > mBest) rank++;
    }
    const holders: Streak['record'] = [];
    if (overall > 0) {
      const hs = [...A.agg.values()].filter((a) => a.best[k] === overall);
      for (const a of hs) {
        holders.push({
          holder: driverRef(P.ds, a.id), value: overall,
          from: (P.races[a.bFrom[k] as number] as { ref: RaceRef }).ref, to: (P.races[a.bTo[k] as number] as { ref: RaceRef }).ref,
        });
      }
      holders.sort((x, y) => x.holder.name.localeCompare(y.holder.name));
    }
    out.push({
      key: kind.key,
      label: kind.label,
      value: mBest,
      from: maxA && mBest > 0 ? (P.races[maxA.bFrom[k] as number] as { ref: RaceRef }).ref : debut,
      to: maxA && mBest > 0 ? (P.races[maxA.bTo[k] as number] as { ref: RaceRef }).ref : debut,
      current: maxA?.len[k] ?? 0,
      rank,
      record: holders,
    });
  });
  return out;
}

interface SeasonEntry { holder: DriverRef; season: number; value: number }

export function buildSeasonRecords(P: Prepared, A: Aggregates, cfg: Cfg): SeasonRecord[] {
  const ds = P.ds;
  const defs: { key: string; label: string; unit: Unit; entries: SeasonEntry[]; note?: string }[] = [];
  const mk = (key: string, label: string, unit: Unit, f: (s: import('./aggregate').SeasonAgg) => number, note?: string, filter?: (s: import('./aggregate').SeasonAgg) => boolean) => {
    const entries: SeasonEntry[] = [];
    for (const s of A.seasons.values()) {
      if (filter && !filter(s)) continue;
      const v = f(s);
      if (v > 0) entries.push({ holder: driverRef(ds, s.driverId), season: s.season, value: v });
    }
    defs.push({ key, label, unit, entries, note });
  };
  mk('seasonWins', 'Most wins in a season', 'count', (s) => s.wins);
  mk('seasonPodiums', 'Most podiums in a season', 'count', (s) => s.podiums);
  mk('seasonPoles', 'Most poles in a season', 'count', (s) => s.poles);
  mk('seasonPoints', 'Most points in a season', 'points', (s) => round2(s.points), 'Race + sprint points as scored by the results (no dropped-score adjustment)');
  mk('seasonWinPct', 'Highest win rate in a season', 'percent', (s) => round2((s.wins / s.starts) * 100), `Min. ${cfg.minSeasonStarts} starts in the season`, (s) => s.starts >= cfg.minSeasonStarts);
  mk('seasonModernPoints', 'Most points in a season (modern 25-18-15 scoring)', 'points', (s) => s.modern, 'Race results re-scored 25-18-15-12-10-8-6-4-2-1; no sprint or fastest-lap points');
  mk('seasonConsecutiveWins', 'Most consecutive wins in a season', 'count', (s) => s.cons);

  // title margin: champions of completed seasons <= asOf
  const margin: SeasonEntry[] = [];
  const bySeason = new Map<number, typeof ds.driverStandings>();
  for (const st of ds.driverStandings) {
    const sr = P.seasonRange.get(st.season);
    if (!sr || !sr.complete || sr.last > A.asOfIdx) continue;
    const l = bySeason.get(st.season) ?? [];
    l.push(st);
    bySeason.set(st.season, l);
  }
  for (const [season, list] of bySeason) {
    const champ = list.find((s) => s.position === 1);
    const p2 = list.find((s) => s.position === 2);
    if (champ && p2) margin.push({ holder: driverRef(ds, champ.driverId), season, value: round2(champ.points - p2.points) });
  }
  defs.push({ key: 'titleMargin', label: 'Biggest championship-winning margin', unit: 'points', entries: margin.filter((m) => m.value > 0), note: 'Champion minus runner-up in the final standings (points as scored in that season)' });

  return defs.map((d): SeasonRecord => {
    const ranked = rankDesc(d.entries.map((e) => ({ ...e, name: e.holder.name + e.season })));
    const mine = d.entries.filter((e) => e.holder.driverId === MAX_ID);
    let best: SeasonEntry | null = null;
    for (const e of mine) if (!best || e.value > best.value || (e.value === best.value && e.season > best.season)) best = e;
    const maxRank = best ? 1 + ranked.filter((e) => e.value > (best as SeasonEntry).value).length : ranked.length + 1;
    return {
      key: d.key,
      label: d.label,
      unit: d.unit,
      maxBest: best ? { season: best.season, value: best.value, display: display(best.value, d.unit) } : { season: 0, value: 0, display: '-' },
      maxRank,
      record: ranked.filter((e) => e.rank === 1).map((e) => ({ holder: e.holder, season: e.season, value: e.value })),
      top: ranked.filter((e) => e.rank <= 10).map((e) => ({ holder: e.holder, season: e.season, value: e.value, rank: e.rank })),
      note: d.note,
    };
  });
}

export function buildYoungest(P: Prepared, A: Aggregates): YoungestRecord[] {
  const ds = P.ds;
  const kinds: { key: string; label: string; get: (a: import('./aggregate').Agg) => number }[] = [
    { key: 'firstStart', label: 'Youngest race starter', get: (a) => a.first.start },
    { key: 'firstPoints', label: 'Youngest points scorer', get: (a) => a.first.points },
    { key: 'firstPodium', label: 'Youngest podium finisher', get: (a) => a.first.podium },
    { key: 'firstPole', label: 'Youngest pole-sitter', get: (a) => a.first.pole },
    { key: 'firstWin', label: 'Youngest race winner', get: (a) => a.first.win },
    // fastest laps before FL coverage are unknown, so drivers who debuted earlier are excluded
    { key: 'firstFastestLap', label: 'Youngest fastest-lap setter', get: (a) => (((P.debutSeason.get(a.id) ?? 9999) < P.flStart) ? -1 : a.first.fl) },
  ];
  const titleFirst = new Map<string, number>();
  for (const t of P.titles) {
    if (t.idx > A.asOfIdx) break;
    if (!titleFirst.has(t.driverId)) titleFirst.set(t.driverId, t.idx);
  }
  const all = [...kinds.map((k) => ({ key: k.key, label: k.label, idxOf: (a: { id: string } & import('./aggregate').Agg) => k.get(a) })), {
    key: 'firstTitle', label: 'Youngest World Champion', idxOf: (a: import('./aggregate').Agg) => titleFirst.get(a.id) ?? -1,
  }];
  const out: YoungestRecord[] = [];
  for (const k of all) {
    const list: { id: string; days: number; display: string; idx: number }[] = [];
    for (const a of A.agg.values()) {
      const idx = k.idxOf(a);
      if (idx < 0) continue;
      const dob = ds.drivers[a.id]?.dob;
      if (!dob) continue;
      const date = (P.races[idx] as { race: { date: string } }).race.date;
      list.push({ id: a.id, days: ageDays(dob, date), display: ageDisplay(dob, date), idx });
    }
    if (!list.length) continue;
    list.sort((x, y) => x.days - y.days || x.idx - y.idx || x.id.localeCompare(y.id));
    const rec = list[0] as (typeof list)[number];
    const mine = list.find((l) => l.id === MAX_ID);
    out.push({
      key: k.key,
      label: k.label,
      max: mine ? { ageDays: mine.days, display: mine.display, race: (P.races[mine.idx] as { ref: RaceRef }).ref } : null,
      rank: mine ? 1 + list.filter((l) => l.days < mine.days).length : 0,
      record: { holder: driverRef(ds, rec.id), ageDays: rec.days, display: rec.display, race: (P.races[rec.idx] as { ref: RaceRef }).ref },
    });
  }
  return out;
}
