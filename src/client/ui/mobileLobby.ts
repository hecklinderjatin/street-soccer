import {
  DAILY_LABEL,
  resultLabel,
  survivalLimits,
  isRaceMode,
} from '../../shared/dailyMode';
import { playerName } from '../playerName';
import type {
  DailyLeadersResponse,
  SpeedLeadersResponse,
} from '../../shared/api';
import { POST_TYPE_LABEL, type PostType } from '../../shared/postType';
import { formatClock } from '../../shared/matchConfig';
import { DIFFICULTY_LABEL, type MatchConfig } from '../../shared/types';
import { chaosLabel } from '../../shared/chaos';
import {
  customGameButton,
  gamesPlayed,
  postLeaderboardRow,
  postStats,
  previewBrand,
  type PostStat,
  setGamesPlayed,
  titleCase,
} from './postPreview';
import { boardPageSize } from './boardPageSize';
import { leaderboardDialog } from './leaderboardDialog';

// Native-size text and touch targets over the real match canvas. The canvas
// fills the portrait card; settings sit over a gradient at its lower edge.
export function createMobileLobby(
  config: MatchConfig,
  onPlay: (event: MouseEvent) => void,
  onMore: () => void,
  type: PostType,
  onCasual: (event: MouseEvent) => void
) {
  const element = document.createElement('section');
  element.id = 'mobile-lobby';
  element.className = 'post-preview';
  element.dataset.postType = type;
  element.innerHTML = `
    <div class="preview-stage" aria-label="Live AI match preview"></div>
    ${previewBrand}
    <div class="mobile-lobby-details post-details">
      <div class="post-category"></div><h1 class="post-title"></h1>
      <div class="post-settings"><p class="post-teams"></p></div>
      <div class="post-actions"><button class="mobile-play"></button></div>
      <footer class="post-footer">${gamesPlayed}<button class="mobile-more"></button></footer>
    </div>
    <div class="mobile-board-modal" hidden role="dialog" aria-label="7-day leaderboard">
      <div class="mobile-board-sheet"><header><strong>7-day leaderboard</strong><button class="mobile-board-close" aria-label="Close leaderboard">✕</button></header><div class="leaderboard-tabs" role="group" aria-label="Leaderboard category"><button class="mobile-board-match">MATCH RESULTS</button><button class="mobile-board-speed">FASTEST GOALS</button></div><ol class="mobile-board-rows"></ol><p class="mobile-board-status"></p><footer><button class="mobile-board-prev">‹ PREV</button><button class="mobile-board-next">NEXT ›</button></footer></div>
    </div>`;
  const get = (selector: string) => {
    const node = element.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`Missing lobby element ${selector}`);
    return node;
  };
  const casual = type === 'casual';
  const mode = config.dailyMode;
  const race = isRaceMode(mode);
  const target = mode === 'target';
  get('.post-category').textContent = POST_TYPE_LABEL[type];
  get('.post-title').textContent = mode
    ? titleCase(DAILY_LABEL[mode])
    : casual
      ? 'Custom match'
      : type === 'classic'
        ? 'Classic match'
        : 'Match challenge';
  const teams = target
    ? playerName()
    : `${config.home.name} vs ${config.away.name}`;
  const limits = survivalLimits(config);
  const stats: PostStat[] = [];
  if (!casual) {
    if (mode === 'survival')
      stats.push(
        ['Goals', String(limits.goals)],
        ['Lives', String(limits.conceded)]
      );
    else if (!target)
      stats.push([
        'Score',
        `${config.startGoalsFor ?? 0}–${config.startGoalsAgainst}`,
      ]);
    stats.push(['Time', formatClock(config.durationSec)]);
    if (!target && mode !== 'survival')
      stats.push(['Level', titleCase(DIFFICULTY_LABEL[config.difficulty])]);
  }
  get('.post-teams').textContent = [teams, chaosLabel(config)]
    .filter(Boolean)
    .join(' · ');
  get('.post-settings').append(postStats(stats));
  get('.mobile-play').textContent = casual
    ? 'Play Custom'
    : type === 'classic'
      ? 'Play Classic'
      : 'Play Challenge';
  if (!casual) {
    const custom = document.createElement('button');
    customGameButton(custom);
    custom.addEventListener('click', onCasual);
    get('.post-actions').append(custom);
  }
  if (race || target)
    get('.mobile-board-match').textContent = target
      ? 'MOST HITS'
      : 'FASTEST CLEARS';
  if (target) get('.mobile-board-speed').textContent = 'FASTEST HITS';
  const more = get('.mobile-more');
  more.hidden = casual;
  more.textContent =
    (race ? 'Fastest clears' : target ? 'Most hits' : '7-day top 3') + ' ›';
  const modal = get('.mobile-board-modal');
  const dialog = leaderboardDialog(modal, more, get('.mobile-board-close'));
  get('.mobile-play').addEventListener('click', onPlay);
  more.addEventListener('click', onMore);
  const row = (
    leader:
      DailyLeadersResponse['top'][number] | SpeedLeadersResponse['top'][number]
  ) =>
    postLeaderboardRow(
      leader.rank,
      leader.username,
      'kmh' in leader ? `${leader.kmh} km/h` : resultLabel(leader)
    );
  let boardRequest = 0;
  let resizeBoard: (() => void) | undefined;
  return {
    element,
    resizeBoard() {
      resizeBoard?.();
    },
    setGamesPlayed(count: number | null) {
      setGamesPlayed(element, count);
    },
    async showBoard(onReddit: boolean, category: 'match' | 'speed' = 'match') {
      const speed = category === 'speed';
      get('.mobile-board-match').setAttribute('aria-pressed', String(!speed));
      get('.mobile-board-speed').setAttribute('aria-pressed', String(speed));
      get('.mobile-board-match').onclick = () =>
        void this.showBoard(onReddit, 'match');
      get('.mobile-board-speed').onclick = () =>
        void this.showBoard(onReddit, 'speed');
      const requested = ++boardRequest;
      const list = get('.mobile-board-rows');
      const status = get('.mobile-board-status');
      const prev = get('.mobile-board-prev');
      const next = get('.mobile-board-next');
      resizeBoard = undefined;
      dialog.show();
      list.replaceChildren();
      dialog.paginate(prev, next, false, false);
      status.textContent = onReddit
        ? 'Loading...'
        : 'Leaderboard available on Reddit';
      if (!onReddit) return;
      try {
        const res = await fetch(
          speed ? '/api/speed-leaders?limit=25' : '/api/daily-leaders?limit=25'
        );
        if (!res.ok) throw new Error('Leaderboard unavailable');
        const data: DailyLeadersResponse | SpeedLeadersResponse =
          await res.json();
        if (modal.hidden || !element.isConnected || requested !== boardRequest)
          return;
        let offset = 0;
        const draw = () => {
          const size = boardPageSize();
          offset = Math.floor(offset / size) * size;
          list.replaceChildren();
          data.top
            .slice(offset, offset + size)
            .forEach((leader) => list.append(row(leader)));
          status.textContent = !data.top.length
            ? speed
              ? 'No goals recorded yet'
              : 'No scores yet. Set the first!'
            : data.me
              ? `Your best: #${data.me.rank}`
              : 'You: no score in 7 days';
          dialog.paginate(
            prev,
            next,
            offset > 0,
            offset + size < data.top.length
          );
        };
        prev.onclick = () => {
          offset = Math.max(0, offset - boardPageSize());
          draw();
        };
        next.onclick = () => {
          offset += boardPageSize();
          draw();
        };
        resizeBoard = () => {
          if (!modal.hidden) draw();
        };
        draw();
      } catch {
        if (!modal.hidden && requested === boardRequest && element.isConnected)
          status.textContent = 'Scores unavailable. Please try again.';
      }
    },
  };
}
