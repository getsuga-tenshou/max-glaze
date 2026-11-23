import type { RankedStat, RecordHeld, SeasonSummary, Snapshot } from '../../src/lib/types';

type Parts = Pick<Snapshot, 'career' | 'rankings' | 'streaks' | 'seasons' | 'seasonRecords' | 'youngest' | 'vsConstructors' | 'winsBreakdown' | 'circuits'> & {
  recordsHeld: RecordHeld[];
};

const ord = (n: number): string => `P${n}`;
const join = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Strictly data-derived glaze lines; every sentence is backed by a field in the snapshot. */
export function buildHeadlines(s: Parts): string[] {
  const out: string[] = [];
  const rk = (key: string): RankedStat | undefined => s.rankings.find((r) => r.key === key);
  const c = s.career;

  // Max alone vs constructors' tables (best seasons first)
  const alone = [...s.seasons].filter((x) => x.aloneConstructorsPosition <= 3 && x.constructorsCount >= 4)
    .sort((a, b) => a.aloneConstructorsPosition - b.aloneConstructorsPosition || b.season - a.season);
  for (const x of alone.slice(0, 3)) {
    out.push(`Max alone would have finished ${ord(x.aloneConstructorsPosition)} in the ${x.season} Constructors' Championship.`);
  }
  const mostOutscored: SeasonSummary | undefined = [...s.seasons].sort((a, b) => b.teamsOutscored - a.teamsOutscored || b.season - a.season)[0];
  if (mostOutscored && mostOutscored.teamsOutscored >= 3) {
    out.push(`In ${mostOutscored.season}, Max on his own outscored ${mostOutscored.teamsOutscored} of the ${mostOutscored.constructorsCount - 1} other constructors.`);
  }
  const dom = [...s.vsConstructors.seasons].filter((v) => v.maxWins > v.otherWinsCombined).sort((a, b) => b.maxWins - a.maxWins)[0];
  if (dom) out.push(`In ${dom.season}, Max won ${dom.maxWins} races; every other constructor combined won ${dom.otherWinsCombined}.`);

  const at = s.vsConstructors.allTime;
  if (at.constructorsTotal > 0 && at.constructorsWithFewerWins > 0) {
    out.push(`${c.wins} career wins: more than ${at.constructorsWithFewerWins} of the ${at.constructorsTotal} constructors in F1 history.`);
  }
  if (at.notableBeaten.length >= 3) {
    out.push(`Max has more wins than ${join(at.notableBeaten.slice(0, 5).map((b) => b.name))}, each as a whole team.`);
  }

  const wins = rk('wins');
  if (wins && wins.max.rank > 0 && c.wins > 0) {
    out.push(wins.max.rank === 1
      ? `${c.wins} wins: the most in Formula 1 history${wins.max.tied ? ' (shared)' : ''}.`
      : `${c.wins} career wins: ${ord(wins.max.rank)} on the all-time list.`);
  }
  if (c.titles && c.titles > 0) out.push(`${c.titles} World Drivers' title${c.titles === 1 ? '' : 's'}.`);
  const poles = rk('poles');
  if (poles && poles.max.rank > 0 && c.poles > 0) out.push(`${c.poles} pole positions: ${ord(poles.max.rank)} all time.`);
  const podiums = rk('podiums');
  if (podiums && podiums.max.rank > 0 && c.podiums > 0) out.push(`${c.podiums} podiums from ${c.starts} starts (${c.podiumPct}%).`);
  if (c.winPct && c.winPct > 0 && rk('winPct')?.max.rank) out.push(`Wins ${c.winPct}% of the races he starts: ${ord(rk('winPct')!.max.rank)} all time (min. 50 starts).`);

  const best = s.seasonRecords.find((r) => r.key === 'seasonWins');
  if (best && best.maxBest.value > 0) {
    out.push(best.maxRank === 1
      ? `${best.maxBest.value} wins in ${best.maxBest.season}: the most any driver has ever won in a season.`
      : `${best.maxBest.value} wins in ${best.maxBest.season}, his best season haul.`);
  }
  const sp = s.seasonRecords.find((r) => r.key === 'seasonWinPct');
  if (sp && sp.maxRank === 1 && sp.maxBest.value > 0) out.push(`${sp.maxBest.display} of races won in ${sp.maxBest.season}: the best win rate of any season.`);
  const cw = s.streaks.find((x) => x.key === 'consecutiveWins');
  if (cw && cw.value > 1) out.push(`${cw.value} consecutive wins at best${cw.rank === 1 ? ': the longest streak ever' : ''}.`);
  const clinch = s.seasons.filter((x) => x.champion && x.clinchedWithRacesLeft !== null).sort((a, b) => (b.clinchedWithRacesLeft ?? 0) - (a.clinchedWithRacesLeft ?? 0))[0];
  if (clinch && (clinch.clinchedWithRacesLeft ?? 0) > 0) {
    out.push(`Clinched the ${clinch.season} title with ${clinch.clinchedWithRacesLeft} race${clinch.clinchedWithRacesLeft === 1 ? '' : 's'} to spare.`);
  }
  for (const y of s.youngest) {
    if (y.max && y.rank === 1) out.push(`${y.label} ever: ${y.max.display} (${y.max.race.name} ${y.max.race.season}).`);
  }
  const low = s.winsBreakdown.lowestGridWin;
  if (low && low.grid >= 6) out.push(`Won the ${low.race.name} ${low.race.season} from P${low.grid} on the grid.`);
  if (s.winsBreakdown.comebackWins.length >= 2) out.push(`${s.winsBreakdown.comebackWins.length} wins from P6 or lower on the grid.`);
  if (s.winsBreakdown.grandSlams > 0) out.push(`${s.winsBreakdown.grandSlams} grand slam${s.winsBreakdown.grandSlams === 1 ? '' : 's'}: pole, win, fastest lap and every lap led.`);
  else if (s.winsBreakdown.lightsToFlag > 0) out.push(`${s.winsBreakdown.lightsToFlag} lights-to-flag win${s.winsBreakdown.lightsToFlag === 1 ? '' : 's'}.`);
  const winCircuits = s.circuits.filter((x) => x.wins > 0).length;
  if (winCircuits >= 2) out.push(`Has won at ${winCircuits} different circuits.`);
  const held = s.recordsHeld.length;
  if (held > 0) out.push(`Holds ${held} all-time record${held === 1 ? '' : 's'} in the data.`);
  if (c.points && c.points > 0) out.push(`${c.points} career points from ${c.starts} starts.`);

  // dedupe, cap at 20
  return [...new Set(out)].slice(0, 20);
}
