import type { DataSource, RankEntry, RankedStat, Unit } from '../../src/lib/types';
import type { Agg, Aggregates } from './aggregate';
import { statTotal } from './aggregate';
import type { CuratedKey, Prepared } from './core';
import { MAX_ID, driverRef, fmtNum, round2, statStart } from './core';

export interface Cfg {
  minStarts: number;
  minSeasonStarts: number;
}

interface Def {
  key: string;
  label: string;
  unit: Unit;
  value: (a: Agg) => number;
  pct?: boolean;
  curated?: CuratedKey;
  note?: string;
}

export function display(v: number, unit: Unit): string {
  if (unit === 'percent') return round2(v).toFixed(2) + '%';
  return fmtNum(v);
}

/** Standard competition ranking over entries sorted desc by value (then name). */
export function rankDesc<T extends { value: number; name: string }>(items: T[]): (T & { rank: number })[] {
  const sorted = [...items].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  let rank = 1;
  return sorted.map((it, i) => {
    if (i > 0 && it.value !== (sorted[i - 1] as T).value) rank = i + 1;
    return { ...it, rank };
  });
}

export function careerValues(P: Prepared, a: Agg): Record<string, number> {
  const starts = a.starts;
  const pct = (n: number) => (starts ? round2((n / starts) * 100) : 0);
  return {
    starts, wins: a.wins, poles: a.poles, podiums: a.podiums, points: round2(a.points),
    fastestLaps: statTotal(P, a, 'fastestLaps'), titles: a.titles, frontRows: a.frontRows,
    pointsFinishes: a.pointsFinishes, top5: a.top5, dnfs: a.dnfs, racesLed: a.racesLed,
    lapsLed: statTotal(P, a, 'lapsLed'), hatTricks: statTotal(P, a, 'hatTricks'), grandSlams: statTotal(P, a, 'grandSlams'),
    lightsToFlag: a.lightsToFlag, winsFromPole: a.winsFromPole, winsFromFrontRow: a.winsFromFrontRow,
    winsFromOutside10: a.winsFromOutside10, sprintWins: a.sprintWins, sprintPodiums: a.sprintPodiums, sprintPoles: a.sprintPoles,
    winPct: pct(a.wins), polePct: pct(a.poles), podiumPct: pct(a.podiums),
    pointsPerStart: starts ? round2(a.points / starts) : 0,
  };
}

