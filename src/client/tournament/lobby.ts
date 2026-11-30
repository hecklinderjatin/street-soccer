import { context, requestExpandedMode } from '@devvit/web/client';
import { parseTournament, timeLeft } from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { startFreeKickPreviewDownloads } from '../earlyAssets';
import { customGameButton, postStats, previewBrand } from '../ui/postPreview';
import { watchVisiblePreview } from '../ui/visiblePreview';
import { tournamentBoardList } from './board';

// The post card's Friendly button opens the game page on the friendly
// screen (tournament/app.ts reads this).
const TOUR_INTENT_KEY = 'street-soccer:tour-intent';

// A Tournament post's feed card, in the post preview's look: a live penalty
// shootout behind it, the time left and points, Play, Friendly, the Custom
// game and the top three.
export function showTournamentLobby() {
  const host = document.getElementById('game');
  if (!host) return;
  host.classList.add('freekick-post');
  const config = parseTournament(context?.postData);
  const ended = !config || Date.now() >= config.endsAt;
  const card = document.createElement('section');
  card.className = 'freekick-lobby post-preview';
  card.dataset.mode = 'tournament';
  card.innerHTML = `
    <div class="freekick-preview preview-stage" aria-hidden="true"></div>
    ${previewBrand}
    <div class="freekick-lobby-details mobile-lobby-details post-details">
      <div class="post-category">Tournament${ended ? ' · ended' : ''}</div>
      <h1 class="post-title">Penalty Tournament</h1>
      <div class="post-settings"></div>
      <div class="post-actions">
        <a class="freekick-challenge mobile-play" href="freekick-challenge.html">Play Tournament</a>
        <a class="tour-friendly" href="freekick-challenge.html">Friendly</a>
        <a class="freekick-practice" href="freekick-practice.html"></a>
      </div>
    </div>`;
  card.querySelector('.post-settings')?.append(
    postStats([
      [
        'Time left',
        config
          ? timeLeft(config.endsAt, Date.now()).replace(/ LEFT$/, '')
          : 'Ended',
      ],
      ['Kicks', String(T.kicksEach)],
      ['Win', `${T.winPoints} pts`],
    ])
  );
  const practice = card.querySelector<HTMLElement>('.freekick-practice');
  if (practice) customGameButton(practice);
  if (ended) card.querySelector('.freekick-challenge')?.remove();
  for (const [selector, entry, intent] of [
    ['.freekick-challenge', 'freekick-challenge', ''],
    ['.tour-friendly', 'freekick-challenge', 'friendly'],
    ['.freekick-practice', 'freekick-practice', ''],
  ] as const) {
    card.querySelector(selector)?.addEventListener('click', (event) => {
      if (intent)
        try {
          localStorage.setItem(TOUR_INTENT_KEY, `${intent}:${Date.now()}`);
        } catch {
          /* The page then opens on its home screen. */
        }
      if (!context?.postId || !(event instanceof MouseEvent)) return;
      event.preventDefault();
      requestExpandedMode(event, entry);
    });
  }
  const board = tournamentBoardList(3);
  card.querySelector('.post-actions')?.after(board.root);
  void board.refresh();
  host.replaceChildren(card);
  // A feed card can stay open across the deadline. Remove ranked entry
  // then too, including after a background tab resumes.
  if (!ended && config) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const updateExpiry = () => {
      clearTimeout(timer);
      if (!card.isConnected) {
        document.removeEventListener('visibilitychange', updateExpiry);
        return;
      }
      const remaining = config.endsAt - Date.now();
      if (remaining > 0) {
        timer = setTimeout(updateExpiry, Math.min(remaining, 2_147_483_647));
        return;
      }
      card.querySelector('.freekick-challenge')?.remove();
      const category = card.querySelector('.post-category');
      if (category) category.textContent = 'Tournament · ended';
      card.querySelector('.post-settings')?.replaceChildren(
        postStats([
          ['Time left', 'Ended'],
          ['Kicks', String(T.kicksEach)],
          ['Win', `${T.winPoints} pts`],
        ])
      );
      document.removeEventListener('visibilitychange', updateExpiry);
    };
    document.addEventListener('visibilitychange', updateExpiry);
    updateExpiry();
  }
  const preview = card.querySelector<HTMLElement>('.freekick-preview');
  if (preview)
    watchVisiblePreview(preview, async () => {
      startFreeKickPreviewDownloads();
      const { createFreeKickPreview } = await import('../freekick/preview');
      return () => createFreeKickPreview(preview);
    });
}
