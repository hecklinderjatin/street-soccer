import {
  finishTime,
  type FreeKickBoard,
  type FreeKickBoards,
} from '../../shared/freeKick';
import { pixelLabel } from '../ui/pixelLabel';
import { boardPageSize } from '../ui/boardPageSize';
import { leaderboardDialog } from '../ui/leaderboardDialog';
import { freeKickChallenge } from '../challenge';
import { endlessFreeKick } from '../../shared/freeKickChallenge';
import { penaltyScoreLabel } from '../../shared/penalty';

// Free Kick's two seven-day boards (highest score, fastest goal), drawn
// with the normal match's markup and styles (style.css): the feed card's
// .preview-ranking + .mobile-board-modal (ui/mobileLobby.ts) and the
// results card's .results-board (ui/resultsScreen.ts).

const playground = () => freeKickChallenge().mode === 'custom';
const penalty = () => freeKickChallenge().mode === 'penalty';
type Kind = 'score' | 'speed' | 'goals' | 'finish';
const TAB_LABEL: Record<Kind, string> = {
  finish: 'FASTEST FINISH',
  score: 'HIGHEST SCORE',
  speed: 'FASTEST GOALS',
  goals: 'MOST GOALS',
};
// Infinity ranks how far a run got (Most Goals); the others its fastest
// goal (user request, 2026-11-11).
const kinds = (): Kind[] =>
  playground()
    ? ['finish', 'speed']
    : penalty()
      ? ['score', 'goals']
    : ['shrink', 'target'].includes(freeKickChallenge().mode ?? '')
      ? ['goals', 'score'] // Shrink and Target rank by goals first
    : endlessFreeKick(freeKickChallenge())
      ? ['score', 'goals']
      : ['score', 'speed'];
// " in N attempts": runs started in the same seven days ("" before counting began).
const tries = (n?: number) =>
  n ? ` in ${n} ${n === 1 ? 'attempt' : 'attempts'}` : '';
const tabLabel = (kind: Kind) =>
  penalty()
    ? kind === 'score'
      ? 'BEST WINS'
      : 'MOST SAVES'
    : TAB_LABEL[kind];
// The post's main ranking: the board shown first.
const firstKind = (): Kind => kinds()[0] ?? 'score';

const value = (kind: Kind, n: number) =>
  kind === 'finish'
    ? finishTime(n)
    : kind === 'score'
      ? penalty()
        ? penaltyScoreLabel(n)
        : `${n.toLocaleString()} pts`
      : kind === 'goals' && penalty()
        ? `${n} ${n === 1 ? 'save' : 'saves'}`
      : kind === 'goals'
        ? `${n} ${n === 1 ? 'goal' : 'goals'}`
        : `${n} km/h`;

