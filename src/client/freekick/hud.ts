// The Free Kick HUD's readouts in the post preview's look (user request,
// 2026-11-30): the score and lives at the top left, this kick's details at
// the top centre (shown for 2 s of play on each new kick, then faded), the
// hint above the bottom, and Change side at the bottom centre. FreeKickScene
// keeps computing everything; it hands this layer a snapshot every frame.
// The power bar, shot-type ball and swipe pad stay on the canvas.

export type FreeKickHudFact = [label: string, value: string, gold?: boolean];

// A shootout kick, as the turn tracker shows it.
export type ShootoutMark = 'goal' | 'miss' | null;
export type FreeKickRole = 'shoot' | 'save';

// Tournaments: Ready before shooting, Shoot after submitting, a wait
// for the keeper when needed, and the label over the resolved replay.
export type TourCard = {
  kind: 'shoot' | 'preview' | 'wait' | 'replay';
  title: string;
  sub: string;
  seconds: number | null; // the turn's time left, when known
};

export type FreeKickHudState = {
  shown: boolean; // false under menus, results and while building a kick
  playing: boolean; // the kick's details only count down while playing
  score:
    | { kind: 'points'; label: string; value: string; goals: string | null }
    | { kind: 'shootout'; you: number; them: number };
  caption: string; // a streak or saves line under the score
  lives: { left: number; total: number } | null;
  kick: { key: string; tag: string; facts: FreeKickHudFact[]; line: string };
  hint: { text: string; gold: boolean } | null;
  side: boolean; // Change side is available
  tourCard: TourCard | null;
  centerResult?: boolean; // the tournament's result animation owns the message
  // Penalties: whose turn it is, shown as a colour (screen edge, tag), a
  // short card in the tag's place at each turn, and the kicks so far in
  // the score boxes.
  penalty: {
    role: FreeKickRole;
    turn: string; // changes every turn: shows the role card again
    card: { title: string; sub: string };
    tracker: {
      you: ShootoutMark[];
      them: ShootoutMark[];
      next: 'you' | 'them' | null;
    } | null;
  } | null;
};

const KICK_SHOW_MS = 2000;
const FRAME_CAP_MS = 100;

