import { context, requestExpandedMode } from '@devvit/web/client';
import { parseTournament, timeLeft } from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { startFreeKickPreviewDownloads } from '../earlyAssets';
import { pixelLabel } from '../ui/pixelLabel';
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
  card.className = 'freekick-lobby';
  card.dataset.mode = 'tournament';
  card.innerHTML = `
    <div class="freekick-preview preview-stage" aria-hidden="true"></div>
    <header class="mobile-lobby-header"><strong class="freekick-title">STREET SOCCER</strong><div class="preview-match-summary"><strong class="mobile-time freekick-lives"></strong><span class="freekick-mode-chip">PENALTY</span></div></header>
    <div class="freekick-lobby-details mobile-lobby-details">
      <div class="preview-card-top"><div class="mobile-match-tag freekick-mode">TOURNAMENT</div></div>
      <p class="freekick-description"></p>
      <div class="preview-actions">
        <a class="freekick-challenge mobile-play" href="freekick-challenge.html">PLAY</a>
        <a class="freekick-practice mobile-casual" href="freekick-practice.html">PRACTICE</a>
      </div>
    </div>`;
  const set = (selector: string, text: string) => {
    const node = card.querySelector<HTMLElement>(selector);
    if (node) pixelLabel(node, text);
    return node;
  };
  set('.freekick-title', 'STREET SOCCER');
  set(
    '.freekick-lives',
    config ? timeLeft(config.endsAt, Date.now()) : 'ENDED'
  );
  set('.freekick-mode', 'TOURNAMENT');
  const description = card.querySelector('.freekick-description');
  if (description)
    description.textContent = `Penalty shootouts against real players: ${T.kicksEach} kicks each, then sudden death. Most wins takes it.`;
  for (const [selector, text, entry] of [
    ['.freekick-challenge', 'PLAY TOURNAMENT', 'freekick-challenge'],
    ['.freekick-practice', 'PRACTICE', 'freekick-practice'],
  ] as const) {
    set(selector, text)?.addEventListener('click', (event) => {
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
