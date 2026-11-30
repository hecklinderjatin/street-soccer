import { context } from '@devvit/web/client';
import { FREE_KICK as FK, TOURNAMENT as T } from '../../shared/tuning';
import { type FreeKickChallengeConfig } from '../../shared/freeKickChallenge';
import { modsLabel } from '../../shared/freeKickCustom';
import { DIFFICULTY_LABEL } from '../../shared/types';
import { createMatchDialog } from '../ui/desktopMatchMenu';

export type FreeKickOverlay = 'pause' | 'details' | 'help' | null;
type InfoPage = 'details' | 'help';
type InfoState = {
  level: number;
  metres: number;
  lives: number;
  practice: boolean;
  custom: boolean; // a Custom game run: full rules, never ranked
  saving: boolean;
  intro: boolean;
  challenge: FreeKickChallengeConfig;
  target: boolean;
  penalty: boolean;
  hasWall: boolean;
  tournament?: 'ranked' | 'friendly' | 'bot' | undefined;
};
type Fact = [label: string, value: string, unit?: string];

const MODE_NAME = {
  challenge: 'Challenge',
  custom: 'Playground',
  infinity: 'Infinity',
  penalty: 'Penalty',
  shrink: 'Shrink',
  target: 'Bullseye',
} as const;

function details(state: InfoState) {
  const {
    challenge,
    level,
    metres,
    lives,
    practice,
    target,
    penalty,
    tournament,
  } = state;
  const distance: Fact = ['Distance', String(metres), 'm'];
  const levelFact: Fact = ['Level', String(level), `/ ${FK.maxLevel}`];
  const facts: Fact[] = [['Lives', String(lives)], levelFact, distance];
  if (tournament === 'ranked' || tournament === 'friendly') {
    return {
      facts: [
        ['Kicks each', String(T.kicksEach)],
        ['Turn limit', String(T.turnSec), 's'],
        distance,
      ] satisfies Fact[],
      objective: 'Win the penalty shootout.',
      rules: [
        'Take turns shooting and saving. A tie goes to sudden death.',
        'The turn timer keeps running while this guide is open.',
        ...(tournament === 'ranked'
          ? [
              `A win earns ${T.winPoints} points. A finished loss earns ${T.lossPoints}. Your first ${T.matchesPerOpponent} matches against each opponent count each day.`,
            ]
          : []),
      ],
      ranking: tournament === 'ranked' ? 'Ranked' : 'Unranked',
    };
  }
  if (practice) {
    return {
      facts: penalty
        ? ([
            ['Attempts', 'Unlimited'],
            ['Difficulty', DIFFICULTY_LABEL[challenge.difficulty]],
            distance,
          ] satisfies Fact[])
        : ([['Attempts', 'Unlimited'], levelFact, distance] satisfies Fact[]),
      objective: target
        ? 'Practise hitting the ring.'
        : penalty
          ? 'Practise taking or saving penalties.'
          : 'Train at your chosen fixed level.',
      rules: [
        'Use New spot to move on or Setup to change the level or kick.',
        ...(target ? ['Only shots through the ring count.'] : []),
      ],
      ranking: '',
    };
  }
  switch (challenge.mode) {
    case 'target':
      return {
        facts,
        objective: 'Hit as many targets as you can.',
        rules: [
          'Only shots through the ring count. A miss costs a life and retries the same target.',
          'There’s no keeper or wall. Rings get smaller and obstacles appear as you score.',
        ],
        ranking: 'Most goals',
      };
    case 'shrink':
      return {
        facts,
        objective: 'Score as many goals as you can.',
        rules: [
          'The goal shrinks after each score until it reaches its minimum size.',
          'A miss costs a life and retries the same kick.',
        ],
        ranking: 'Most goals',
      };
    case 'infinity':
      return {
        facts,
        objective: 'Keep scoring until your lives run out.',
        rules: [
          'Start at Easy. Two goals raise your level, up to Pro.',
          'Every miss costs a life and retries the current spot.',
        ],
        ranking: 'Highest score',
      };
    case 'penalty':
      return {
        facts: [
          ['Kicks each', String(challenge.goals)],
          ['Difficulty', DIFFICULTY_LABEL[challenge.difficulty]],
          distance,
        ] satisfies Fact[],
        objective: 'Win the shootout.',
        rules: [
          `You shoot first, then take turns. Each side gets ${challenge.goals} ${challenge.goals === 1 ? 'kick' : 'kicks'}.`,
          'A tie goes to sudden death. The shootout ends early if one side can’t catch up.',
          ...(state.custom
            ? []
            : ['Wins rank by goal difference, then saves.']),
        ],
        ranking: 'Best wins',
      };
    case 'custom': {
      const mods = challenge.custom ? modsLabel(challenge.custom) : '';
      return {
        facts: [
          ['Attempts', 'Unlimited'],
          levelFact,
          distance,
        ] satisfies Fact[],
        objective: 'Score as quickly as you can.',
        rules: [
          'Everyone plays the same kick. Retry until you score.',
          'Aiming, misses and pauses count toward your time. Restart starts a fresh timer.',
          ...(mods ? [`Mods — ${mods}. Time your shot.`] : []),
        ],
        ranking: 'Fastest finish',
      };
    }
    default:
      return {
        facts,
        objective: `Score ${challenge.goals} ${challenge.goals === 1 ? 'goal' : 'goals'} before you run out of lives.`,
        rules: [
          `The spots start around ${challenge.distanceM} m. The wall is ${challenge.wallGapM} m from the ball.`,
          'The wall and keeper stay the same. Each goal moves the spot further and wider.',
          'Only completed challenges rank.',
        ],
        ranking: 'Highest score',
      };
  }
}

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  value: string
) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

