import { chaosLabel, chaosRules } from '../../shared/chaos';
import {
  DAILY_LABEL,
  dailyObjective,
  startScore,
  survivalProgression,
} from '../../shared/dailyMode';
import { formatClock } from '../../shared/matchConfig';
import { POST_TYPE_LABEL, type PostType } from '../../shared/postType';
import { DIFFICULTY_LABEL, type MatchConfig } from '../../shared/types';
import { playerName } from '../playerName';
import { JERSEY_SWATCH, css } from './palette';

export function buildMatchDetails(config: MatchConfig, type: PostType) {
  const page = document.createElement('section');
  page.className = 'brief-details';
  page.innerHTML = `<h1>Match details</h1><p class="brief-mode"></p>
    <div class="brief-scoreboard"></div><dl class="brief-facts"></dl>
    <div class="brief-objective"></div>`;
  const mode = config.dailyMode;
  const target = mode === 'target';
  const casual = config.mode === 'casual';
  page.querySelector('p')!.textContent = [
    casual
      ? mode
        ? `Custom ${DAILY_LABEL[mode]}`
        : 'Custom'
      : mode
        ? DAILY_LABEL[mode]
        : POST_TYPE_LABEL[type],
    casual ? 'Unranked' : 'Ranked match',
  ].join(' · ');
  const board = page.querySelector('.brief-scoreboard')!;
  const score = startScore(config);
  for (const side of ['home', 'away'] as const) {
    const team = config[side];
    const block = document.createElement('div');
    block.innerHTML = '<small></small><h2><i></i><span></span></h2><p></p>';
    const home = side === 'home';
    block.querySelector('small')!.textContent = target
      ? home
        ? 'Player'
        : 'Target'
      : home
        ? 'Your team'
        : 'Opponent';
    block.querySelector('span')!.textContent = target
      ? home
        ? playerName()
        : 'The wall'
      : team.name;
    const shirt = block.querySelector('i')!;
    shirt.style.backgroundColor = css(JERSEY_SWATCH[team.jersey]);
    shirt.hidden = target && !home;
    shirt.title = team.jersey + ' kit';
    block.querySelector('p')!.textContent = target
      ? home
        ? 'Solo'
        : 'Against the clock'
      : team.formation;
    board.append(block);
    if (home) {
      const center = document.createElement('div');
      center.innerHTML = '<strong></strong><small></small>';
      center.querySelector('strong')!.textContent = target
        ? '0'
        : `${score.home} – ${score.away}`;
      center.querySelector('small')!.textContent = target
        ? 'Starting hits'
        : 'Starting score';
      board.append(center);
    }
  }
  const facts = page.querySelector('dl')!;
  for (const [name, value] of [
    ['Time limit', formatClock(config.durationSec)],
    [
      target ? 'Targets' : 'Opponent AI',
      target
        ? 'Shrinking'
        : mode === 'survival'
          ? 'Rampage'
          : DIFFICULTY_LABEL[config.difficulty],
    ],
    [
      mode === 'chaos' ? 'Chaos effect' : 'Match rule',
      mode === 'chaos'
        ? chaosLabel(config) || 'Standard'
        : target
          ? 'Most hits'
          : mode === 'survival'
            ? 'Goals and lives'
            : mode === 'turndown'
              ? 'Last keeper loses'
              : mode
                ? 'Finish ahead'
                : 'Golden goal if level',
    ],
  ] as const) {
    const group = document.createElement('div');
    group.innerHTML = '<dt></dt><dd></dd>';
    group.firstElementChild!.textContent = name;
    group.lastElementChild!.textContent = value;
    facts.append(group);
  }
  let objective =
    dailyObjective(config) ||
    'Win the match. Golden goal if level at full time.';
  if (mode === 'chaos') {
    const { effect, strength } = chaosRules(config);
    const setting =
      effect === 'goals'
        ? 'Goal width, goal height and end-wall height'
        : effect === 'slippery'
          ? 'Movement speed and tackle reach'
          : 'Shot power';
    objective =
      'Finish ahead at full time. A draw ends the run.' +
      (effect ? `\n${setting}: ${strength}% of normal for both teams.` : '');
  } else if (mode === 'survival')
    objective += `\nEach goal raises the AI and keeper level: ${survivalProgression(config)}. Beat the clock to rank.`;
  page.querySelector('.brief-objective')!.textContent = objective;
  return page;
}
