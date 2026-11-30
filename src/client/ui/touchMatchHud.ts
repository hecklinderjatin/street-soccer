import { formatClock } from '../../shared/matchConfig';
import type { Team, TeamSetup } from '../../shared/types';
import { hex } from '../art/paint';
import type { MatchHudState } from '../scenes/HudScene';
import type { MatchTactic } from '../systems/ai';
import { TOUCH_KICKOFF_HINT } from './ActionButtons';
import { createMatchDialog } from './desktopMatchMenu';
import { JERSEY_SWATCH } from './palette';

export function createTouchMatchHud(
  host: HTMLElement,
  teams: Record<Team, TeamSetup>,
  target: boolean,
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
  const root = document.createElement('div');
  root.className = 'touch-match-hud';
  root.innerHTML = `
    <div class="touch-match-readout">
      <div class="touch-match-scoreboard" role="group">
        <span class="touch-kit touch-kit-home"></span><strong data-home></strong>
        ${target ? '' : '<span aria-hidden="true">–</span><strong data-away></strong><span class="touch-kit touch-kit-away"></span>'}
        <time aria-label="Time remaining"></time>
      </div>
      <p class="touch-match-mission" hidden></p>
      <p class="touch-match-golden" hidden>Golden goal</p>
    </div>
    <div class="touch-match-tools">
      <div class="touch-match-icons">
        <button type="button" data-action="sound" aria-label="Mute sound"><span aria-hidden="true">♪</span></button>
        <button type="button" data-action="info" aria-label="Touch controls" aria-haspopup="dialog" aria-expanded="false" aria-controls="touch-controls-guide">i</button>
        <button type="button" data-action="pause" aria-label="Pause match"><span class="touch-pause-icon" aria-hidden="true"></span></button>
      </div>
      <div class="touch-tactics" role="group" aria-label="Tactics" ${target ? 'hidden' : ''}>
        <button type="button" data-tactic="attack" aria-pressed="false">Attack</button>
        <button type="button" data-tactic="normal" aria-pressed="true">Normal</button>
        <button type="button" data-tactic="defend" aria-pressed="false">Defend</button>
      </div>
    </div>
    <p class="touch-kickoff-hint" hidden>Pass to start</p>`;
  const home = root.querySelector('[data-home]')!;
  const away = root.querySelector('[data-away]');
  for (const team of ['home', 'away'] as const) {
    const chip = root.querySelector<HTMLElement>(`.touch-kit-${team}`);
    if (chip)
      chip.style.backgroundColor = hex(JERSEY_SWATCH[teams[team].jersey]);
  }
  const scoreboard = root.querySelector('.touch-match-scoreboard')!;
  const kickoff = root.querySelector<HTMLElement>('.touch-kickoff-hint')!;
  kickoff.style.left = `${TOUCH_KICKOFF_HINT.x}px`;
  kickoff.style.top = `${TOUCH_KICKOFF_HINT.y}px`;
  const clock = root.querySelector('time')!;
  const mission = root.querySelector<HTMLElement>('.touch-match-mission')!;
  const golden = root.querySelector<HTMLElement>('.touch-match-golden')!;
  const sound = root.querySelector<HTMLButtonElement>('[data-action="sound"]')!;
  const info = root.querySelector<HTMLButtonElement>('[data-action="info"]')!;
  const pause = root.querySelector<HTMLButtonElement>('[data-action="pause"]')!;
  sound.onclick = actions.sound;
  info.onclick = actions.info;
  pause.onclick = actions.pause;

  const tactics = (['attack', 'normal', 'defend'] as const).map((mode) => {
    const button = root.querySelector<HTMLButtonElement>(
      `[data-tactic="${mode}"]`
    )!;
    button.onclick = () => actions.tactic(mode);
    return { mode, button };
  });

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

  let lastScore = '';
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
      for (const { button, mode } of tactics) {
        button.setAttribute('aria-pressed', String(mode === selected));
      }
    },
    setMuted(muted: boolean) {
      sound.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
      sound.toggleAttribute('data-muted', muted);
    },
    obscure(obscured: boolean) {
      root.classList.toggle('touch-match-obscured', obscured);
    },
    update(state: MatchHudState, showKickoff: boolean) {
      const score = target ? `${username} · ${state.home}` : String(state.home);
      setText(home, score);
      if (away) setText(away, String(state.away));
      const label = target
        ? score
        : `${teams.home.name} ${state.home} – ${state.away} ${teams.away.name}`;
      if (label !== lastScore) {
        scoreboard.setAttribute('aria-label', label);
        lastScore = label;
      }

      const seconds = Math.ceil(state.clock);
      setText(clock, formatClock(seconds));
      clock.toggleAttribute('data-urgent', seconds > 0 && seconds <= 10);
      const objective = state.mission.replace(/ - /g, ' · ');
      setText(mission, objective);
      mission.hidden = !objective || state.goalCelebration.active;
      golden.hidden = !state.goldenGoal || state.goalCelebration.active;
      kickoff.hidden = !showKickoff;
    },
  };
}

function setText(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
