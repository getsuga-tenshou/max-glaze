/**
 * Event detection: diff the snapshot before a race with the snapshot after it.
 * Pure. Event ids are `${season}-${round}:${type}:${statKey}` so re-running a race is idempotent.
 */
import type { EventType, GlazeEvent, RaceRef, RankEntry, Snapshot } from '../src/lib/types';

export const MILESTONE_STEPS: { key: string; step: number; label: string }[] = [
  { key: 'wins', step: 5, label: 'race wins' },
  { key: 'poles', step: 5, label: 'pole positions' },
  { key: 'podiums', step: 10, label: 'podiums' },
  { key: 'starts', step: 25, label: 'race starts' },
  { key: 'points', step: 250, label: 'career points' },
];

const ord = (n: number): string => `P${n}`;
const names = (xs: { name: string }[]): string => (xs.length <= 1 ? (xs[0]?.name ?? '') : `${xs.slice(0, -1).map((x) => x.name).join(', ')} and ${xs[xs.length - 1]!.name}`);
const lc = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

export function eventId(race: { season: number; round: number }, type: EventType, statKey: string): string {
  return `${race.season}-${race.round}:${type}:${statKey}`;
}

export function detectEvents(before: Snapshot | null, after: Snapshot, race: RaceRef): GlazeEvent[] {
  const events = new Map<string, GlazeEvent>();
  const push = (type: EventType, statKey: string, e: Omit<GlazeEvent, 'id' | 'type' | 'race' | 'statKey'>) => {
    const id = eventId(race, type, statKey);
    if (!events.has(id)) events.set(id, { id, type, race, statKey, ...e });
  };

  if (before) {
    // ---- career rankings ----
    for (const a of after.rankings) {
      const b = before.rankings.find((r) => r.key === a.key);
      if (!b) continue;
      const aRank = a.max.rank;
      if (aRank <= 0 || a.max.value <= 0) continue;
      const bRank = b.max.rank > 0 ? b.max.rank : Infinity;
      const up = a.max.value > b.max.value;
      const afterVals = new Map<string, number>();
      for (const e of [...a.top, ...a.holders, ...(a.ahead ? [a.ahead] : []), ...(a.behind ? [a.behind] : [])]) afterVals.set(e.driverId, e.value);
      const seen = new Set<string>();
      const passed: (RankEntry & { value: number })[] = [];
      for (const e of [...b.top, ...(b.ahead ? [b.ahead] : [])]) {
        if (seen.has(e.driverId)) continue;
        seen.add(e.driverId);
        const now = afterVals.get(e.driverId) ?? e.value;
        if (e.value > b.max.value && now < a.max.value) passed.push({ ...e, value: now });
      }
      const passedOut = passed.map((p) => ({ driverId: p.driverId, name: p.name, nationality: p.nationality, value: p.value }));
      const passedTxt = passed.length ? `, passing ${names(passed)}` : '';
      if (aRank === 1) {
        if (bRank !== 1) {
          if (a.max.tied) {
            const others = a.holders.filter((h) => h.driverId !== 'max_verstappen');
            push('EQUALS_RECORD', a.key, {
              title: `Equals the all-time record: ${lc(a.label)}`,
              detail: `${a.max.display} ${lc(a.label)}, level with ${names(others)}.`,
              value: a.max.value, passed: passedOut.length ? passedOut : undefined, importance: 3,
            });
          } else {
            push('NEW_RECORD', a.key, {
              title: `New all-time record: ${lc(a.label)}`,
              detail: `${a.max.display} ${lc(a.label)} is now the most in F1 history${passedTxt}.`,
              value: a.max.value, passed: passedOut.length ? passedOut : undefined, importance: 3,
            });
          }
        } else if (b.max.tied && !a.max.tied) {
          push('NEW_RECORD', a.key, {
            title: `New all-time record: ${lc(a.label)}`,
            detail: `${a.max.display} ${lc(a.label)} breaks the tie at the top${passedTxt}.`,
            value: a.max.value, passed: passedOut.length ? passedOut : undefined, importance: 3,
          });
        } else if (up && a.unit !== 'percent' && a.key !== 'pointsPerStart') {
          push('EXTENDS_RECORD', a.key, {
            title: `Extends the all-time record: ${lc(a.label)}`,
            detail: `${a.max.display} ${lc(a.label)}, up from ${b.max.display}${a.behind ? `; ${a.behind.name} is next on ${a.behind.value}` : ''}.`,
            value: a.max.value, importance: 2,
          });
        }
      } else if (aRank < bRank) {
        push('RANK_UP', a.key, {
          title: `Climbs to ${ord(aRank)} all time: ${lc(a.label)}`,
          detail: `${passed.length ? `Passes ${names(passed)} for ${ord(aRank)}` : `Moves up to ${ord(aRank)}`} in ${lc(a.label)} (${a.max.display}).`,
          value: a.max.value, passed: passedOut.length ? passedOut : undefined, importance: aRank <= 3 ? 2 : 1,
        });
      }
    }

    // ---- streaks ----
    for (const a of after.streaks) {
      const b = before.streaks.find((s) => s.key === a.key);
      if (!b || a.value <= b.value || a.value <= 0) continue;
      if (a.rank === 1) {
        const tied = a.record.length > 1;
        if (b.rank !== 1) {
          push(tied ? 'EQUALS_RECORD' : 'NEW_RECORD', a.key, {
            title: `${tied ? 'Equals' : 'New'} all-time record: ${lc(a.label)}`,
            detail: `${a.value} in a row${tied ? `, level with ${names(a.record.filter((r) => r.holder.driverId !== 'max_verstappen').map((r) => r.holder))}` : ''}.`,
            value: a.value, importance: 3,
          });
        } else if (a.record.length === 1 && b.rank === 1 && a.record.length === 1 && before.streaks.find((s) => s.key === a.key)!.record.length > 1) {
          push('NEW_RECORD', a.key, { title: `New all-time record: ${lc(a.label)}`, detail: `${a.value} in a row breaks the tie at the top.`, value: a.value, importance: 3 });
        } else {
          push('EXTENDS_RECORD', a.key, { title: `Extends the all-time record: ${lc(a.label)}`, detail: `${a.value} in a row, up from ${b.value}.`, value: a.value, importance: 2 });
        }
      } else if (a.rank < b.rank) {
        push('RANK_UP', a.key, { title: `Climbs to ${ord(a.rank)} all time: ${lc(a.label)}`, detail: `${a.value} in a row moves him up to ${ord(a.rank)}.`, value: a.value, importance: a.rank <= 3 ? 2 : 1 });
      }
    }

    // ---- season records ----
    for (const a of after.seasonRecords) {
      const b = before.seasonRecords.find((s) => s.key === a.key);
      if (!b || a.maxBest.value <= 0) continue;
      const improved = a.maxBest.season === race.season && a.maxBest.value > b.maxBest.value;
      if (!improved) continue;
      const prev = b.maxBest.value > 0
        ? b.maxBest.season === a.maxBest.season ? `up from ${b.maxBest.display}` : `beating his own ${b.maxBest.display} from ${b.maxBest.season}`
        : 'his first on the board';
      if (a.maxRank === 1) {
        const tied = a.record.length > 1;
        push('SEASON_RECORD', a.key, {
          title: `${tied ? 'Equals' : b.maxRank === 1 ? 'Extends' : 'New'} season record: ${lc(a.label)}`,
          detail: `${a.maxBest.display} in ${a.maxBest.season}, ${prev}.`,
          value: a.maxBest.value, importance: 3,
        });
      } else if (a.maxRank < b.maxRank) {
        push('SEASON_RECORD', a.key, {
          title: `Climbs to ${ord(a.maxRank)} for ${lc(a.label)}`,
          detail: `${a.maxBest.display} in ${a.maxBest.season}, ${prev}.`,
          value: a.maxBest.value, importance: 1,
        });
      }
    }

    // ---- youngest records appearing for the first time ----
    for (const a of after.youngest) {
      const b = before.youngest.find((y) => y.key === a.key);
      if (!a.max || a.rank !== 1 || a.max.race.season !== race.season || a.max.race.round !== race.round) continue;
      if (b?.max && b.max.race.season === race.season && b.max.race.round === race.round) continue;
      const tied = a.record.holder.driverId !== 'max_verstappen';
      push(tied ? 'EQUALS_RECORD' : 'NEW_RECORD', a.key, {
        title: `${tied ? 'Equals' : 'New'} record: ${lc(a.label)}`,
        detail: `${a.max.display} old at the ${race.name}.`,
        value: a.max.ageDays, importance: 3,
      });
    }
  }

  // ---- milestones ----
  for (const m of MILESTONE_STEPS) {
    const bv = before?.career[m.key] ?? 0;
    const av = after.career[m.key] ?? 0;
    if (av > 0 && Math.floor(av / m.step) > Math.floor(bv / m.step)) {
      const v = Math.floor(av / m.step) * m.step;
      push('MILESTONE', m.key, { title: `${v} ${m.label}`, detail: `Reaches ${v} ${m.label} at the ${race.name}.`, value: v, importance: 2 });
    }
  }

  // ---- race feats ----
  const d = (k: string): number => (after.career[k] ?? 0) - (before?.career[k] ?? 0);
  if (d('wins') > 0) push('RACE_FEAT', 'win', { title: `Wins the ${race.name}`, detail: `Win number ${after.career.wins} of his career.`, value: after.career.wins, importance: 1 });
  if (d('poles') > 0) push('RACE_FEAT', 'pole', { title: `Pole position at the ${race.name}`, detail: `Pole number ${after.career.poles} of his career.`, value: after.career.poles, importance: 1 });
  if (d('hatTricks') > 0) push('RACE_FEAT', 'hatTrick', { title: `Hat-trick at the ${race.name}`, detail: `Pole, win and fastest lap: hat-trick number ${after.career.hatTricks}.`, value: after.career.hatTricks, importance: 2 });
  if (d('grandSlams') > 0) push('RACE_FEAT', 'grandSlam', { title: `Grand slam at the ${race.name}`, detail: `Pole, win, fastest lap and every lap led: grand slam number ${after.career.grandSlams}.`, value: after.career.grandSlams, importance: 3 });
  if (d('lightsToFlag') > 0) push('RACE_FEAT', 'lightsToFlag', { title: `Lights-to-flag win at the ${race.name}`, detail: `Led every lap: lights-to-flag win number ${after.career.lightsToFlag}.`, value: after.career.lightsToFlag, importance: 2 });
  const comeback = after.winsBreakdown.comebackWins.find((c) => c.race.season === race.season && c.race.round === race.round);
  if (comeback) push('RACE_FEAT', 'comebackWin', { title: `Comeback win at the ${race.name}`, detail: `Won from P${comeback.grid} on the grid.`, value: comeback.grid, importance: 2 });

  return [...events.values()];
}
