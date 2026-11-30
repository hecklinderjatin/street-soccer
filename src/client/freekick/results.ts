import { communityJoin } from '../ui/communityJoin';
import {
  canRunAsUser,
  context,
  showForm,
  requestExpandedMode,
} from '@devvit/web/client';
import { finishTime, type FreeKickStats } from '../../shared/freeKick';
import type { FreeKickChallengeConfig } from '../../shared/freeKickChallenge';
import {
  endlessFreeKick,
  infinitySkill,
  shrinkLabel,
} from '../../shared/freeKickChallenge';
import { DIFFICULTY_LABEL } from '../../shared/types';
import { casualButton, casualScreen } from '../ui/casualScreen';
import { pixelLabel } from '../ui/pixelLabel';
import type { FreeKickRecords } from './records';
import { freeKickResultsBoard } from './leaderboard';
import { showPlaygroundPrompt } from './playgroundPrompt';

// The Challenge summary reuses the normal results card. Practice has no
// terminal result screen. Both boards use the post's Challenge records.
export function freeKickResults(
  stats: FreeKickStats,
  records: FreeKickRecords,
  again: () => void,
  challenge: { won: boolean; config: FreeKickChallengeConfig },
  unranked = false, // a Custom game run: no save, board or score post
  returnToSearch?: () => void
) {
  const custom = challenge.config.mode === 'custom';
  const infinity = endlessFreeKick(challenge.config); // endless: Shrink too
  const shrink = challenge.config.mode === 'shrink';
  const penalty = challenge.config.mode === 'penalty';
  const shootoutLine = `${stats.goals} - ${stats.conceded ?? 0}`;
  const goalLine = infinity
    ? String(stats.goals)
    : `${stats.goals}/${challenge.config.goals}`;
  const screen = casualScreen(
    custom
      ? challenge.won
        ? 'SCORED!'
        : 'MISSED'
      : infinity
        ? 'RUN COMPLETE'
        : penalty
          ? challenge.won
            ? 'YOU WIN!'
            : 'YOU LOSE'
          : challenge.won
            ? 'CHALLENGE COMPLETE'
            : 'CHALLENGE FAILED',
    custom
      ? `${stats.shots} ${stats.shots === 1 ? 'ATTEMPT' : 'ATTEMPTS'} · ${challenge.config.distanceM} M · ${DIFFICULTY_LABEL[challenge.config.difficulty]}`
      : penalty
        ? `PENALTY SHOOTOUT · ${challenge.config.goals} EACH · ${DIFFICULTY_LABEL[challenge.config.difficulty]}`
        : challenge.config.mode === 'target'
          ? `${stats.goals} TARGETS HIT · ${challenge.config.lives} LIVES`
          : shrink
            ? `${stats.goals} GOALS · ${challenge.config.lives} LIVES · REACHED ${shrinkLabel(stats.goals)}`
            : infinity
              ? `${stats.goals} GOALS · ${challenge.config.lives} LIVES · REACHED ${infinitySkill(stats.goals)}`
              : `${challenge.config.goals} GOALS · ${challenge.config.lives} ${challenge.config.lives === 1 ? 'LIFE' : 'LIVES'} · ${challenge.config.distanceM} M · ${DIFFICULTY_LABEL[challenge.config.difficulty]}`,
    false,
    {
      compactBelow: 700,
      minimalBelow: 640,
      fitToViewport: true,
    }
  );
  screen.element.classList.add(
    'results-screen',
    'fk-results-screen',
    'neon-results'
  );
  screen.element.setAttribute('role', 'dialog');
  screen.panel.classList.add('results-panel');
  screen.panel.dataset.mode = unranked ? 'casual' : 'ranked';
  screen.panel.style.setProperty(
    '--outcome',
    infinity ? '#f5f7ed' : challenge.won ? 'var(--gold)' : '#ff8b9e'
  );

  const header = document.createElement('header');
  header.className = 'results-header';
  const mode = document.createElement('span');
  mode.className = 'results-mode';
  pixelLabel(mode, 'FREE KICK');
  const over = document.createElement('span');
  over.textContent = custom
    ? 'PLAYGROUND'
    : penalty
      ? 'PENALTY'
      : challenge.config.mode === 'target'
        ? 'BULLSEYE'
        : shrink
          ? 'SHRINK'
          : infinity
            ? 'INFINITY'
            : 'CHALLENGE';
  header.append(mode, over);

  const content = document.createElement('div');
  content.className = 'results-content';
  const summary = document.createElement('div');
  summary.className = 'results-summary';
  const hero = document.createElement('div');
  hero.className = 'results-hero';
  const outcome = document.createElement('div');
  outcome.className = 'fk-results-outcome';
  outcome.append(screen.heading, screen.description);

  const scoreboard = document.createElement('div');
  scoreboard.className = 'fk-results-scoreboard';
  const label = document.createElement('span');
  label.className = 'results-team-name';
  label.textContent = custom
    ? 'FINISH TIME'
    : penalty
      ? 'YOU - THEM'
      : 'POINTS';
  const points = document.createElement('strong');
  points.className = 'results-goals';
  pixelLabel(
    points,
    custom ? '—' : penalty ? shootoutLine : stats.score.toLocaleString()
  );
  scoreboard.append(points, label);
  hero.append(outcome, scoreboard);
  summary.append(hero);

  // Goals against expected goals: finishing above (+) or below (-) the
  // average kicker from the same spots.
  const xg = stats.xg / 100;
  const finishing = stats.goals - xg;
  const tiles = document.createElement('div');
  tiles.className = 'results-stats';
  const entries = penalty
    ? [
        ['SCORED', `${stats.goals}/${stats.shots}`],
        ['SAVES', String(stats.greatSaves)],
        ['CONCEDED', `${stats.conceded ?? 0}/${stats.faced ?? 0}`],
        ['BEST STREAK', String(stats.bestStreak)],
        ['TOP SPEED', `${stats.fastestGoalKmh} KM/H`],
      ]
    : [
        ['GOALS', goalLine],
        ['XG', xg.toFixed(1)],
        ['FINISHING', `${finishing >= 0 ? '+' : ''}${finishing.toFixed(1)}`],
        ['GREAT SAVES', String(stats.greatSaves)],
        ['BEST STREAK', String(stats.bestStreak)],
        ['LEVEL', String(stats.level)],
      ];
  for (const [caption, value] of entries) {
    // A challenge has no great saves (every miss costs a life).
    const tileCaption = caption === 'GREAT SAVES' ? 'SHOTS' : caption;
    const tileValue = caption === 'GREAT SAVES' ? String(stats.shots) : value;
    const item = document.createElement('div');
    const number = document.createElement('strong');
    pixelLabel(number, tileValue ?? '');
    const text = document.createElement('span');
    text.textContent = tileCaption ?? '';
    item.append(number, text);
    tiles.append(item);
  }
  const statsLabel = document.createElement('h2');
  statsLabel.className = 'fk-results-stats-label';
  statsLabel.textContent = 'RUN STATS';
  const statsSection = document.createElement('section');
  statsSection.append(statsLabel, tiles);
  summary.append(statsSection);
  content.append(summary);
  const board = unranked ? null : freeKickResultsBoard();
  if (board) content.append(board.root);

  const actions = document.createElement('div');
  actions.className = 'results-actions';
  const status = document.createElement('p');
  status.className = 'results-board-status fk-results-status';
  status.setAttribute('role', 'status');
  screen.panel.append(header, content, actions, status);

  const retry = casualButton('RETRY SAVE', () => void save(), true);
  retry.classList.add('results-retry');
  retry.hidden = true;
  const post = casualButton(
    'POST MY SCORE',
    (event) => void postScore(event),
    true
  );
  post.classList.add('results-post-score');
  post.disabled = true;
  const playAgain = casualButton('PLAY AGAIN', again);
  actions.append(playAgain);
  if (!unranked) actions.append(post);
  if (returnToSearch)
    actions.append(casualButton('BACK TO SEARCH', returnToSearch, true));
  for (const { label, entry } of returnToSearch
    ? []
    : unranked
      ? [{ label: 'CUSTOM GAME', entry: 'freekick-practice' }]
      : [
          { label: 'CUSTOM GAME', entry: 'freekick-practice' },
          { label: 'CREATE', entry: 'freekick-playground' },
        ]) {
    const link = document.createElement('a');
    link.className = 'casual-button secondary';
    if (entry === 'freekick-playground')
      link.classList.add('results-playground');
    link.href = `${entry}.html`;
    pixelLabel(link, label);
    link.addEventListener('click', (event) => {
      if (context?.postId) {
        event.preventDefault();
        requestExpandedMode(event, entry);
      }
    });
    actions.append(link);
  }
  actions.append(retry);
  let closed = false;
  let saved = false;
  let sharing = false;
  let posted = false;
  async function postScore(event: MouseEvent) {
    if (closed || sharing || posted || !saved) return;
    if (!context?.postId) {
      status.textContent = 'Score sharing is available on Reddit.';
      return;
    }
    sharing = true;
    post.disabled = true;
    try {
      if (!(await canRunAsUser(event)) || closed) return;
      const form = await showForm({
        title: 'Post my score',
        description: `Posts a public comment from u/${context.username ?? 'you'} on this post in r/${context.subredditName ?? 'this community'}. Score only: a reply in the pinned Scores comment. With your own words: a comment on the post.`,
        acceptLabel: `Post as u/${context.username ?? 'me'}`,
        fields: [
          {
            type: 'paragraph',
            name: 'comment',
            label: 'Your comment (optional)',
            helpText: 'Up to 1000 characters',
          },
          {
            type: 'boolean',
            name: 'includeStats',
            label: 'Share my score and Free Kick stats',
            defaultValue: true,
          },
        ],
      });
      if (closed || form.action !== 'SUBMITTED') return;
      const comment = form.values.comment ?? '';
      if (
        comment.trim().length > 1000 ||
        (!comment.trim() && !form.values.includeStats)
      ) {
        status.textContent =
          'Add a comment or include your score. Comments can have up to 1000 characters.';
        return;
      }
      pixelLabel(post, 'POSTING...');
      await records.post(comment, form.values.includeStats === true);
      posted = true;
      if (!closed) {
        pixelLabel(post, 'POSTED!');
        status.textContent = 'Score posted!';
      }
    } catch {
      if (!closed)
        status.textContent = 'Couldn’t post right now. Please try again.';
    } finally {
      sharing = false;
      if (!closed) {
        post.disabled = posted || !saved;
        if (!posted) pixelLabel(post, 'POST MY SCORE');
      }
    }
  }
  async function save() {
    status.textContent = 'Saving run...';
    try {
      const boards = await records.save(stats);
      const elapsed = boards?.runFinishMs ?? boards?.finish?.me?.value;
      if (custom && elapsed !== undefined && !closed)
        pixelLabel(points, finishTime(elapsed));
      if (closed) return;
      saved = true;
      if (!sharing && !posted) post.disabled = false;
      status.textContent =
        !infinity && !challenge.won
          ? penalty
            ? 'Run saved. Only wins rank on the leaderboard.'
            : 'Run saved. Only completed challenges rank on the leaderboard.'
          : custom
            ? 'Run saved. Replay to improve your finish time or goal speed.'
            : 'Run saved. Leaderboards updated.';
      retry.hidden = true;
    } catch {
      if (!closed)
        status.textContent = 'Couldn’t save right now. Please try again.';
      retry.hidden = false;
    }
    if (!closed) await board?.refresh();
  }
  const community = returnToSearch ? null : communityJoin(screen.element);
  const dismissPrompt =
    custom && challenge.won && stats.goals > 0
      ? showPlaygroundPrompt(playAgain)
      : undefined;
  if (returnToSearch)
    status.textContent = 'Practice Bot · Looking for an opponent…';
  else if (unranked) status.textContent = 'Custom game · not ranked';
  else void save();
  return {
    destroy() {
      closed = true;
      dismissPrompt?.();
      community?.destroy();
      screen.destroy();
    },
  };
}
