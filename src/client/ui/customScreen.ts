import {
  cycleOption,
  CASUAL_OPTIONS,
  setCasualJersey,
} from '../../shared/casual';
import { CHAOS_LABEL } from '../../shared/chaos';
import {
  CHAOS_PICKS,
  CHAOS_STRENGTH_STEP,
  CUSTOM_FREE_KICK_CHOICES,
  FREE_KICK_PICKS,
  chaosHasStrength,
  chaosStrengthRange,
  clampStrength,
  type ChaosPick,
  type CustomFreeKick,
  type CustomState,
  type CustomTab,
  type FreeKickPick,
} from '../../shared/custom';
import { formatClock } from '../../shared/matchConfig';
import { DAILY } from '../../shared/tuning';
import { DIFFICULTY_LABEL, type JerseyColor } from '../../shared/types';
import { css, JERSEY_SWATCH } from './palette';

// The Custom game screen (shared/custom.ts): Match, Chaos and Free kick tabs
// in the post preview's look. Native buttons and a range input, re-rendered
// on every change; focus stays on the control that changed.

type Item<T> = { id: T; name: string; detail: string; icon: string };

const TAB_NAME: Record<CustomTab, string> = {
  match: 'Match',
  chaos: 'Chaos',
  freekick: 'Free kick',
};
const TAB_LINE: Record<CustomTab, string> = {
  match: 'A 5-a-side match, your rules.',
  chaos: 'A match with one wild twist.',
  freekick: 'Five ways to take a free kick.',
};

const px = (w: number, h: number, body: string) =>
  `<svg aria-hidden="true" width="${w * 4}" height="${h * 4}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`;
const ICON = {
  power: px(
    5,
    6,
    '<path fill="#f5b82e" d="M2 0h3v1H4v1H3v1h2v1H4v1H3v1H1V5h1V4H0V3h1V2h1z"/>'
  ),
  slippery: px(
    6,
    4,
    '<path fill="#9dcfff" d="M0 0h2v1H0zM2 1h2v1H2zM4 0h2v1H4zM0 2h2v1H0zM2 3h2v1H2zM4 2h2v1H4z"/>'
  ),
  goals: px(
    8,
    6,
    '<path fill="#f5f7ed" d="M0 0h8v1H0zM0 1h1v5H0zM7 1h1v5H7z"/>'
  ),
  turndown: px(
    6,
    6,
    '<path fill="#f5f7ed" d="M0 0h1v2H0zM2 0h1v2H2zM4 0h1v2H4zM0 4h1v2H0zM2 4h1v2H2z"/><path fill="#ff98a6" d="M4 4h2v1H4z"/>'
  ),
  target: px(
    7,
    7,
    '<path fill="#ff004d" d="M2 0h3v1H2zM1 1h1v1H1zM5 1h1v1H5zM0 2h1v3H0zM6 2h1v3H6zM1 5h1v1H1zM5 5h1v1H5zM2 6h3v1H2zM3 3h1v1H3z"/>'
  ),
  challenge: px(
    5,
    6,
    '<path fill="#f5b82e" d="M0 0h5v2H0zM1 2h3v1H1zM2 3h1v2H2zM1 5h3v1H1z"/>'
  ),
  infinity: px(
    8,
    4,
    '<path fill="#f5b82e" d="M1 0h2v1H1zM5 0h2v1H5zM0 1h1v2H0zM3 1h2v2H3zM7 1h1v2H7zM1 3h2v1H1zM5 3h2v1H5z"/>'
  ),
  shrink: px(
    8,
    6,
    '<path fill="#f5f7ed" d="M0 0h8v1H0zM0 1h1v5H0zM7 1h1v5H7z"/><path fill="#f5b82e" d="M2 2h4v1H2zM2 3h1v2H2zM5 3h1v2H5z"/>'
  ),
  penalty: px(
    6,
    6,
    '<path fill="#f5f7ed" d="M1 1h4v1H1zM0 2h1v2H0zM5 2h1v2H5zM1 4h4v1H1z"/><path fill="#f5b82e" d="M2 2h2v2H2z"/>'
  ),
};
const CHEVRON = {
  prev: px(
    3,
    5,
    '<path fill="currentColor" d="M2 0h1v1H2zM1 1h1v1H1zM0 2h1v1H0zM1 3h1v1H1zM2 4h1v1H2z"/>'
  ),
  next: px(
    3,
    5,
    '<path fill="currentColor" d="M0 0h1v1H0zM1 1h1v1H1zM2 2h1v1H2zM1 3h1v1H1zM0 4h1v1H0z"/>'
  ),
  play: px(
    4,
    7,
    '<path fill="currentColor" d="M0 0h1v7H0zM1 1h1v5H1zM2 2h1v3H2zM3 3h1v1H3z"/>'
  ),
};

