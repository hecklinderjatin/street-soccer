import { watchVisiblePreview } from '../ui/visiblePreview';
import { startFreeKickPreviewDownloads } from '../earlyAssets';
import { context, requestExpandedMode } from '@devvit/web/client';
import {
  customGameButton,
  gamesPlayed,
  postStats,
  previewBrand,
  type PostStat,
  setGamesPlayed,
  titleCase,
} from '../ui/postPreview';
import { freeKickChallenge } from '../challenge';
import { DIFFICULTY_LABEL } from '../../shared/types';
import { readGamesPlayed } from '../gameCount';
import { freeKickFeedBoard } from './leaderboard';

// Shorter than match cards' 400 ms: the code and art are usually in by
// the time the card is seen (prefetched below).
const FREE_KICK_PREVIEW_DELAY_MS = 150;

let stopPreview: (() => void) | undefined;
let stopBoard: (() => void) | undefined;

// The shared Playground kick offers Play and Create. Other Free Kick posts also offer the Custom game (it replaced Practice).
export function showFreeKickLobby() {
  const host = document.getElementById('game');
  if (!host) return;
  stopPreview?.();
  stopBoard?.();
  stopBoard = undefined;
  host.classList.add('freekick-post');
  const fk = freeKickChallenge();
  const infinity = fk.mode === 'infinity';
  const shrink = fk.mode === 'shrink';
  const aim = fk.mode === 'target';
  const penalty = fk.mode === 'penalty';
  const custom = fk.mode === 'custom' && fk.custom ? fk.custom : null;
  const mode = custom
    ? 'playground'
    : penalty
      ? 'penalty'
      : aim
        ? 'target'
        : shrink
          ? 'shrink'
          : infinity
            ? 'infinity'
            : 'challenge';
  const difficulty = titleCase(
    DIFFICULTY_LABEL[custom?.difficulty ?? fk.difficulty]
  );
  const level: PostStat = [
    'Level',
    infinity && !custom ? 'Easy–Pro' : difficulty,
  ];
  const lives: PostStat = ['Lives', String(fk.lives)];
  const stats: PostStat[] = custom
    ? [level, ['Range', `${custom.distanceM} m`], ['Goals', '1']]
    : penalty
      ? [level, ['Kicks each', String(fk.goals)]]
      : infinity || shrink || aim
        ? [level, lives]
        : [
            level,
            ['Range', `${fk.distanceM} m`],
            ['Goals', String(fk.goals)],
            lives,
          ];
  const card = document.createElement('section');
  card.className = 'freekick-lobby post-preview';
  card.dataset.mode = mode;
  card.innerHTML = `
    <div class="freekick-preview preview-stage" aria-hidden="true"></div>
    ${previewBrand}
    <div class="freekick-lobby-details mobile-lobby-details post-details">
      <div class="post-category">FREE KICK</div>
      <h1 class="post-title freekick-tagline">${penalty ? 'Penalty Shootout' : aim ? 'Bullseye' : titleCase(mode)}</h1>
      <div class="post-settings"></div>
      <div class="post-actions">
        <a class="freekick-challenge mobile-play"></a>
        <a class="freekick-playground"></a>
        <a class="freekick-practice"></a>
      </div>
      <footer class="post-footer">${gamesPlayed}</footer>
    </div>`;
  card.querySelector('.post-settings')?.append(postStats(stats));
  if (custom) card.querySelector('.freekick-practice')?.remove();
  for (const [selector, text, entry] of [
    [
      '.freekick-challenge',
      custom
        ? 'PLAY'
        : penalty
          ? 'PLAY PENALTY'
          : aim
            ? 'PLAY BULLSEYE'
            : shrink
              ? 'PLAY SHRINK'
              : infinity
                ? 'PLAY INFINITY'
                : 'PLAY CHALLENGE',
      infinity ? 'freekick-infinity' : 'freekick-challenge',
    ],
    ['.freekick-practice', 'CUSTOM GAME', 'freekick-practice'],
    ['.freekick-playground', 'CREATE', 'freekick-playground'],
  ]) {
    const button = card.querySelector<HTMLAnchorElement>(selector ?? '');
    if (!button || !text || !entry) continue;
    button.href = `${entry}.html`;
    if (selector === '.freekick-practice') customGameButton(button);
    else button.textContent = text.split(' ').map(titleCase).join(' ');
    button.addEventListener('click', (event) => {
      if (!context?.postId) return;
      event.preventDefault();
      requestExpandedMode(event, entry);
    });
  }
  const board = freeKickFeedBoard();
  card.querySelector('.post-footer')?.append(board.ranking);
  card.append(board.modal);
  stopBoard = () => board.destroy();
  void readGamesPlayed()
    .then((count) => setGamesPlayed(card, count))
    .catch(() => setGamesPlayed(card, null));
  host.replaceChildren(card);
  const preview = card.querySelector<HTMLElement>('.freekick-preview');
  if (preview) {
    const lifecycle = watchVisiblePreview(
      preview,
      async () => {
        startFreeKickPreviewDownloads();
        const { createFreeKickPreview } = await import('./preview');
        return () => createFreeKickPreview(preview);
      },
      FREE_KICK_PREVIEW_DELAY_MS
    );
    stopPreview = lifecycle.destroy;
    // This card is the whole post, so it is about to be seen: fetch the
    // preview's code and art as soon as the card has painted, rather than
    // after the visibility check.
    // (Safari has no requestIdleCallback.)
    const prefetch = () => lifecycle.prefetch();
    if (typeof requestIdleCallback === 'function')
      requestIdleCallback(prefetch, { timeout: 300 });
    else setTimeout(prefetch, 0);
  }
}
