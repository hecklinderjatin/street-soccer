import { formatClock } from '../../shared/matchConfig';
import { DAILY_LABEL, survivalLimits } from '../../shared/dailyMode';
import { chaosLabel } from '../../shared/chaos';
import { DAILY } from '../../shared/tuning';
import {
  DIFFICULTY_LABEL,
  type MatchConfig,
  type Team,
  type TeamSetup,
} from '../../shared/types';
import { hex } from '../art/paint';
import type { MatchHudState } from '../scenes/HudScene';
import type { MatchTactic } from '../systems/ai';
import { TOUCH_KICKOFF_HINT } from './ActionButtons';
import { createMatchDialog } from './desktopMatchMenu';
import { JERSEY_SWATCH } from './palette';
import { titleCase } from './postPreview';

// One cell of the progress row under the win condition. `meter` draws
// filled/empty pips; `gold` marks the number that matters most.
type BriefItem = {
  label: string;
  value: string;
  gold?: boolean;
  meter?: { size: number; filled: number; cream?: boolean };
};

// The live line under the brief: a short headline and a detail.
type BriefUpdate = { title: string; detail: string } | null;

// Banners the touch HUD shows elsewhere (the kickoff hint, the goal
// celebration), so they never repeat in the update line.
const OWN_BANNERS = new Set(['', 'PASS TO START', 'GOAL!']);
const BANNER_DETAIL: Record<string, string> = {
  'GOLDEN GOAL': 'Next goal wins',
};
const LEVEL_UP_SEC = 2.5; // how long the Rampage level-up update stays
const LATE_SEC = 30; // daily matches flag the last half minute
// The mode tab, win condition and progress show when the match starts,
// then fade (CSS) after this much unpaused, on-screen time. Live updates
// keep appearing in their place.
const BRIEF_SHOW_MS = 2000;
const FRAME_CAP_MS = 100; // a stalled frame counts no more than this