const chaosItems = (): Item<ChaosPick>[] =>
  CHAOS_PICKS.map((id) => ({
    id,
    icon: ICON[id],
    ...(id === 'turndown'
      ? { name: 'Turndown', detail: 'Each goal removes a player' }
      : id === 'target'
        ? { name: 'Target', detail: 'Hit targets on the wall' }
        : {
            name: CHAOS_LABEL[id],
            detail:
              id === 'power'
                ? 'Harder kicks, both teams'
                : id === 'slippery'
                  ? 'Players slide on turns'
                  : 'Bigger or smaller goals',
          }),
  }));

const FREE_KICK_NAME: Record<FreeKickPick, string> = {
  challenge: 'Challenge',
  infinity: 'Infinity',
  shrink: 'Shrink',
  target: 'Bullseye',
  penalty: 'Penalty',
};
const freeKickItems = (fk: CustomFreeKick): Item<FreeKickPick>[] =>
  FREE_KICK_PICKS.map((id) => ({
    id,
    icon: ICON[id],
    name: FREE_KICK_NAME[id],
    detail:
      id === 'challenge'
        ? `Score ${fk.goals} before lives run out`
        : id === 'infinity'
          ? 'Score until lives run out'
          : id === 'shrink'
            ? 'The goal shrinks every score'
            : id === 'target'
              ? 'Shoot through the ring'
              : 'A shootout with the keeper',
  }));

