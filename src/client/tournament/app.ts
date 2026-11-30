import {
  parseFriendlyCode,
  parseTournament,
  timeLeft,
  tournamentKickConfig,
  type MatchView,
} from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';
import { context, showToast } from '@devvit/web/client';
import { casualScreen } from '../ui/casualScreen';
import { showLaunchError } from '../ui/launchError';
import { createFreeKickGame } from '../freekick/game';
import { freeKickChallenge, useCustomFreeKick } from '../challenge';
import { tournamentBoardList } from './board';
import { TournamentLink, tournamentRequest } from './link';
import { watchTournamentPlayers } from './presence';

// The result card waits for the game to show the deciding kicks, but never
// longer than this.
const LAST_KICKS_MS = 15_000;
// The post card's Friendly button opens this page on the friendly screen
// (tournament/lobby.ts writes it).
const TOUR_INTENT_KEY = 'street-soccer:tour-intent';

function destroyGame(game: ReturnType<typeof createFreeKickGame> | null) {
  return new Promise<void>((resolve) => {
    if (!game) return resolve();
    // Phaser removes its canvas and input listeners at the end of a frame.
    game.events.once('destroy', resolve);
    game.destroy(true);
  });
}

// The Tournament's own screens around the game, in the post preview's look:
// home with the leaderboard, searching, a friendly (host a code or join one),
// the VS card with Ready, and the result.
export function startTournament() {
  const config = parseTournament(context?.postData);
  const { kicker, wall } = freeKickChallenge();
  useCustomFreeKick(tournamentKickConfig(kicker, wall));
  const me = context?.username ?? 'you';
  document.getElementById('boot-loading')?.remove();
  let screen: ReturnType<typeof casualScreen> | null = null;
  let liveCount: HTMLElement | null = null;
  let players: number | null = null;
  const updateLiveCount = () => {
    if (liveCount?.isConnected)
      liveCount.textContent =
        players === null
          ? 'Live player count unavailable'
          : `${players} ${players === 1 ? 'player' : 'players'} online`;
  };
  watchTournamentPlayers((count) => {
    players = count;
    updateLiveCount();
  });

  const open = (title: string, subtitle: string, kind = '') => {
    liveCount = null;
    screen?.destroy();
    screen = casualScreen(title, subtitle, false, { fitToViewport: true });
    screen.element.classList.add('tour-screen');
    if (kind) screen.element.dataset.kind = kind;
    screen.panel.classList.add('tour-panel');
    const tag = document.createElement('p');
    tag.className = 'tour-tag';
    tag.textContent = 'Penalty tournament';
    screen.panel.prepend(tag);
    return screen.panel;
  };
  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text = ''
  ) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (
    label: string,
    action: (event: MouseEvent) => void,
    primary = false
  ) => {
    const node = el(
      'button',
      primary ? 'tour-btn is-primary' : 'tour-btn',
      label
    );
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  const note = (panel: HTMLElement, text = '') => {
    const line = el('p', 'tour-note', text);
    line.setAttribute('role', 'status');
    panel.append(line);
    return line;
  };
  const actions = (panel: HTMLElement, ...buttons: HTMLElement[]) => {
    const row = el('div', 'tour-actions');
    row.append(...buttons);
    panel.append(row);
    return row;
  };
  const stats = (pairs: [string, string][]) => {
    const list = el('dl', 'tour-stats');
    for (const [label, value] of pairs) {
      const box = el('div', '');
      box.append(el('dd', '', value), el('dt', '', label));
      list.append(box);
    }
    return list;
  };
  const addBoard = (panel: HTMLElement, limit = 10) => {
    const board = tournamentBoardList(limit);
    panel.append(board.root);
    void board.refresh();
  };
  // You, VS, them: who is playing, in big letters.
  const versus = (opponent: string, friendly: boolean) => {
    const card = el('div', 'tour-vs');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', `You, u/${me}, against u/${opponent}`);
    const side = (label: string, name: string, them: boolean) => {
      const box = el('div', them ? 'tour-vs-side is-them' : 'tour-vs-side');
      box.append(el('span', '', label), el('strong', '', `u/${name}`));
      return box;
    };
    card.append(
      side('You', me, false),
      el('b', 'tour-vs-mark', 'VS'),
      side(friendly ? 'Your friend' : 'Opponent', opponent, true)
    );
    return card;
  };

  function home(message = '') {
    const panel = open(
      'Penalty tournament',
      config
        ? `${T.kicksEach} kicks each, then sudden death`
        : 'This post has no tournament.',
      'home'
    );
    if (config)
      panel.append(
        stats([
          [
            'Time left',
            timeLeft(config.endsAt, Date.now()).replace(/ LEFT$/, ''),
          ],
          ['Win', `${T.winPoints} pts`],
          ['Loss', `${T.lossPoints} pt`],
        ])
      );
    addBoard(panel);
    note(
      panel,
      message ||
        `Your first ${T.matchesPerOpponent} matches against each player count each day. No overall daily match limit.`
    );
    if (!config) return;
    actions(
      panel,
      button('Find match', () => void search(), true),
      button('Friendly', () => friendly())
    );
  }

  async function search() {
    const panel = open(
      'Finding a player',
      'Play the bot while we look for an opponent.',
      'search'
    );
    const lobby = panel.parentElement!;
    panel.append(el('div', 'tour-searching'));
    liveCount = el('p', 'tour-live-count');
    liveCount.setAttribute('role', 'status');
    panel.append(liveCount);
    updateLiveCount();
    const line = note(panel, 'Looking for an opponent...');
    let cancelled = false;
    let bot: ReturnType<typeof createFreeKickGame> | null = null;
    let disposing = Promise.resolve();
    const stopPractice = () => {
      if (bot) {
        disposing = destroyGame(bot);
        bot = null;
      }
      return disposing;
    };
    const returnToSearch = (message = 'Waiting for an opponent...') => {
      if (cancelled || !lobby.isConnected) return;
      lobby.hidden = false;
      line.textContent = message;
      void stopPractice().then(() => {
        if (!cancelled && lobby.isConnected) practice.disabled = false;
      });
    };
    const practice = button(
      'Practice Bot',
      () => {
        practice.disabled = true;
        line.textContent = 'Loading the practice pitch...';
        try {
          bot = createFreeKickGame(false, 1, null, null, null, false, {
            ready: () => {
              if (!cancelled && lobby.isConnected) lobby.hidden = true;
            },
            exit: () => returnToSearch(),
            loadFailed: () =>
              returnToSearch('Couldn’t load Practice Bot. Try again.'),
          });
        } catch {
          returnToSearch('Couldn’t load Practice Bot. Try again.');
        }
      },
      true
    );
    const cancel = button('Cancel', () => {
      cancelled = true;
      practice.disabled = true;
      cancel.disabled = true;
      line.textContent = 'Cancelling...';
    });
    actions(panel, practice, cancel);
    while (!cancelled) {
      try {
        const response = await tournamentRequest({ action: 'find' });
        if (cancelled) {
          if (response.state === 'match')
            await tournamentRequest({ action: 'leave', id: response.match.id });
          break;
        }
        if (response.state === 'closed') {
          await stopPractice();
          return home('The tournament is closed to new matches.');
        }
        if (response.state === 'match') {
          const fromPractice = lobby.hidden === true;
          return match(
            new TournamentLink(response.match),
            stopPractice(),
            fromPractice
          );
        }
      } catch (error) {
        if (!cancelled)
          line.textContent =
            error instanceof Error ? error.message : 'Trying again...';
      }
      if (!cancelled)
        await new Promise((resolve) => setTimeout(resolve, T.pollMs));
    }
    await Promise.all([
      stopPractice(),
      tournamentRequest({ action: 'cancel' }).catch(() => {}),
    ]);
    home();
  }

  // A friendly: host one (a code to share) or join a friend's.
  function friendly(message = '') {
    const panel = open(
      'Friendly match',
      'Play a friend. Friendlies never count on the leaderboard.',
      'friendly'
    );
    const form = el('form', 'tour-join');
    const label = el('label', 'tour-label', 'Got a code from a friend?');
    label.htmlFor = 'tour-code';
    const input = el('input', 'tour-code-input');
    input.id = 'tour-code';
    input.maxLength = T.friendlyCodeLength;
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
    input.placeholder = 'CODE';
    const join = el('button', 'tour-btn is-primary', 'Join');
    join.type = 'submit';
    const row = el('div', 'tour-join-row');
    row.append(input, join);
    form.append(label, row);
    const status = note(panel, message);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const code = parseFriendlyCode(input.value);
      if (!code) {
        status.textContent = `Enter the ${T.friendlyCodeLength}-character code.`;
        input.focus();
        return;
      }
      join.disabled = true;
      status.textContent = 'Joining...';
      void tournamentRequest({ action: 'friend-join', code })
        .then((response) => {
          if (response.state === 'match')
            match(new TournamentLink(response.match));
          else status.textContent = 'That code is wrong or has expired.';
        })
        .catch((error: unknown) => {
          status.textContent =
            error instanceof Error ? error.message : 'Could not join.';
        })
        .finally(() => (join.disabled = false));
    });
    panel.insertBefore(form, status);
    panel.insertBefore(el('p', 'tour-or', 'or'), status);
    actions(
      panel,
      button('Invite a friend', () => void host(), true),
      button('Back', () => home())
    );
  }

  async function host() {
    let response;
    try {
      response = await tournamentRequest({ action: 'friend-host' });
    } catch (error) {
      return friendly(
        error instanceof Error ? error.message : 'Could not make a code.'
      );
    }
    if (response.state !== 'friend') return friendly('Could not make a code.');
    const code = response.code;
    const panel = open(
      'Invite a friend',
      'Send them this code. They open this post, tap Friendly and enter it.',
      'host'
    );
    const box = el('div', 'tour-code');
    box.setAttribute('aria-label', `Code ${[...code].join(' ')}`);
    for (const char of code) box.append(el('span', '', char));
    panel.append(box);
    const line = note(panel, 'Waiting for your friend...');
    let cancelled = false;
    actions(
      panel,
      button('Copy invite', () => void copyInvite(code), true),
      button('Cancel', () => {
        cancelled = true;
        void tournamentRequest({ action: 'friend-cancel', code }).catch(
          () => {}
        );
        friendly();
      })
    );
    const until = Date.now() + T.friendlyCodeSec * 1000;
    while (!cancelled) {
      await new Promise((resolve) => setTimeout(resolve, T.pollMs));
      if (cancelled) return;
      try {
        const next = await tournamentRequest({ action: 'friend-wait', code });
        if (cancelled) return;
        if (next.state === 'match')
          return match(new TournamentLink(next.match));
        if (next.state !== 'friend' || Date.now() > until)
          return friendly('That code expired. Make a new one.');
        const minutes = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
        line.textContent = `Waiting for your friend... code lasts ${minutes} min`;
      } catch {
        line.textContent = 'Reconnecting...';
      }
    }
  }

  async function copyInvite(code: string) {
    const post = context?.postId?.replace(/^t3_/, '');
    const link =
      post && context?.subredditName
        ? `https://www.reddit.com/r/${context.subredditName}/comments/${post}/`
        : 'the Street Soccer tournament post';
    const text = `Play me in a Street Soccer penalty shootout! Open ${link} , tap Play Tournament, then Friendly, and enter code ${code}.`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Invite copied. Paste it to your friend.');
    } catch {
      showToast(`Your code is ${code}`);
    }
  }

  function match(
    link: TournamentLink,
    practiceStopped = Promise.resolve(),
    fromPractice = false
  ) {
    let game: ReturnType<typeof createFreeKickGame> | null = null;
    const v0 = link.view;
    const panel = open(
      v0.friendly ? 'Friendly found' : 'Match found',
      v0.friendly ? 'Not ranked' : 'Ranked match',
      'versus'
    );
    const prompt = panel.parentElement!;
    prompt.setAttribute('role', 'dialog');
    prompt.setAttribute('aria-modal', 'true');
    const heading = panel.querySelector('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    if (fromPractice) prompt.classList.add('tour-practice-handoff');
    panel.append(versus(v0.opponent, v0.friendly));
    const status = note(panel, 'Loading the pitch...');
    const ready = button(
      'Loading...',
      () => {
        link.ready();
        ready.disabled = true;
        ready.textContent = 'Waiting...';
      },
      true
    );
    ready.disabled = true;
    const leave = button('Leave', () => {
      link.leave();
      ready.disabled = true;
    });
    actions(panel, ready, leave);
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
            void destroyGame(game).then(() => result(link.view, link.counted));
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
        ready.textContent = 'Ready';
      }
      status.textContent = link.offline
        ? 'Reconnecting...'
        : v.youReady
          ? `Waiting for u/${v.opponent}... ${v.secondsLeft}s`
          : `${v.theyReady ? `u/${v.opponent} is ready. ` : ''}Press Ready within ${v.secondsLeft}s.`;
    };
    // The game loads behind this screen, so Ready means ready to play.
    void practiceStopped
      .then(() => {
        if (!ended) game = createFreeKickGame(false, 1, null, null, link);
      })
      .catch((error: unknown) => {
        link.leave();
        showLaunchError(error);
      });
  }

  function result(v: MatchView, counted: boolean | undefined) {
    const won = v.status === 'done' && v.won === true;
    const panel = open(
      v.status === 'void' ? 'Match cancelled' : won ? 'You win!' : 'You lose',
      v.status === 'void'
        ? 'No points for either player.'
        : `${v.score.goals} – ${v.score.conceded} against u/${v.opponent}${v.reason === 'away' ? (v.won ? ' · they left' : ' · you left') : ''}`,
      v.status === 'void' ? 'void' : won ? 'won' : 'lost'
    );
    if (v.status !== 'void') {
      const points = won ? T.winPoints : v.reason === 'away' ? 0 : T.lossPoints;
      panel.append(
        el(
          'p',
          'tour-points',
          v.friendly
            ? 'Friendly · not ranked'
            : counted === false
              ? 'Not counted'
              : counted
                ? `+${points} ${points === 1 ? 'point' : 'points'}`
                : ''
        )
      );
      if (!v.friendly && counted === false)
        note(
          panel,
          `Up to ${T.matchesPerOpponent} matches against each player count per day. There is no overall daily match limit.`
        );
    }
    if (!v.friendly) addBoard(panel, 5);
    actions(
      panel,
      button(
        v.friendly ? 'New friendly' : 'Play again',
        () => (v.friendly ? friendly() : home()),
        true
      ),
      button('Home', () => home())
    );
  }

  // The post card's Friendly button lands here (shortly before).
  let intent = '';
  try {
    intent = localStorage.getItem(TOUR_INTENT_KEY) ?? '';
    localStorage.removeItem(TOUR_INTENT_KEY);
  } catch {
    /* Optional. */
  }
  if (
    intent.startsWith('friendly:') &&
    Date.now() - Number(intent.slice(9)) < 60_000
  )
    friendly();
  else home();
}