export function createTouchMatchHud(
  host: HTMLElement,
  teams: Record<Team, TeamSetup>,
  config: MatchConfig,
  username: string,
  actions: {
    pause: () => void;
    info: () => void;
    sound: () => void;
    tactic: (mode: MatchTactic) => void;
    closeInfo: () => void;
    details: () => void;
  }
) {
  const mode = config.dailyMode;
  const target = mode === 'target';
  const turndown = mode === 'turndown';
  const team = (side: Team) => `
    <div class="touch-team" data-team="${side}">
      <span class="touch-kit touch-kit-${side}" aria-hidden="true"></span>
      <span class="touch-team-text">
        <span class="touch-team-name"></span>
        <strong data-${side}></strong>
        ${turndown ? `<span class="touch-squad" data-squad="${side}" aria-hidden="true"></span>` : ''}
      </span>
    </div>`;
  const root = document.createElement('div');
  root.className = 'touch-match-hud';
  root.innerHTML = `
    <div class="touch-match-readout">
      <p class="touch-match-brand">Street Soccer</p>
      <div class="touch-match-scoreboard" role="group">
        <div class="touch-clock">
          <time aria-label="Time remaining"></time>
          <span class="touch-clock-note" hidden></span>
        </div>
        ${team('home')}
        ${target ? '' : team('away')}
      </div>
    </div>
    <section class="touch-match-brief" aria-label="Match goal">
      <p class="touch-brief-tag"></p>
      <div class="touch-brief-card">
        <p class="touch-brief-goal"><span class="touch-brief-label">To win</span> <span data-goal></span></p>
        <div class="touch-brief-progress" hidden></div>
      </div>
      <p class="touch-brief-update" role="status" aria-live="polite"><strong></strong><span></span></p>
    </section>
    <div class="touch-match-tools">
      <div class="touch-tactics" role="group" aria-label="Tactics" data-tactic="normal" ${target ? 'hidden' : ''}>
        <span class="touch-tactics-thumb" aria-hidden="true">Normal</span>
        <button type="button" data-tactic="defend" aria-label="Defend" aria-pressed="false"><span aria-hidden="true"></span></button>
        <button type="button" data-tactic="normal" aria-label="Normal" aria-pressed="true"><span aria-hidden="true"></span></button>
        <button type="button" data-tactic="attack" aria-label="Attack" aria-pressed="false"><span aria-hidden="true"></span></button>
      </div>
      <div class="touch-match-icons">
        <button type="button" data-action="sound" aria-label="Mute sound"><svg aria-hidden="true" width="28" height="24" viewBox="0 0 14 12" shape-rendering="crispEdges" fill="currentColor"><path d="M1 4h3l3-3h1v10H7L4 8H1z"/><path class="touch-sound-waves" d="M10 3h1v1h1v4h-1v1h-1V8h1V4h-1z"/></svg></button>
        <button type="button" data-action="info" aria-label="Touch controls" aria-haspopup="dialog" aria-expanded="false" aria-controls="touch-controls-guide">i</button>
        <button type="button" data-action="pause" aria-label="Pause match"><span class="touch-pause-icon" aria-hidden="true"></span></button>
      </div>
    </div>
    <p class="touch-kickoff-hint" hidden>Pass to start</p>`;
  const get = <T extends HTMLElement>(selector: string) => {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`Missing touch HUD element ${selector}`);
    return node;
  };

  for (const side of ['home', 'away'] as const) {
    const cell = root.querySelector<HTMLElement>(`[data-team="${side}"]`);
    if (!cell) continue;
    get(`.touch-kit-${side}`).style.backgroundColor = hex(
      JERSEY_SWATCH[teams[side].jersey]
    );
    const name = cell.querySelector<HTMLElement>('.touch-team-name');
    if (name)
      name.textContent = target ? `${username} · hits` : teams[side].name;
  }
  const home = get('[data-home]');
  const away = root.querySelector<HTMLElement>('[data-away]');
  const squads = {
    home: root.querySelector<HTMLElement>('[data-squad="home"]'),
    away: root.querySelector<HTMLElement>('[data-squad="away"]'),
  };
  const scoreboard = get('.touch-match-scoreboard');
  const clock = get('time');
  const clockNote = get('.touch-clock-note');
  const brief = get('.touch-match-brief');
  const goal = get('[data-goal]');
  const progress = get('.touch-brief-progress');
  const update = get('.touch-brief-update');
  const updateTitle = get('.touch-brief-update strong');
  const updateDetail = get('.touch-brief-update span');
  // Target Practice's targets are on the far wall at the top centre: its
  // brief joins the score at the left instead.
  if (target) {
    brief.classList.add('touch-match-brief-side');
    get('.touch-match-readout').append(brief);
  }
  get('.touch-brief-tag').textContent = briefTag(config);

  const kickoff = get('.touch-kickoff-hint');
  kickoff.style.left = `${TOUCH_KICKOFF_HINT.x}px`;
  kickoff.style.top = `${TOUCH_KICKOFF_HINT.y}px`;
  const sound = get<HTMLButtonElement>('[data-action="sound"]');
  const info = get<HTMLButtonElement>('[data-action="info"]');
  const pause = get<HTMLButtonElement>('[data-action="pause"]');
  onPress(sound, actions.sound);
  onPress(info, actions.info);
  onPress(pause, actions.pause);

  const slider = get('.touch-tactics');
  const thumb = get('.touch-tactics-thumb');
  const tactics = TACTIC_ORDER.map((tactic) => {
    const button = get<HTMLButtonElement>(`button[data-tactic="${tactic}"]`);
    return { mode: tactic, button };
  });
  slideBar(slider, tactics, actions.tactic);

  const guide = createMatchDialog('Touch controls', 'touch-controls-guide');
  guide.id = 'touch-controls-guide';
  guide.innerHTML = `
    <section class="touch-controls-panel">
      <header>
        <h1>Touch controls</h1>
        <button type="button" data-close>Close</button>
      </header>
      <dl>
        <div><dt>Move</dt><dd>Drag on the left. Push to the edge to sprint.</dd></div>
        ${target ? '' : '<div><dt>Pass</dt><dd>↑ Air · ↓ Ground · ← → Curl</dd></div>'}
        <div><dt>Shoot</dt><dd>↑ Chip · ↓ Power · ← → Curl</dd></div>
      </dl>
      <button type="button" data-details>Match details</button>
    </section>`;
  const close = guide.querySelector<HTMLButtonElement>('[data-close]')!;
  close.onclick = actions.closeInfo;
  guide.querySelector<HTMLButtonElement>('[data-details]')!.onclick =
    actions.details;
  host.append(root, guide);

  let obscured = false;
  let briefShownMs = 0;
  let lastFrame: number | null = null;
  let lastScore = '';
  let lastProgress = '';
  let lastUpdate = '';
  return {
    root,
    guide,
    showGuide(visible: boolean) {
      if (guide.hidden === !visible) return;
      guide.hidden = !visible;
      info.setAttribute('aria-expanded', String(visible));
      if (visible) close.focus({ preventScroll: true });
    },
    restoreFocus(action: 'info' | 'pause') {
      (action === 'info' ? info : pause).focus({ preventScroll: true });
    },
    setTactic(selected: MatchTactic) {
      for (const { button, mode: tactic } of tactics) {
        button.setAttribute('aria-pressed', String(tactic === selected));
      }
      slider.dataset.tactic = selected;
      thumb.textContent = TACTIC_NAME[selected];
    },
    setMuted(muted: boolean) {
      sound.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
      sound.toggleAttribute('data-muted', muted);
    },
    obscure(next: boolean) {
      root.classList.toggle('touch-match-obscured', next);
      obscured = next;
    },
    update(state: MatchHudState, showKickoff: boolean) {
      setText(home, String(state.home));
      if (away) setText(away, String(state.away));
      const label = target
        ? `${username}: ${state.home} hits`
        : `${teams.home.name} ${state.home} – ${state.away} ${teams.away.name}`;
      if (label !== lastScore) {
        scoreboard.setAttribute('aria-label', label);
        lastScore = label;
      }
      if (turndown) {
        const left = outfieldLeft(state);
        for (const side of ['home', 'away'] as const)
          if (squads[side])
            drawPips(squads[side], DAILY.turndownGoals, left[side]);
      }

      const seconds = Math.ceil(state.clock);
      setText(clock, formatClock(seconds));
      clock.toggleAttribute('data-urgent', seconds > 0 && seconds <= 10);
      const note = clockNoteFor(config, state);
      setText(clockNote, note);
      clockNote.hidden = !note;

      setText(goal, winCondition(config, state));
      const items = progressItems(config, state);
      const key = JSON.stringify(items);
      if (key !== lastProgress) {
        lastProgress = key;
        progress.replaceChildren(...items.map(briefCell));
        progress.hidden = !items.length;
      }

      const news = state.goalCelebration.active
        ? null
        : briefUpdate(config, state);
      const newsKey = news ? `${news.title}|${news.detail}` : '';
      if (newsKey !== lastUpdate) {
        lastUpdate = newsKey;
        updateTitle.textContent = news?.title ?? '';
        updateDetail.textContent = news?.detail ?? '';
        update.toggleAttribute('data-empty', !news);
      }
      kickoff.hidden = !showKickoff;

      const now = performance.now();
      const step =
        lastFrame === null ? 0 : Math.min(now - lastFrame, FRAME_CAP_MS);
      lastFrame = now;
      if (briefShownMs < BRIEF_SHOW_MS && !root.hidden && !obscured) {
        briefShownMs += step;
        if (briefShownMs >= BRIEF_SHOW_MS)
          brief.classList.add('touch-brief-done');
      }
    },
  };
}