export function customScreen(
  state: CustomState,
  handlers: {
    change: (state: CustomState) => void; // save it
    play: (state: CustomState, event: MouseEvent) => void;
    back: (event: MouseEvent) => void;
  }
) {
  let current = state;
  const element = document.createElement('section');
  element.className = 'custom-screen';
  element.setAttribute('aria-label', 'Custom game');
  element.innerHTML = `
    <div class="custom-panel">
      <header class="custom-top">
        <button type="button" class="custom-back">${CHEVRON.prev} Back</button>
        <span class="custom-brand">Street Soccer</span>
      </header>
      <div class="custom-head">
        <p class="custom-category">Custom game</p>
        <h1>Build your game</h1>
        <p class="custom-line"></p>
      </div>
      <div class="custom-tabs" role="tablist" aria-label="Game type"></div>
      <div class="custom-body" role="tabpanel"></div>
      <footer class="custom-foot">
        <p class="custom-note"></p>
        <button type="button" class="custom-play"></button>
      </footer>
    </div>`;
  const get = (selector: string) => {
    const node = element.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`Missing custom screen element ${selector}`);
    return node;
  };
  const tabs = get('.custom-tabs');
  const body = get('.custom-body');
  const line = get('.custom-line');
  const note = get('.custom-note');
  const play = get('.custom-play');
  get('.custom-back').addEventListener('click', (event) =>
    handlers.back(event)
  );
  play.addEventListener('click', (event) => handlers.play(current, event));

  const update = (next: CustomState) => {
    current = next;
    handlers.change(current);
    render();
  };

  const tabButtons = (['match', 'chaos', 'freekick'] as const).map((tab) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.dataset.tab = tab;
    button.textContent = TAB_NAME[tab];
    button.addEventListener('click', () => update({ ...current, tab }));
    tabs.append(button);
    return button;
  });
  tabs.addEventListener('keydown', (event) => {
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const order = ['match', 'chaos', 'freekick'] as const;
    const tab = cycleOption(order, current.tab, step);
    update({ ...current, tab });
    tabButtons.find((b) => b.dataset.tab === tab)?.focus();
  });

  function render() {
    const focusKey =
      document.activeElement instanceof HTMLElement &&
      body.contains(document.activeElement)
        ? document.activeElement.dataset.focus
        : undefined;
    for (const button of tabButtons) {
      const on = button.dataset.tab === current.tab;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
    }
    element.dataset.tab = current.tab;
    line.textContent = TAB_LINE[current.tab];
    body.replaceChildren(
      ...(current.tab === 'match'
        ? matchTab()
        : current.tab === 'chaos'
          ? chaosTab()
          : freeKickTab())
    );
    const pick = current.chaos.pick;
    play.innerHTML = `<span></span>${CHEVRON.play}`;
    play.firstElementChild!.textContent =
      current.tab === 'match'
        ? 'Play match'
        : current.tab === 'chaos'
          ? pick === 'turndown' || pick === 'target'
            ? `Play ${pick}`
            : 'Play chaos'
          : 'Play free kick';
    note.textContent =
      current.tab === 'freekick'
        ? `Unranked · kicker ${current.match.home.jersey}, wall ${current.match.away.jersey}`
        : 'Unranked · 0–0 kickoff';
    if (focusKey)
      body
        .querySelector<HTMLElement>(`[data-focus="${focusKey}"]`)
        ?.focus({ preventScroll: true });
  }

  function matchTab() {
    const m = current.match;
    const team = (side: 'home' | 'away') =>
      group(
        side === 'home' ? 'Your team' : 'Opponent',
        [
          tile(
            'Kit',
            stepper(
              side === 'home' ? 'Your kit' : 'Opponent kit',
              m[side].jersey,
              (by) =>
                update({
                  ...current,
                  match: setCasualJersey(
                    m,
                    side,
                    cycleOption(CASUAL_OPTIONS.jerseys, m[side].jersey, by)
                  ),
                }),
              m[side].jersey
            )
          ),
          tile(
            'Shape',
            stepper(
              side === 'home' ? 'Your shape' : 'Opponent shape',
              m[side].formation,
              (by) =>
                update({
                  ...current,
                  match: {
                    ...m,
                    [side]: {
                      ...m[side],
                      formation: cycleOption(
                        CASUAL_OPTIONS.formations,
                        m[side].formation,
                        by
                      ),
                    },
                  },
                })
            )
          ),
        ],
        true
      );
    return [
      team('home'),
      team('away'),
      group(
        'Match',
        [
          tile(
            'AI level',
            stepper('AI level', DIFFICULTY_LABEL[m.difficulty], (by) =>
              update({
                ...current,
                match: {
                  ...m,
                  difficulty: cycleOption(
                    CASUAL_OPTIONS.difficulties,
                    m.difficulty,
                    by
                  ),
                },
              })
            )
          ),
          tile(
            'Length',
            stepper('Match length', formatClock(m.durationSec), (by) =>
              update({
                ...current,
                match: {
                  ...m,
                  durationSec: cycleOption(
                    CASUAL_OPTIONS.durations,
                    m.durationSec,
                    by
                  ),
                },
              })
            )
          ),
        ],
        true
      ),
    ];
  }

  function chaosTab() {
    const { pick, strength } = current.chaos;
    const m = current.match;
    const parts = [
      group('Chaos mode', [
        pickGrid('Chaos mode', chaosItems(), pick, (id) =>
          update({
            ...current,
            chaos: { pick: id, strength: clampStrength(id, strength) },
          })
        ),
      ]),
    ];
    if (chaosHasStrength(pick)) {
      const { min, max } = chaosStrengthRange(pick);
      parts.push(
        group('Strength', [
          slider('Chaos strength', min, max, strength, (value) =>
            update({
              ...current,
              chaos: { pick, strength: clampStrength(pick, value) },
            })
          ),
        ])
      );
    }
    const length =
      pick === 'turndown'
        ? `${formatClock(DAILY.turndownCapSec)} cap`
        : formatClock(m.durationSec);
    parts.push(
      group('Teams and match', [
        row(
          `${m.home.jersey} vs ${m.away.jersey} · ${DIFFICULTY_LABEL[m.difficulty]} · ${length}`,
          editButton('Edit teams and match', () =>
            update({ ...current, tab: 'match' })
          ),
          'From the Match tab'
        ),
      ])
    );
    return parts;
  }

  function freeKickTab() {
    const fk = current.freeKick;
    const c = CUSTOM_FREE_KICK_CHOICES;
    const set = (patch: Partial<CustomFreeKick>) =>
      update({ ...current, freeKick: { ...fk, ...patch } });
    const step = <T>(
      label: string,
      choices: readonly T[],
      value: T,
      key: keyof CustomFreeKick,
      format: (v: T) => string
    ) =>
      tile(
        label,
        stepper(label, format(value), (by) =>
          set({ [key]: cycleOption(choices, value, by) })
        )
      );
    const lives = step('Lives', c.lives, fk.lives, 'lives', String);
    const level = step(
      'Level',
      c.difficulties,
      fk.difficulty,
      'difficulty',
      (d) => DIFFICULTY_LABEL[d]
    );
    const rows =
      fk.pick === 'challenge'
        ? [
            step('Goals to win', c.goals, fk.goals, 'goals', String),
            lives,
            step(
              'Distance',
              c.distances,
              fk.distanceM,
              'distanceM',
              (d) => `${d} m`
            ),
            step(
              'Wall gap',
              c.wallGaps,
              fk.wallGapM,
              'wallGapM',
              (d) => `${d} m`
            ),
            level,
          ]
        : fk.pick === 'penalty'
          ? [step('Kicks each', c.kicks, fk.kicks, 'kicks', String), level]
          : fk.pick === 'shrink'
            ? [lives, level]
            : [lives];
    return [
      group('Free kick mode', [
        pickGrid('Free kick mode', freeKickItems(fk), fk.pick, (id) =>
          set({ pick: id })
        ),
      ]),
      group(FREE_KICK_NAME[fk.pick], rows, true),
    ];
  }

  render();
  return {
    element,
    focus() {
      tabButtons
        .find((b) => b.dataset.tab === current.tab)
        ?.focus({
          preventScroll: true,
        });
    },
  };
}