export function createFreeKickInfo(
  host: HTMLElement,
  actions: {
    start: () => void;
    guide: () => void;
    back: () => void;
    play: () => void;
  }
) {
  const root = createMatchDialog('Match details', 'fk-info-overlay');
  root.innerHTML = `
    <div class="fk-info-panel">
      <header class="fk-info-header">
        <p data-mode></p>
        <p data-progress></p>
      </header>
      <section data-details>
        <div class="fk-info-hero">
          <img alt="" data-court hidden>
          <h1>Match details</h1>
        </div>
        <div class="fk-info-body">
          <p class="fk-info-objective"></p>
          <dl class="fk-info-facts"></dl>
          <div class="fk-info-rules"></div>
          <p class="fk-info-ranking"><span data-ranking-period></span><strong data-ranking-kind></strong></p>
        </div>
        <footer class="fk-info-actions">
          <button type="button" class="primary" data-action="start"></button>
          <button type="button" data-action="guide">How to play <span aria-hidden="true">→</span></button>
        </footer>
      </section>
      <section data-help hidden>
        <h1 class="fk-info-guide-title">How to play</h1>
        <div class="fk-info-body fk-info-guide">
          <section class="fk-info-step" data-shoot>
            <span class="fk-info-mark fk-info-power" aria-hidden="true"></span>
            <div><h2>Set power</h2><p data-power></p></div>
          </section>
          <section class="fk-info-step" data-shoot>
            <span class="fk-info-mark fk-info-contact" aria-hidden="true"></span>
            <div>
              <h2>Choose shot type</h2>
              <p>Drag the dot on the ball to choose where you strike it.</p>
              <dl class="fk-info-contact-points">
                <div><dt>Centre</dt><dd>Power</dd></div>
                <div><dt>Sides</dt><dd>Curl</dd></div>
                <div><dt>Bottom</dt><dd>Chip</dd></div>
                <div><dt>Top</dt><dd>Low drive</dd></div>
              </dl>
            </div>
          </section>
          <section class="fk-info-step" data-shoot>
            <span class="fk-info-mark fk-info-swipe" aria-hidden="true"></span>
            <div><h2>Swipe to shoot</h2><p data-aim></p></div>
          </section>
          <div data-extra-steps></div>
          <details class="fk-info-support">
            <summary>Data and support</summary>
            <p>To delete saved scores, open the subreddit menu and choose Delete my Street Soccer data.</p>
            <p data-support></p>
          </details>
        </div>
        <footer class="fk-info-actions fk-info-guide-actions">
          <button type="button" data-action="back"><span aria-hidden="true">←</span> Back</button>
          <button type="button" class="primary" data-action="play"></button>
        </footer>
      </section>
    </div>`;
  const find = <T extends HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  const artwork = find<HTMLImageElement>('[data-court]');
  const detailsPage = find('[data-details]');
  const helpPage = find('[data-help]');
  const panel = find('.fk-info-panel');
  const start = find<HTMLButtonElement>('[data-action="start"]');
  const back = find<HTMLButtonElement>('[data-action="back"]');
  const play = find<HTMLButtonElement>('[data-action="play"]');
  start.onclick = actions.start;
  back.onclick = actions.back;
  play.onclick = actions.play;
  find<HTMLButtonElement>('[data-action="guide"]').onclick = actions.guide;
  find('[data-support]').textContent = context?.subredditName
    ? `To report a problem, message the mods of r/${context.subredditName}.`
    : 'To report a problem, message the mods of this subreddit.';
  host.append(root);
  const fit = () => {
    if (root.hidden) return;
    const height = panel.offsetHeight;
    if (!height) return;
    const { paddingTop, paddingBottom } = getComputedStyle(root);
    const available = Math.max(
      0,
      root.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
    );
    panel.style.setProperty(
      '--fk-info-scale',
      String(Math.min(1, available / height))
    );
  };
  const resize = new ResizeObserver(fit);
  resize.observe(root);
  resize.observe(panel);

  function updateGuide(state: InfoState) {
    const {
      target,
      penalty,
      practice,
      saving,
      hasWall,
      challenge,
      tournament,
    } = state;
    const live = tournament === 'ranked' || tournament === 'friendly';
    find('[data-power]').textContent = target
      ? 'Drag the side slider to adjust the shot for the ring’s distance and height.'
      : hasWall
        ? 'Drag the side slider. Green marks power that clears the wall. Orange marks your last missed shot.'
        : 'Drag the side slider to adjust the shot power. Orange marks your last missed shot.';
    find('[data-aim]').textContent = live
      ? 'On your turn, tap Ready, then swipe toward the goal and release. Tap Shoot to watch the resolved kick.'
      : `Swipe toward the ${target ? 'ring' : 'goal'} and release. The arrow shows your aim. Curve your swipe to add curl.`;
    for (const step of root.querySelectorAll<HTMLElement>('[data-shoot]'))
      step.hidden = practice && penalty && saving;

    const extras = find('[data-extra-steps]');
    extras.replaceChildren();
    const add = (title: string, description: string, mark: string) => {
      const step = document.createElement('section');
      step.className = 'fk-info-step';
      const icon = textElement('span', mark);
      icon.className = 'fk-info-mark';
      icon.setAttribute('aria-hidden', 'true');
      const body = document.createElement('div');
      body.append(textElement('h2', title), textElement('p', description));
      step.append(icon, body);
      extras.append(step);
    };
    if (penalty && (!practice || saving)) {
      add(
        'Save a penalty',
        'Swipe as they kick. A longer swipe dives further. Angle it slightly up for a high dive into the top corners, or swipe straight up to jump.',
        '↑'
      );
      if (!live)
        add(
          'Read the taker',
          'Their eyes hint where they’re aiming. Dive too early and they can shoot the other way.',
          '↔'
        );
    } else if (!target && !penalty) {
      if (hasWall)
        add(
          'Read the defence',
          'The wall can jump or stay down. A lying defender blocks low shots. Watch where the keeper stands.',
          '▮▮'
        );
      else
        add(
          'Read the keeper',
          'Watch where the keeper stands before you swipe.',
          '↔'
        );
      if (!practice && challenge.mode === 'custom')
        add(
          'Fastest finish',
          'The timer starts after the briefing. Lowest time wins. Equal times share a rank.',
          '⏱'
        );
      else
        add(
          'Read the score',
          practice
            ? 'xG shows how difficult the spot is. xGOT shows how difficult your shot was to save.'
            : 'Harder spots (low xG) pay more. A stronger finish (high xGOT) can multiply the score by up to three.',
          'xG'
        );
    }
  }

  return {
    root,
    hide() {
      root.hidden = true;
    },
    destroy() {
      resize.disconnect();
      root.remove();
    },
    setArtwork(source: string) {
      artwork.hidden = !source;
      if (source) artwork.src = source;
      else artwork.removeAttribute('src');
    },
    show(page: InfoPage, state: InfoState) {
      const first = page === 'details';
      const mode = MODE_NAME[state.challenge.mode ?? 'challenge'];
      const tournament = state.tournament;
      find('[data-mode]').textContent = tournament
        ? tournament === 'bot'
          ? 'Tournament / Practice Bot'
          : 'Penalty tournament'
        : state.practice
          ? `Practice / ${mode}`
          : `Free Kick / ${mode}`;
      const progress = find('[data-progress]');
      progress.textContent = `${first ? 1 : 2} / 2`;
      progress.setAttribute(
        'aria-label',
        `Match info page ${first ? 1 : 2} of 2`
      );
      const content = details(state);
      find('.fk-info-objective').textContent = content.objective;
      find('.fk-info-facts').replaceChildren(
        ...content.facts.map(([label, value, unit]) => {
          const fact = document.createElement('div');
          const amount = textElement('dd', value);
          if (unit) amount.append(' ', textElement('small', unit));
          fact.append(textElement('dt', label), amount);
          return fact;
        })
      );
      find('.fk-info-rules').replaceChildren(
        ...content.rules.map((line) => textElement('p', line))
      );
      find('[data-ranking-period]').textContent = tournament
        ? tournament === 'bot'
          ? 'Practice Bot'
          : tournament === 'friendly'
            ? 'Friendly match'
            : 'Tournament leaderboard'
        : state.practice
          ? 'Unranked practice'
          : state.custom
            ? 'Custom game'
            : '7-day leaderboard';
      find('[data-ranking-kind]').textContent = state.custom
        ? 'Unranked'
        : content.ranking;
      if (!first) updateGuide(state);
      const close =
        tournament === 'ranked' || tournament === 'friendly'
          ? 'Back to match'
          : 'Resume';
      start.textContent = state.intro ? 'Start game' : close;
      play.textContent = state.intro ? 'Play' : close;
      root.setAttribute('aria-label', first ? 'Match details' : 'How to play');
      detailsPage.hidden = !first;
      helpPage.hidden = first;
      root.hidden = false;
      fit();
      (first ? start : back).focus({ preventScroll: true });
    },
  };
}