// "Classic · Pro", "Daily · Comeback", "Custom match".
function briefTag(config: MatchConfig) {
  const mode = config.dailyMode;
  if (config.mode === 'casual')
    return mode ? `Custom · ${titleCase(DAILY_LABEL[mode])}` : 'Custom match';
  if (!mode)
    return `Classic · ${titleCase(DIFFICULTY_LABEL[config.difficulty])}`;
  return `Daily · ${titleCase(DAILY_LABEL[mode])}`;
}

const outfieldLeft = (state: MatchHudState) => ({
  home: Math.max(0, DAILY.turndownGoals - state.away),
  away: Math.max(0, DAILY.turndownGoals - state.home),
});

export function winCondition(config: MatchConfig, state: MatchHudState) {
  const mode = config.dailyMode;
  if (state.goldenGoal) return 'Next goal wins';
  if (mode === 'comeback') return `Win from 0–${config.startGoalsAgainst}`;
  if (mode === 'hold-lead')
    return `Protect a ${config.startGoalsFor ?? 0}–0 lead`;
  if (mode === 'survival') {
    const limits = survivalLimits(config);
    return `Score ${limits.goals} · concede ${limits.conceded} and it ends`;
  }
  if (mode === 'chaos') return `${chaosLabel(config)} · lead at full time`;
  if (mode === 'turndown') return 'Leave them only the keeper';
  if (mode === 'target') return 'Most hits before time';
  return 'Lead at full time';
}

