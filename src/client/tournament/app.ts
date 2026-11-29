import { parseTournament, timeLeft } from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { context } from '@devvit/web/client';
import { casualButton, casualScreen } from '../ui/casualScreen';
import { pixelLabel } from '../ui/pixelLabel';
import { createFreeKickGame } from '../freekick/game';
import { tournamentBoardList } from './board';
import { TournamentLink, tournamentRequest } from './link';

// The result card waits for the game to show the deciding kicks, but never
// longer than this.
const LAST_KICKS_MS = 15_000;

// The Tournament's own screens around the game: home with the leaderboard,
// searching, Ready, and the result.
export function startTournament() {
  const config = parseTournament(context?.postData);
  document.getElementById('boot-loading')?.remove();
  let screen: ReturnType<typeof casualScreen> | null = null;

  const open = (title: string, subtitle: string) => {
    screen?.destroy();
    screen = casualScreen(title, subtitle, false, { fitToViewport: true });
    screen.element.classList.add('results-screen', 'tour-screen');
    screen.panel.classList.add('results-panel', 'tour-panel');
    return screen.panel;
  };
  const note = (panel: HTMLElement, text = '') => {
    const line = document.createElement('p');
    line.className = 'tour-note';
    line.setAttribute('role', 'status');
    line.textContent = text;
    panel.append(line);
    return line;
  };

  const addBoard = (panel: HTMLElement) => {
    const board = tournamentBoardList(10);
    panel.append(board.root);
    void board.refresh();
  };

  function home(message = '') {
    const panel = open(
      'PENALTY TOURNAMENT',
      config
        ? `${timeLeft(config.endsAt, Date.now())} · ${T.kicksEach} KICKS EACH, THEN SUDDEN DEATH`
        : 'This post has no tournament.'
    );
    addBoard(panel);
    const status = note(
      panel,
      message ||
        `Play real players. Most wins takes the tournament. Your first ${T.dailyMatches} matches each day count, with one win a day over the same player.`
    );
    if (!config) return;
    const play = casualButton('FIND MATCH', () => void search(status));
    panel.append(play);
  }

  async function search(status: HTMLElement) {
    status.textContent = 'Looking for an opponent...';
    let panel: HTMLElement | null = null;
    let line = status;
    let cancelled = false;
    while (!cancelled) {
      try {
        const response = await tournamentRequest({ action: 'find' });
        if (cancelled) return;
        if (response.state === 'closed')
          return home('The tournament is closed to new matches.');
        if (response.state === 'match')
          return match(new TournamentLink(response.match));
        if (!panel) {
          panel = open(
            'SEARCHING',
            'You join the next player who taps Find Match.'
          );
          line = note(panel, 'Waiting for an opponent...');
          panel.append(
            casualButton(
              'CANCEL',
              () => {
                cancelled = true;
                void tournamentRequest({ action: 'cancel' }).catch(() => {});
                home();
              },
              true
            )
          );
        } else line.textContent = 'Waiting for an opponent...';
      } catch (error) {
        line.textContent =
          error instanceof Error ? error.message : 'Trying again...';
        // Nothing to cancel yet: stay on the home screen.
        if (!panel) return;
      }
      await new Promise((resolve) => setTimeout(resolve, T.pollMs));
    }
  }

  function match(link: TournamentLink) {
    let game: ReturnType<typeof createFreeKickGame> | null = null;
    const panel = open('OPPONENT FOUND', `YOU VS u/${link.view.opponent}`);
    const status = note(panel, 'Loading the pitch...');
    const ready = casualButton('LOADING...', () => {
      link.ready();
      ready.disabled = true;
      pixelLabel(ready, 'WAITING...');
    });
    ready.disabled = true;
    panel.append(
      ready,
      casualButton(
        'LEAVE',
        () => {
          link.leave();
          ready.disabled = true;
        },
        true
      )
    );
    let started = false;
    let ended = false;
    let armed = false;
    link.onChange = () => {
      const v = link.view;
      if (v.status === 'done' || v.status === 'void') {
        if (ended) return;
        ended = true;
        let shown = false;
        const showResult = () => {
          if (shown) return;
          shown = true;
          link.stop();
          // (Not from inside the game's own frame.)
          setTimeout(() => {
            game?.destroy(true);
            document.getElementById('freekick')?.replaceChildren();
            result(link);
          }, 0);
        };
        if (started && v.status === 'done' && v.reason === 'score') {
          link.onWatched = showResult;
          setTimeout(showResult, LAST_KICKS_MS);
        } else showResult();
        return;
      }
      if (v.status !== 'ready') {
        if (!started) {
          started = true;
          screen?.destroy();
          screen = null;
        }
        return;
      }
      if (link.loaded && !v.youReady && !armed) {
        armed = true;
        ready.disabled = false;
        pixelLabel(ready, 'READY');
      }
      status.textContent = link.offline
        ? 'Reconnecting...'
        : v.youReady
          ? `Waiting for u/${v.opponent}... ${v.secondsLeft}s`
          : `${v.theyReady ? 'They are ready. ' : ''}Press Ready within ${v.secondsLeft}s.`;
    };
    // The game loads behind this screen, so Ready means ready to play.
    game = createFreeKickGame(false, 1, null, null, link);
  }

  function result(link: TournamentLink) {
    const v = link.view;
    const title =
      v.status === 'void'
        ? 'MATCH CANCELLED'
        : v.won
          ? 'YOU WIN!'
          : 'YOU LOSE';
    const panel = open(
      title,
      v.status === 'void'
        ? 'No points for either player.'
        : `${v.score.goals} - ${v.score.conceded} VS u/${v.opponent}${v.reason === 'away' ? (v.won ? ' · THEY LEFT' : ' · YOU LEFT') : ''}`
    );
    addBoard(panel);
    note(
      panel,
      v.status === 'void'
        ? ''
        : link.counted === false
          ? "This match didn't count: daily limit, or you already beat this player today."
          : link.counted
            ? 'This match counts in the tournament.'
            : ''
    );
    panel.append(casualButton('PLAY AGAIN', () => home()));
  }

  home();
}