async function fetchBoards(limit: number): Promise<FreeKickBoards> {
  const response = await fetch(`/api/freekick/leaders?limit=${limit}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Leaderboard unavailable');
  return response.json();
}

function tabs(onSelect: (kind: Kind) => void) {
  const group = document.createElement('div');
  group.className = 'leaderboard-tabs';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Leaderboard category');
  const buttons = kinds().map((kind) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = tabLabel(kind);
    button.addEventListener('click', () => onSelect(kind));
    group.append(button);
    return { kind, button };
  });
  return {
    group,
    select(kind: Kind) {
      for (const tab of buttons)
        tab.button.setAttribute('aria-pressed', String(tab.kind === kind));
    },
  };
}

// The feed card: 7-DAY TOP 3 (highest score) with ALL >, which opens the
// full seven-day board sheet with both categories, paginated to fit.
export function freeKickFeedBoard() {
  const ranking = document.createElement('div');
  ranking.className = 'preview-ranking';
  ranking.innerHTML =
    '<div class="mobile-board-heading"><strong></strong><button type="button" class="mobile-more"></button></div><ol class="mobile-leaders"><li>Leaderboard available on Reddit</li></ol><div class="mobile-best"></div>';
  const modal = document.createElement('div');
  modal.className = 'mobile-board-modal';
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', '7-day Free Kick leaderboard');
  modal.innerHTML =
    '<div class="mobile-board-sheet"><header><strong></strong><button type="button" class="mobile-board-close" aria-label="Close leaderboard">✕</button></header><ol class="mobile-board-rows"></ol><p class="mobile-board-status" role="status"></p><footer><button type="button" class="mobile-board-prev">‹ PREV</button><button type="button" class="mobile-board-next">NEXT ›</button></footer></div>';
  const get = <T extends HTMLElement>(root: HTMLElement, selector: string) => {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`Missing board element ${selector}`);
    return node;
  };
  pixelLabel(
    get(ranking, '.mobile-board-heading > strong'),
    playground() ? 'FASTEST FINISH - TOP 3' : '7-DAY TOP 3'
  );
  const more = get<HTMLButtonElement>(ranking, '.mobile-more');
  pixelLabel(more, 'ALL >');
  const sheetTitle = get(modal, '.mobile-board-sheet header > strong');
  const rows = get(modal, '.mobile-board-rows');
  const status = get(modal, '.mobile-board-status');
  const prev = get<HTMLButtonElement>(modal, '.mobile-board-prev');
  const next = get<HTMLButtonElement>(modal, '.mobile-board-next');
  const close = get<HTMLButtonElement>(modal, '.mobile-board-close');
  const dialog = leaderboardDialog(modal, more, close);
  let kind: Kind = firstKind();
  let offset = 0;
  let full: FreeKickBoards | null = null;
  let request = 0;
  let destroyed = false;
  const category = tabs((selected) => {
    kind = selected;
    offset = 0;
    drawSheet();
  });
  get(modal, '.mobile-board-sheet header').after(category.group);

  const row = (rank: number, name: string, text: string) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.textContent = `${rank}. ${name}`;
    const score = document.createElement('strong');
    score.textContent = text;
    li.append(who, score);
    return li;
  };

  function drawPreview(data: FreeKickBoard | string) {
    const list = get(ranking, '.mobile-leaders');
    const best = get(ranking, '.mobile-best');
    list.replaceChildren();
    if (typeof data === 'string' || !data.top.length) {
      const li = document.createElement('li');
      li.textContent =
        typeof data === 'string'
          ? data
          : playground()
            ? 'No finishes yet. Set the first!'
            : 'No scores yet. Set the first!';
      list.append(li);
    } else
      for (const leader of data.top.slice(0, 3))
        list.append(
          row(
            leader.rank,
            leader.username,
            value(firstKind(), leader.value)
          )
        );
    best.textContent =
      typeof data !== 'string' && data.me
        ? `Your best: #${data.me.rank} · ${value(firstKind(), data.me.value)}${tries(data.me.attempts)}`
        : '';
  }

  function drawSheet() {
    pixelLabel(
      sheetTitle,
      kind === 'finish'
        ? '7-DAY FASTEST FINISH'
        : kind === 'score'
          ? '7-DAY LEADERBOARD'
          : kind === 'goals'
            ? penalty()
              ? '7-DAY MOST SAVES'
              : '7-DAY MOST GOALS'
            : '7-DAY FASTEST GOALS'
    );
    category.select(kind);
    rows.replaceChildren();
    if (!full) {
      dialog.paginate(prev, next, false, false);
      return;
    }
    const board = full[kind] ?? { top: [], me: null }; // (an older server: no goals board)
    const size = boardPageSize();
    offset = Math.floor(offset / size) * size;
    for (const leader of board.top.slice(offset, offset + size))
      rows.append(row(leader.rank, leader.username, value(kind, leader.value)));
    status.textContent = !board.top.length
      ? penalty()
        ? 'No wins yet. Win the first!'
        : kind === 'finish'
        ? 'No finishes yet. Set the first!'
        : kind !== 'score'
          ? 'No goals recorded yet'
          : playground()
            ? 'No finishes yet. Set the first!'
            : 'No scores yet. Set the first!'
      : board.me
        ? `Your best: #${board.me.rank}${tries(board.me.attempts)}`
        : kind === 'finish'
          ? 'You: no finish in 7 days'
          : 'You: no score in 7 days';
    dialog.paginate(prev, next, offset > 0, offset + size < board.top.length);
  }

  async function open() {
    offset = 0;
    full = null;
    drawSheet();
    status.textContent = 'Loading...';
    dialog.show();
    const current = ++request;
    try {
      const data = await fetchBoards(25);
      if (destroyed || modal.hidden || current !== request) return;
      full = data;
      drawSheet();
    } catch {
      if (!destroyed && !modal.hidden && current === request)
        status.textContent = 'Scores unavailable. Please try again.';
    }
  }
  more.addEventListener('click', () => void open());
  prev.addEventListener('click', () => {
    offset = Math.max(0, offset - boardPageSize());
    drawSheet();
  });
  next.addEventListener('click', () => {
    offset += boardPageSize();
    drawSheet();
  });
  const resize = () => {
    if (!modal.hidden) drawSheet();
  };
  window.addEventListener('resize', resize);
  void fetchBoards(3)
    .then((data) => {
      if (!destroyed)
        drawPreview(data[firstKind()] ?? { top: [], me: null });
    })
    .catch(() => {
      if (!destroyed) drawPreview('Leaderboard available on Reddit');
    });
  return {
    ranking,
    modal,
    destroy() {
      destroyed = true;
      window.removeEventListener('resize', resize);
      ranking.remove();
      modal.remove();
    },
  };
}