function clockNoteFor(config: MatchConfig, state: MatchHudState) {
  const mode = config.dailyMode;
  if (state.goldenGoal) return 'Golden goal';
  if (mode === 'comeback' || mode === 'hold-lead' || mode === 'chaos')
    return 'No extra time';
  if (mode === 'turndown') return 'Then most players';
  return '';
}

// Goals still needed to go ahead (0 when already ahead).
const goalsToLead = (state: MatchHudState) =>
  Math.max(0, state.away - state.home + 1);

function leadItem(state: MatchHudState): BriefItem {
  const lead = state.home - state.away;
  if (lead > 0)
    return { label: 'Ahead', value: `+${lead} · hold on`, gold: true };
  return {
    label: lead === 0 ? 'Level' : 'Behind',
    value: `Score ${goalsToLead(state)} to lead`,
    gold: true,
  };
}

export function progressItems(
  config: MatchConfig,
  state: MatchHudState
): BriefItem[] {
  const mode = config.dailyMode;
  if (mode === 'comeback') {
    const from = config.startGoalsFor ?? 0;
    const size = Math.max(1, config.startGoalsAgainst - from + 1);
    const need = goalsToLead(state);
    return [
      {
        label: 'Progress',
        value: need ? `${need} more to win` : 'Ahead · hold on',
        gold: true,
        meter: { size, filled: Math.min(size, Math.max(0, state.home - from)) },
      },
    ];
  }
  if (mode === 'hold-lead' || mode === 'chaos') return [leadItem(state)];
  if (mode === 'survival') {
    const limits = survivalLimits(config);
    const lives = state.rampage?.lives ?? limits.conceded - state.away;
    const items: BriefItem[] = [
      {
        label: 'Goals',
        value: `${Math.min(limits.goals, state.home)}/${limits.goals}`,
        gold: true,
        meter: {
          size: limits.goals,
          filled: Math.min(limits.goals, state.home),
        },
      },
      {
        label: 'Lives',
        value: String(Math.max(0, lives)),
        meter: {
          size: limits.conceded,
          filled: Math.max(0, lives),
          cream: true,
        },
      },
    ];
    if (state.rampage)
      items.push({
        label: 'vs',
        value: titleCase(DIFFICULTY_LABEL[state.rampage.difficulty]),
      });
    return items;
  }
  if (mode === 'turndown') {
    const left = outfieldLeft(state);
    return [
      { label: 'Them', value: `${left.away} left`, gold: true },
      { label: 'You', value: `${left.home} left` },
    ];
  }
  if (mode === 'target') {
    const accuracy = state.shots
      ? `${Math.round((100 * state.home) / state.shots)}%`
      : '—';
    return [
      { label: 'Shots', value: String(state.shots) },
      { label: 'On target', value: accuracy, gold: true },
    ];
  }
  if (state.goldenGoal) return [];
  return [{ label: 'Draw', value: 'Golden goal' }];
}

export function briefUpdate(
  config: MatchConfig,
  state: MatchHudState
): BriefUpdate {
  const mode = config.dailyMode;
  const age = state.rampage?.upgradeAge;
  if (
    state.rampage &&
    age !== null &&
    age !== undefined &&
    age >= 0 &&
    age < LEVEL_UP_SEC
  )
    return {
      title: 'Level up',
      detail: `Opponents now ${titleCase(DIFFICULTY_LABEL[state.rampage.difficulty])}`,
    };
  if (!OWN_BANNERS.has(state.banner)) {
    const title = state.banner.toUpperCase();
    return { title, detail: BANNER_DETAIL[title] ?? '' };
  }
  const late =
    state.clock > 0 &&
    state.clock <= LATE_SEC &&
    (mode === 'comeback' || mode === 'hold-lead' || mode === 'chaos');
  if (late) {
    const need = goalsToLead(state);
    return {
      title: 'Final 30 seconds',
      detail: need ? `Score ${need} to win` : 'Hold on to win',
    };
  }
  return null;
}

