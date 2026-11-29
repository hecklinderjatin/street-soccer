import { watchVisiblePreview } from '../ui/visiblePreview';
import { startFreeKickPreviewDownloads } from '../earlyAssets';
import { context, requestExpandedMode } from '@devvit/web/client';
import {
  gamesPlayed,
  previewBrand,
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

// The shared Playground kick offers Play and Create. Other Free Kick posts also offer Practice.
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
  const lives = `${fk.lives} ${fk.lives === 1 ? 'life' : 'lives'}`;
  const difficulty = titleCase(
    DIFFICULTY_LABEL[custom?.difficulty ?? fk.difficulty]
  );
  const settings = custom
    ? [difficulty, `${custom.distanceM} m`, '1 goal']
    : penalty
      ? [
          difficulty,
          `${fk.goals} ${fk.goals === 1 ? 'penalty' : 'penalties'} each`,
        ]
      : infinity
        ? ['Easy to Pro', lives]
        : shrink || aim
          ? [difficulty, lives]
          : [difficulty, `${fk.distanceM} m`, `${fk.goals} goals`, lives];
  const card = document.createElement('section');
  card.className = 'freekick-lobby post-preview';
  card.dataset.mode = mode;
  card.innerHTML = `
    <div class="freekick-preview preview-stage" aria-hidden="true"></div>
    ${previewBrand}
    <div class="freekick-lobby-details mobile-lobby-details post-details">
      <div class="post-category">FREE KICK</div>
      <h1 class="post-title freekick-tagline">${penalty ? 'Penalty Shootout' : titleCase(mode)}</h1>
      <p class="post-settings"></p>
      <div class="post-actions">
        <a class="freekick-challenge mobile-play"></a>
        <a class="freekick-practice"></a>
        <a class="freekick-playground"></a>
      </div>
      <footer class="post-footer">${gamesPlayed}</footer>
    </div>`;
  const metadata = card.querySelector('.post-settings');
  if (metadata) metadata.textContent = settings.join(' · ');
  if (custom) card.querySelector('.freekick-practice')?.remove();
  for (const [selector, text, entry] of [
    [
      '.freekick-challenge',
      custom
        ? 'PLAY'
        : penalty
          ? 'PLAY PENALTY'
          : aim
            ? 'PLAY TARGET'
            : shrink
              ? 'PLAY SHRINK'
              : infinity
                ? 'PLAY INFINITY'
                : 'PLAY CHALLENGE',
      infinity ? 'freekick-infinity' : 'freekick-challenge',
    ],
    ['.freekick-practice', 'PRACTICE', 'freekick-practice'],
    ['.freekick-playground', 'CREATE', 'freekick-playground'],
  ]) {
    const button = card.querySelector<HTMLAnchorElement>(selector ?? '');
    if (!button || !text || !entry) continue;
    button.href = `${entry}.html`;
    button.textContent = text.split(' ').map(titleCase).join(' ');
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