export function buildRankings(P: Prepared, A: Aggregates, cfg: Cfg): RankedStat[] {
  const ds = P.ds;
  const maxOnly = ds.lapsLedCoverage === 'max-only';
  const curatedNote = (k: CuratedKey): string | undefined => {
    const c = P.curated[k];
    if (!c) return undefined;
    return `Computed from ${statStart(P, k)}; earlier races from curated career totals as of ${c.asOf.season} round ${c.asOf.round} (${c.sourceUrl}). Drivers not in the curated list are computed only.`;
  };
  const defs: Def[] = [
    { key: 'starts', label: 'Race starts', unit: 'count', value: (a) => a.starts },
    { key: 'wins', label: 'Race wins', unit: 'count', value: (a) => a.wins },
    { key: 'poles', label: 'Pole positions', unit: 'count', value: (a) => a.poles, note: 'Qualifying P1 (2021 sprint weekends: race grid P1; no qualifying data: grid P1)' },
    { key: 'podiums', label: 'Podium finishes', unit: 'count', value: (a) => a.podiums },
    { key: 'points', label: 'Career points', unit: 'points', value: (a) => round2(a.points), note: 'Race + sprint points as scored, without dropped-score adjustments' },
    { key: 'fastestLaps', label: 'Fastest laps', unit: 'count', value: (a) => statTotal(P, a, 'fastestLaps'), curated: 'fastestLaps' },
    { key: 'titles', label: "World Drivers' titles", unit: 'count', value: (a) => a.titles },
    { key: 'frontRows', label: 'Front-row starts', unit: 'count', value: (a) => a.frontRows },
    { key: 'pointsFinishes', label: 'Points finishes', unit: 'count', value: (a) => a.pointsFinishes },
    { key: 'top5', label: 'Top-5 finishes', unit: 'count', value: (a) => a.top5 },
    { key: 'hatTricks', label: 'Hat-tricks (pole, win, fastest lap)', unit: 'count', value: (a) => statTotal(P, a, 'hatTricks'), curated: 'hatTricks' },
    { key: 'grandSlams', label: 'Grand slams (hat-trick + every lap led)', unit: 'count', value: (a) => statTotal(P, a, 'grandSlams'), curated: 'grandSlams' },
    { key: 'lightsToFlag', label: 'Lights-to-flag wins', unit: 'count', value: (a) => a.lightsToFlag, note: `Lap data from ${P.lapsStart}` },
    { key: 'lapsLed', label: 'Laps led', unit: 'laps', value: (a) => statTotal(P, a, 'lapsLed'), curated: 'lapsLed' },
    { key: 'racesLed', label: 'Races led', unit: 'races', value: (a) => a.racesLed, note: `Lap data from ${P.lapsStart}` },
    { key: 'winsFromPole', label: 'Wins from pole', unit: 'count', value: (a) => a.winsFromPole },
    { key: 'sprintWins', label: 'Sprint wins', unit: 'count', value: (a) => a.sprintWins },
    { key: 'winPct', label: 'Win percentage', unit: 'percent', value: (a) => (a.starts ? round2((a.wins / a.starts) * 100) : 0), pct: true },
    { key: 'polePct', label: 'Pole percentage', unit: 'percent', value: (a) => (a.starts ? round2((a.poles / a.starts) * 100) : 0), pct: true },
    { key: 'podiumPct', label: 'Podium percentage', unit: 'percent', value: (a) => (a.starts ? round2((a.podiums / a.starts) * 100) : 0), pct: true },
    { key: 'pointsPerStart', label: 'Points per start', unit: 'points', value: (a) => (a.starts ? round2(a.points / a.starts) : 0), pct: true },
  ];

  const out: RankedStat[] = [];
  const maxAgg = A.agg.get(MAX_ID);
  for (const def of defs) {
    // Max-only lap coverage: lap-derived stats are only known for Max, except curated holders.
    const lapDerivedOthers = maxOnly && (def.key === 'lapsLed' || def.key === 'grandSlams');
    if (maxOnly && (def.key === 'lightsToFlag' || def.key === 'racesLed')) continue; // would falsely rank Max alone
    const curatedTotals = P.curated[def.curated as CuratedKey]?.totals;
    const valueFor = (a: Agg): number | undefined => {
      if (lapDerivedOthers && a.id !== MAX_ID) {
        const t = curatedTotals?.find((x) => x.driverId === a.id);
        return t ? t.value : undefined;
      }
      return def.value(a);
    };
    const entries: { driverId: string; name: string; nationality?: string; value: number }[] = [];
    for (const a of A.agg.values()) {
      if (a.starts <= 0) continue;
      if (def.pct && a.starts < cfg.minStarts) continue;
      const v = valueFor(a);
      if (v === undefined || v <= 0) continue;
      const ref = driverRef(ds, a.id);
      entries.push({ driverId: a.id, name: ref.name, nationality: ref.nationality, value: v });
    }
    const ranked = rankDesc(entries);
    const maxVal = maxAgg ? (valueFor(maxAgg) ?? 0) : 0;
    const eligible = !!maxAgg && maxAgg.starts > 0 && !(def.pct && maxAgg.starts < cfg.minStarts);
    const above = ranked.filter((e) => e.value > maxVal);
    const rank = eligible ? above.length + 1 : 0;
    const same = ranked.filter((e) => e.value === maxVal && e.driverId !== MAX_ID);
    const toEntry = (e: (typeof ranked)[number]): RankEntry => ({ driverId: e.driverId, name: e.name, nationality: e.nationality, value: e.value, rank: e.rank });
    const aheadList = above.length ? ranked.filter((e) => e.value === (above[above.length - 1] as { value: number }).value) : [];
    const behindStart = ranked.find((e) => e.value < maxVal);
    const behindList = behindStart ? ranked.filter((e) => e.value === behindStart.value) : [];
    const source: DataSource = def.curated && P.curated[def.curated] ? 'computed+curated' : 'computed';
    const notes: string[] = [];
    if (def.pct) notes.push(`Min. ${cfg.minStarts} starts`);
    if (def.note) notes.push(def.note);
    if (def.curated) { const n = curatedNote(def.curated); if (n) notes.push(n); }
    if (lapDerivedOthers) notes.push('Lap-level data covers Max only; other drivers use curated totals (curated list only).');
    out.push({
      key: def.key,
      label: def.label,
      unit: def.unit,
      better: 'higher',
      max: { value: maxVal, rank, tied: eligible && same.length > 0 && maxVal > 0, display: display(maxVal, def.unit) },
      ahead: aheadList[0] ? toEntry(aheadList[0]) : null,
      behind: behindList[0] ? toEntry(behindList[0]) : null,
      top: ranked.filter((e) => e.rank <= 10).map(toEntry),
      holders: ranked.filter((e) => e.rank === 1).map(toEntry),
      note: notes.length ? notes.join('. ') : undefined,
      source,
    });
  }
  return out;
}