// The results card: category tabs, 7-DAY TOP 3, three ranked rows and the
// player's best, as the match's results board.
export function freeKickResultsBoard() {
  const board = document.createElement('section');
  board.className = 'results-board';
  board.setAttribute('aria-label', '7-day leaderboard');
  const title = document.createElement('h2');
  const status = document.createElement('p');
  status.className = 'results-board-status';
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Loading scores…';
  const rows = document.createElement('ol');
  const best = document.createElement('p');
  best.className = 'results-best';
  let kind: Kind = firstKind();
  let data: FreeKickBoards | string = 'Loading scores…';
  let request = 0;
  const category = tabs((selected) => {
    kind = selected;
    draw();
  });
  board.append(category.group, title, status, rows, best);

  function draw() {
    category.select(kind);
    pixelLabel(
      title,
      kind === 'finish'
        ? '7-DAY FASTEST FINISH'
        : kind === 'score'
          ? '7-DAY TOP 3'
          : kind === 'goals'
            ? penalty()
              ? '7-DAY MOST SAVES'
              : '7-DAY MOST GOALS'
            : '7-DAY FASTEST'
    );
    rows.replaceChildren();
    best.textContent = '';
    if (typeof data === 'string') {
      status.hidden = false;
      status.textContent = data;
      return;
    }
    const current = data[kind] ?? { top: [], me: null };
    status.hidden = current.top.length > 0;
    status.textContent =
      penalty()
        ? 'No wins in 7 days'
        : kind === 'finish'
        ? 'No finishes in 7 days'
        : kind === 'score'
          ? 'No scores in 7 days'
          : 'No goals recorded yet';
    for (const leader of current.top.slice(0, 3)) {
      const li = document.createElement('li');
      const rank = document.createElement('span');
      rank.className = 'results-rank';
      rank.textContent = String(leader.rank);
      const name = document.createElement('span');
      name.className = 'results-player';
      name.textContent = `u/${leader.username}`;
      name.title = name.textContent;
      const score = document.createElement('strong');
      score.textContent = value(kind, leader.value);
      li.append(rank, name, score);
      rows.append(li);
    }
    const me = current.me;
    if (me)
      best.textContent = `YOUR BEST: #${me.rank} · ${value(kind, me.value)}${tries(me.attempts).toUpperCase()}`;
  }

  async function refresh() {
    const current = ++request;
    try {
      const value = await fetchBoards(3);
      if (current !== request) return;
      data = value;
    } catch {
      if (current !== request) return;
      data = 'LEADERBOARD ONLY ON REDDIT';
    }
    if (board.isConnected) draw();
  }
  draw();
  return { root: board, refresh };
}