export function createFreeKickHud(
  host: HTMLElement,
  kits: { you: string; them: string },
  changeSide: () => void,
  ready: () => void // Ready or the local Shoot/replay button was tapped
) {
  const root = document.createElement('div');
  root.className = 'fk-hud';
  root.innerHTML = `
    <div class="fk-hud-score">
      <div class="fk-hud-board" role="group" aria-label="Score"></div>
      <p class="fk-hud-caption"></p>
      <div class="fk-hud-lives" role="img"></div>
    </div>
    <div class="fk-hud-edge" aria-hidden="true"></div>
    <button type="button" class="fk-hud-gate" hidden>
      <span class="fk-hud-gate-card">
        <span class="fk-hud-role-icon" aria-hidden="true"></span>
        <strong></strong>
        <span class="fk-hud-gate-sub"></span>
        <em></em>
      </span>
    </button>
    <div class="fk-hud-rolecard" role="status" aria-live="assertive">
      <span class="fk-hud-role-icon" aria-hidden="true"></span>
      <strong></strong>
      <span class="fk-hud-role-sub"></span>
    </div>
    <section class="fk-hud-kick" aria-label="This kick">
      <p class="fk-hud-tag"></p>
      <div class="fk-hud-facts"></div>
      <p class="fk-hud-line"></p>
    </section>
    <div class="fk-hud-bottom">
      <p class="fk-hud-hint" role="status" aria-live="polite"></p>
      <button type="button" class="fk-hud-shoot" hidden>Shoot</button>
      <button type="button" class="fk-hud-side" aria-label="Change side: take the kick from the other side of the ball">
        <svg aria-hidden="true" width="22" height="16" viewBox="0 0 11 8" shape-rendering="crispEdges" fill="currentColor"><path d="M2 0h1v1H2zM1 1h1v1H1zM0 2h9v1H0zM1 3h1v1H1zM2 4h1v1H2zM8 3h1v1H8zM9 4h1v1H9zM2 5h9v1H2zM9 6h1v1H9zM8 7h1v1H8z"/></svg>
        <span>Change side</span>
      </button>
    </div>`;
  const get = (selector: string) => {
    const node = root.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`Missing Free Kick HUD element ${selector}`);
    return node;
  };
  const board = get('.fk-hud-board');
  const caption = get('.fk-hud-caption');
  const lives = get('.fk-hud-lives');
  const kick = get('.fk-hud-kick');
  const tag = get('.fk-hud-tag');
  const facts = get('.fk-hud-facts');
  const line = get('.fk-hud-line');
  const hint = get('.fk-hud-hint');
  const side = get('.fk-hud-side');
  const shoot = get('.fk-hud-shoot');
  const edge = get('.fk-hud-edge');
  const gate = get('.fk-hud-gate');
  const gateTitle = get('.fk-hud-gate strong');
  const gateSub = get('.fk-hud-gate-sub');
  const gateTap = get('.fk-hud-gate em');
  const card = get('.fk-hud-rolecard');
  const cardTitle = get('.fk-hud-rolecard strong');
  const cardSub = get('.fk-hud-role-sub');
  // Act on touch down and keep the touch from the canvas's own input (it
  // listens on the whole window), as the match's touch HUD does.
  let touchedAt = -Infinity;
  side.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    touchedAt = event.timeStamp;
    changeSide();
  });
  side.addEventListener('touchstart', (event) => event.preventDefault(), {
    passive: false,
  });
  side.addEventListener('click', (event) => {
    if (event.timeStamp - touchedAt < 600) return;
    changeSide();
  });
  // The Ready card: anywhere on it counts, on touch down (as Change side).
  let gateTouchedAt = -Infinity;
  gate.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' || !gate.classList.contains('is-tap'))
      return;
    gateTouchedAt = event.timeStamp;
    ready();
  });
  gate.addEventListener('touchstart', (event) => event.preventDefault(), {
    passive: false,
  });
  gate.addEventListener('click', (event) => {
    if (
      event.timeStamp - gateTouchedAt < 600 ||
      !gate.classList.contains('is-tap')
    )
      return;
    ready();
  });
  let shootTouchedAt = -Infinity;
  shoot.addEventListener('pointerdown', (event) => {
    event.stopPropagation();
    if (event.pointerType === 'mouse') return;
    shootTouchedAt = event.timeStamp;
    ready();
  });
  shoot.addEventListener('touchstart', (event) => event.preventDefault(), {
    passive: false,
  });
  shoot.addEventListener('click', (event) => {
    event.stopPropagation();
    if (event.timeStamp - shootTouchedAt < 600) return;
    ready();
  });
  host.append(root);

  let boardKey = '';
  let livesKey = '';
  let factsKey = '';
  let kickKey = '';
  let kickShownMs = 0;
  let lastFrame: number | null = null;
  let turnKey = '';
  // A shootout kick's result, shown on the turn badge until the next turn.
  let outcome: { title: string; sub: string; good: boolean } | null = null;
  // Restarts a one-shot CSS animation on an element.
  const replay = (element: HTMLElement, className: string) => {
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
  };

  return {
    root,
    // A kick's result as a flash of the screen edge: green for a goal (or
    // a save, in goal), red for a miss (or a goal against).
    flash(good: boolean) {
      edge.dataset.flash = good ? 'good' : 'bad';
      replay(edge, 'is-flashing');
    },
    // A shootout kick's result, on the turn badge (in place of the game's
    // own result title) until the next turn starts.
    penaltyResult(title: string, sub: string, good: boolean) {
      outcome = { title, sub, good };
      replay(card, 'is-new');
    },
    update(state: FreeKickHudState) {
      root.hidden = !state.shown;
      const now = performance.now();
      const step =
        lastFrame === null ? 0 : Math.min(now - lastFrame, FRAME_CAP_MS);
      lastFrame = now;
      if (!state.shown) return;

      const tracker = state.penalty?.tracker ?? null;
      const nextBoard = JSON.stringify([state.score, tracker]);
      if (nextBoard !== boardKey) {
        boardKey = nextBoard;
        board.replaceChildren(...boardCells(state.score, kits, tracker));
        board.setAttribute(
          'aria-label',
          state.score.kind === 'shootout'
            ? `You ${state.score.you}, them ${state.score.them}`
            : `${state.score.label} ${state.score.value}${state.score.goals ? `, goals ${state.score.goals}` : ''}`
        );
      }
      setText(caption, state.caption);
      caption.hidden = !state.caption;

      const nextLives = state.lives
        ? `${state.lives.left}/${state.lives.total}`
        : '';
      if (nextLives !== livesKey) {
        livesKey = nextLives;
        lives.hidden = !state.lives;
        if (state.lives) {
          const { left, total } = state.lives;
          lives.setAttribute(
            'aria-label',
            `${left} of ${total} ${total === 1 ? 'life' : 'lives'} left`
          );
          lives.replaceChildren(
            ...Array.from({ length: total }, (_, i) => {
              const ball = document.createElement('span');
              ball.toggleAttribute('data-lost', i >= left);
              return ball;
            })
          );
        }
      }

      // A new kick shows its details again for KICK_SHOW_MS of play.
      if (state.kick.key !== kickKey) {
        kickKey = state.kick.key;
        kickShownMs = 0;
        kick.classList.remove('is-faded');
      }
      setText(tag, state.kick.tag);
      tag.hidden = !state.kick.tag;
      const nextFacts = JSON.stringify(state.kick.facts);
      if (nextFacts !== factsKey) {
        factsKey = nextFacts;
        facts.replaceChildren(...state.kick.facts.map(factCell));
        facts.hidden = !state.kick.facts.length;
      }
      setText(line, state.kick.line);
      line.hidden = !state.kick.line;
      if (state.playing && kickShownMs < KICK_SHOW_MS) {
        kickShownMs += step;
        if (kickShownMs >= KICK_SHOW_MS) kick.classList.add('is-faded');
      }

      const pen = state.penalty;
      const tc = state.tourCard;
      // One owner for the message: a tournament card, the role badge, or
      // the center-screen result. Never stack them over the same court.
      card.hidden = !pen || tc !== null || state.centerResult === true;
      kick.hidden = pen !== null || tc !== null || state.centerResult === true;
      if (pen) {
        root.dataset.role = pen.role;
        kick.dataset.role = pen.role;
      } else {
        delete root.dataset.role;
        delete kick.dataset.role;
      }
      // Penalties: one badge at the top centre says whose turn it is
      // (pulsing when it changes), then how the kick went.
      if (pen && pen.turn !== turnKey) {
        turnKey = pen.turn;
        outcome = null;
        replay(card, 'is-new');
      }
      if (!pen) {
        turnKey = '';
        outcome = null;
      } else {
        const shown = outcome ?? pen.card;
        setText(cardTitle, shown.title);
        setText(cardSub, shown.sub);
        cardSub.hidden = !shown.sub;
        card.dataset.role = pen.role;
        card.dataset.outcome = outcome ? (outcome.good ? 'good' : 'bad') : '';
      }

      const preview = tc?.kind === 'preview';
      root.toggleAttribute('data-shoot-only', preview);
      shoot.hidden = !preview;
      gate.hidden = !tc || preview;
      if (tc && !preview) {
        const tap = tc.kind === 'shoot';
        gate.classList.toggle('is-tap', tap);
        gate.dataset.kind = tc.kind;
        gate.tabIndex = tap ? 0 : -1;
        setText(gateTitle, tc.title);
        setText(gateSub, tc.sub);
        setText(
          gateTap,
          tap
            ? `Tap to start${tc.seconds !== null ? ` · ${tc.seconds}s` : ''}`
            : ''
        );
        gateTap.hidden = !tap;
        gate.setAttribute(
          'aria-label',
          tap ? `${tc.title}. ${tc.sub}. Tap when ready.` : tc.title
        );
      }

      setText(hint, state.hint?.text ?? '');
      hint.hidden = !state.hint?.text;
      hint.classList.toggle('is-gold', state.hint?.gold === true);
      side.hidden = !state.side || preview;
    },
    destroy() {
      root.remove();
    },
  };
}