function briefCell(item: BriefItem) {
  const cell = document.createElement('div');
  cell.className = 'touch-brief-item';
  const label = document.createElement('span');
  label.className = 'touch-brief-label';
  label.textContent = item.label;
  cell.append(label);
  if (item.meter) {
    const meter = document.createElement('span');
    meter.className = 'touch-meter';
    meter.toggleAttribute('data-cream', item.meter.cream === true);
    meter.setAttribute('aria-hidden', 'true');
    drawPips(meter, item.meter.size, item.meter.filled);
    cell.append(meter);
  }
  const value = document.createElement('strong');
  value.textContent = item.value;
  value.toggleAttribute('data-gold', item.gold === true);
  cell.append(value);
  return cell;
}

function drawPips(meter: HTMLElement, size: number, filled: number) {
  if (meter.dataset.state === `${size}:${filled}`) return;
  meter.dataset.state = `${size}:${filled}`;
  meter.replaceChildren(
    ...Array.from({ length: size }, (_, i) => {
      const pip = document.createElement('span');
      pip.toggleAttribute('data-on', i < filled);
      return pip;
    })
  );
}

// The tactics slide bar, left to right: the thumb shows the active name.
const TACTIC_ORDER = ['defend', 'normal', 'attack'] as const;
const TACTIC_NAME: Record<MatchTactic, string> = {
  defend: 'Defend',
  normal: 'Normal',
  attack: 'Attack',
};

// Tap a stop, or press anywhere on the bar and slide: the stop under the
// finger is chosen as it passes. Like onPress it acts on touch down and keeps
// the touch from the game, so it works with the joystick held. Keyboard
// activation of a stop (click with no pointer) still selects it.
function slideBar(
  bar: HTMLElement,
  stops: { mode: MatchTactic; button: HTMLButtonElement }[],
  choose: (mode: MatchTactic) => void
) {
  let dragging: number | null = null;
  // The stop under the finger, found by hit testing: the game box can be
  // rotated (portrait phones), so screen x is not the bar's x.
  const pick = (clientX: number, clientY: number) => {
    const under = document.elementFromPoint(clientX, clientY);
    const stop = stops.find(({ button }) => button.contains(under));
    if (stop) choose(stop.mode);
  };
  bar.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    dragging = event.pointerId;
    bar.setPointerCapture(event.pointerId);
    pick(event.clientX, event.clientY);
  });
  bar.addEventListener('pointermove', (event) => {
    if (event.pointerId === dragging) pick(event.clientX, event.clientY);
  });
  const end = (event: PointerEvent) => {
    if (event.pointerId === dragging) dragging = null;
  };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  bar.addEventListener('touchstart', (event) => event.preventDefault(), {
    passive: false,
  });
  for (const { mode, button } of stops)
    button.addEventListener('click', (event) => {
      if (event.detail === 0) choose(mode);
    });
}

// HUD buttons act the moment a finger lands. Phones send no click for a
// tap made while another finger is down (the joystick thumb), so tactics,
// pause and sound would otherwise only work with the stick let go. The
// touch is also kept from the game's own input, which listens on the
// whole window. Mouse and keyboard still use click.
const TOUCH_CLICK_MS = 600; // a click this soon after a touch is its echo
function onPress(button: HTMLButtonElement, action: () => void) {
  let touchedAt = -Infinity;
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    touchedAt = event.timeStamp;
    action();
  });
  button.addEventListener('touchstart', (event) => event.preventDefault(), {
    passive: false,
  });
  button.addEventListener('click', (event) => {
    if (event.timeStamp - touchedAt < TOUCH_CLICK_MS) return;
    action();
  });
}

function setText(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
