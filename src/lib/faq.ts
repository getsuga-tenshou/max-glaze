import { snapshot, s, c, nf, ordinal, dateFmt } from './data';

export interface Faq { q: string; a: string; tags: string[] }

/** Builds the client-side Q&A knowledge base from snapshot fields only (never invented facts). */
export function buildFaq(): Faq[] {
  const out: Faq[] = [];
  const add = (q: string, a: string, tags: string[]) => { if (a) out.push({ q, a, tags }); };
  if (!snapshot) return out;
  const asOf = snapshot.asOf ? `${snapshot.asOf.name} ${snapshot.asOf.season}` : 'the latest race';
  add('How many wins does Max have?', `${nf(c('wins'))} Grand Prix wins from ${nf(c('starts'))} starts (${nf(c('winPct'), 1)}%), as of the ${asOf}.`, ['wins', 'career']);
  add('How many poles?', `${nf(c('poles'))} pole positions, a ${nf(c('polePct'), 1)}% conversion of starts.`, ['poles', 'career']);
  add('How many podiums?', `${nf(c('podiums'))} podiums (${nf(c('podiumPct'), 1)}% of starts).`, ['podiums', 'career']);
  add('How many world titles?', `${nf(c('titles'))} drivers' championships.`, ['titles', 'career']);
  add('How many points has he scored?', `${nf(c('points'), 1)} career points, ${nf(c('pointsPerStart'), 2)} per start.`, ['points', 'career']);
  add('How many fastest laps?', `${nf(c('fastestLaps'))} fastest laps.`, ['fastest laps', 'career']);
  add('How many laps has he led?', `${nf(c('lapsLed'))} laps led across ${nf(c('racesLed'))} races.`, ['laps led', 'career']);
  add('How many grand slams and hat-tricks?', `${nf(c('grandSlams'))} grand slams and ${nf(c('hatTricks'))} hat-tricks.`, ['grand slam', 'hat-trick', 'career']);
  add('How many lights-to-flag wins?', `${nf(s.wb.lightsToFlag)} wins leading every lap.`, ['lights-to-flag', 'wins']);
  for (const r of s.rankings) {
    let a = `${r.max.display} puts Max ${r.max.tied ? 'joint ' : ''}${ordinal(r.max.rank)} all time in ${r.label.toLowerCase()}.`;
    if (r.ahead) a += ` Next ahead: ${r.ahead.name} (${nf(r.ahead.value, 1)}).`;
    if (r.behind) a += ` Right behind: ${r.behind.name} (${nf(r.behind.value, 1)}).`;
    add(`Where does Max rank in ${r.label.toLowerCase()}?`, a, [r.label.toLowerCase(), 'rank']);
  }
  const best = [...s.seasons].sort((a, b) => b.wins - a.wins)[0];
  if (best) add('What was his best season?', `${best.season}: ${best.wins} wins from ${best.starts} starts, ${best.podiums} podiums and ${nf(best.points, 1)} points${best.titleMargin > 0 ? `, winning the title by ${best.titleMargin}` : ''}.`, ['season', 'best']);
  for (const st of s.streaks) add(`What is his ${st.label.toLowerCase()} record?`, `A best run of ${st.value} (${st.from.name} ${st.from.season} to ${st.to.name} ${st.to.season}). Current run: ${st.current}.`, ['streak', st.label.toLowerCase()]);
  const yw = s.youngest.find((y) => y.key === 'firstWin');
  if (yw?.max) add('How young was he when he won?', `${yw.max.display}, at the ${yw.max.race.name} ${yw.max.race.season}. Rank ${yw.rank} youngest ever.`, ['youngest', 'first win']);
  const ys = s.youngest.find((y) => y.key === 'firstStart');
  if (ys?.max) add('How young was he on debut?', `${ys.max.display} at the ${ys.max.race.name} ${ys.max.race.season}.`, ['youngest', 'debut']);
  add('How many circuits has he won at?', `${s.circuits.filter((x) => x.wins > 0).length} different circuits.`, ['circuits']);
  const top = [...s.circuits].sort((a, b) => b.wins - a.wins)[0];
  if (top) add('Where has he won the most?', `${top.name}: ${top.wins} wins from ${top.starts} starts.`, ['circuits', 'best']);
  const v = s.vs.allTime;
  if (v.constructorsTotal) add('How does he compare with whole teams?', `Max alone has more wins than ${v.constructorsWithFewerWins} of ${v.constructorsTotal} constructors in history${v.notableBeaten.length ? `, including ${v.notableBeaten.slice(0, 4).map((x) => x.name).join(', ')}` : ''}.`, ['teams', 'constructors']);
  const s23 = s.vs.seasons.find((x) => x.season === 2023);
  if (s23) add('How would Max alone have done in 2023?', `His ${nf(s23.maxPoints, 1)} points alone would have been P${s23.aloneConstructorsPosition} in the constructors' standings, ahead of ${s23.teamsOutscored} teams.`, ['2023', 'constructors', 'teams']);
  for (const t of s.teammates.slice(-8)) add(`How does he compare with ${t.teammate.name}?`, `Over ${t.races} shared races (${t.seasons.join(', ')}): race ${t.raceAhead.max}-${t.raceAhead.mate}, qualifying ${t.qualiAhead.max}-${t.qualiAhead.mate}, points ${nf(t.points.max, 1)}-${nf(t.points.mate, 1)}.`, ['teammates', t.teammate.name.split(' ').pop()!.toLowerCase()]);
  if (s.wb.lowestGridWin) add('What is his best comeback win?', `Won from P${s.wb.lowestGridWin.grid} at the ${s.wb.lowestGridWin.race.name} ${s.wb.lowestGridWin.race.season}.`, ['comeback', 'wins']);
  if (snapshot.nextRace) add('When is the next race?', `${snapshot.nextRace.name} on ${dateFmt(snapshot.nextRace.date)} at ${snapshot.nextRace.circuitName}.`, ['next race']);
  if (snapshot.currentSeason) add('How is this season going?', `${snapshot.currentSeason.season}: ${snapshot.currentSeason.points} points after ${snapshot.currentSeason.roundsCompleted} of ${snapshot.currentSeason.roundsTotal} rounds${snapshot.currentSeason.position ? `, currently P${snapshot.currentSeason.position}` : ''}.`, ['season', 'current']);
  for (const h of s.held.slice(0, 12)) add(`Does he hold the record for "${h.label.toLowerCase()}"?`, `Yes: ${h.display}${h.tied ? ' (shared)' : ''}.`, ['records']);
  s.headlines.slice(0, 5).forEach((h, i) => add(i === 0 ? 'Give me a headline' : `Another headline (${i + 1})`, h, ['headline']));
  return out;
}