type Tracker = NonNullable<FreeKickHudState['penalty']>['tracker'];

function boardCells(
  score: FreeKickHudState['score'],
  kits: { you: string; them: string },
  tracker: Tracker
) {
  if (score.kind === 'shootout') {
    const you = teamCell('You', String(score.you), kits.you, false);
    const them = teamCell('Them', String(score.them), kits.them, true);
    // The shootout so far inside each side's box.
    if (tracker) {
      you.append(pips(tracker.you, tracker.next === 'you'));
      them.append(pips(tracker.them, tracker.next === 'them'));
    }
    return [you, them];
  }
  const cells = [cell(score.label, score.value, false)];
  if (score.goals !== null) cells.push(cell('Goals', score.goals, true));
  return cells;
}

function cell(label: string, value: string, gold: boolean) {
  const box = document.createElement('div');
  box.className = 'fk-hud-cell';
  const name = document.createElement('span');
  name.textContent = label;
  const number = document.createElement('strong');
  number.textContent = value;
  number.toggleAttribute('data-gold', gold);
  box.append(number, name);
  return box;
}

function teamCell(label: string, value: string, kit: string, right: boolean) {
  const box = cell(label, value, false);
  box.classList.add('fk-hud-team');
  box.classList.toggle('is-right', right);
  const chip = document.createElement('i');
  chip.setAttribute('aria-hidden', 'true');
  chip.style.backgroundColor = kit;
  box.prepend(chip);
  return box;
}

// A gold square per goal, a red cross per miss, an outline per kick to
// come; the next one blinks.
function pips(marks: ShootoutMark[], next: boolean) {
  const row = document.createElement('b');
  row.className = 'fk-hud-pips';
  row.setAttribute('aria-hidden', 'true');
  const upcoming = marks.indexOf(null);
  row.append(
    ...marks.map((mark, i) => {
      const pip = document.createElement('i');
      if (mark) pip.dataset.mark = mark;
      pip.toggleAttribute('data-next', next && i === upcoming);
      return pip;
    })
  );
  return row;
}

function factCell([label, value, gold]: [string, string, boolean?]) {
  const box = document.createElement('div');
  const number = document.createElement('strong');
  number.textContent = value;
  number.toggleAttribute('data-gold', gold === true);
  const name = document.createElement('span');
  name.textContent = label;
  box.append(number, name);
  return box;
}

function setText(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
