import { context, requestExpandedMode } from '@devvit/web/client';
import { parseTournament, timeLeft } from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { startFreeKickPreviewDownloads } from '../earlyAssets';
import { previewBrand } from '../ui/postPreview';
import { watchVisiblePreview } from '../ui/visiblePreview';
import { tournamentBoardList } from './board';

// A Tournament post's feed card, with the Free Kick card's look: the live
// penalty preview, the time left, Play, Practice and the leaderboard.
export function showTournamentLobby() {
  const host = document.getElementById('game');
  if (!host) return;
  host.classList.add('freekick-post');
  const config = parseTournament(context?.postData);
  const card = document.createElement('section');
  card.className = 'freekick-lobby post-preview';
  card.dataset.mode = 'tournament';
  card.innerHTML = `
    <div class="freekick-preview preview-stage" aria-hidden="true"></div>
    ${previewBrand}
    <div class="freekick-lobby-details mobile-lobby-details post-details">
      <div class="post-category">TOURNAMENT</div>
      <h1 class="post-title">Penalty Tournament</h1>
      <p class="post-settings">${config ? timeLeft(config.endsAt, Date.now()) : 'Ended'} · ${T.kicksEach} penalties each</p>
      <div class="post-actions">
        <a class="freekick-challenge mobile-play" href="freekick-challenge.html">Play Tournament</a>
        <a class="freekick-practice" href="freekick-practice.html">Practice</a>
      </div>
    </div>`;
  for (const [selector, entry] of [
    ['.freekick-challenge', 'freekick-challenge'],
    ['.freekick-practice', 'freekick-practice'],
  ] as const) {
    card.querySelector(selector)?.addEventListener('click', (event) => {
      if (!context?.postId || !(event instanceof MouseEvent)) return;
      event.preventDefault();
      requestExpandedMode(event, entry);
    });
  }
  const board = tournamentBoardList(3);
  card.querySelector('.freekick-lobby-details')?.append(board.root);
  void board.refresh();
  host.replaceChildren(card);
  const preview = card.querySelector<HTMLElement>('.freekick-preview');
  if (preview)
    watchVisiblePreview(preview, async () => {
      startFreeKickPreviewDownloads();
      const { createFreeKickPreview } = await import('../freekick/preview');
      return () => createFreeKickPreview(preview);
    });
}