// A titled block; `asTiles` lays its settings out as a grid of tiles, so
// every tab fits the screen without scrolling.
function group(title: string, children: HTMLElement[], asTiles = false) {
  const section = document.createElement('section');
  section.className = 'custom-group';
  const heading = document.createElement('h2');
  heading.textContent = title;
  if (asTiles) {
    const grid = document.createElement('div');
    grid.className = 'custom-tiles';
    grid.append(...children);
    section.append(heading, grid);
  } else section.append(heading, ...children);
  return section;
}

// One setting as a tile: its name above its control.
function tile(label: string, control: HTMLElement) {
  const item = document.createElement('div');
  item.className = 'custom-tile';
  const name = document.createElement('span');
  name.textContent = label;
  item.append(name, control);
  return item;
}

function row(label: string, control: HTMLElement, hint = '') {
  const item = document.createElement('div');
  item.className = 'custom-row';
  const text = document.createElement('div');
  text.className = 'custom-row-label';
  const name = document.createElement('span');
  name.textContent = label;
  text.append(name);
  if (hint) {
    const small = document.createElement('small');
    small.textContent = hint;
    text.append(small);
  }
  item.append(text, control);
  return item;
}

function stepper(
  label: string,
  value: string,
  change: (by: number) => void,
  swatch?: JerseyColor
) {
  const box = document.createElement('div');
  box.className = 'custom-stepper';
  const key = label.toLowerCase().replace(/\s+/g, '-');
  const arrow = (by: number) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = by < 0 ? CHEVRON.prev : CHEVRON.next;
    button.setAttribute(
      'aria-label',
      `${by < 0 ? 'Previous' : 'Next'} ${label.toLowerCase()}`
    );
    button.dataset.focus = `${key}:${by}`;
    button.addEventListener('click', () => change(by));
    return button;
  };
  const output = document.createElement('output');
  output.setAttribute('aria-label', label);
  output.setAttribute('aria-live', 'polite');
  if (swatch) {
    const chip = document.createElement('span');
    chip.className = 'custom-swatch';
    chip.style.backgroundColor = css(JERSEY_SWATCH[swatch]);
    output.append(chip);
  }
  output.append(value);
  box.append(arrow(-1), output, arrow(1));
  return box;
}

function pickGrid<T extends string>(
  label: string,
  items: Item<T>[],
  active: T,
  pick: (id: T) => void
) {
  const grid = document.createElement('div');
  grid.className = 'custom-picks';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', label);
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'custom-pick';
    button.dataset.focus = `pick:${item.id}`;
    button.setAttribute('aria-pressed', String(item.id === active));
    button.innerHTML = `${item.icon}<span><strong></strong><small></small></span>`;
    button.querySelector('strong')!.textContent = item.name;
    button.querySelector('small')!.textContent = item.detail;
    button.addEventListener('click', () => pick(item.id));
    grid.append(button);
  }
  return grid;
}

function slider(
  label: string,
  min: number,
  max: number,
  value: number,
  change: (value: number) => void
) {
  const box = document.createElement('div');
  box.className = 'custom-slider';
  box.innerHTML =
    '<span></span><output></output><span></span><input type="range">';
  const [low, out, high] = Array.from(box.querySelectorAll('span, output'));
  if (low) low.textContent = `${min}%`;
  if (high) high.textContent = `${max}%`;
  if (out) out.textContent = `${value}%`;
  const input = box.querySelector('input')!;
  input.min = String(min);
  input.max = String(max);
  input.step = String(CHAOS_STRENGTH_STEP);
  input.value = String(value);
  input.dataset.focus = 'slider';
  input.setAttribute('aria-label', label);
  input.setAttribute('aria-valuetext', `${value}%`);
  input.style.setProperty(
    '--fill',
    `${((value - min) / Math.max(1, max - min)) * 100}%`
  );
  input.addEventListener('input', () => change(Number(input.value)));
  return box;
}

function editButton(label: string, action: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'custom-edit';
  button.textContent = 'Edit';
  button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}
