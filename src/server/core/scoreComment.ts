import { chaosLabel } from '../../shared/chaos';
import {
  DAILY_LABEL,
  resultLabel,
  survivalRange,
} from '../../shared/dailyMode';
import type { MatchStats } from '../../shared/api';
import { DIFFICULTY_LABEL, type MatchConfig } from '../../shared/types';

// The comment a player posts from the result screen (POST MY SCORE): their
// own words, then, if they chose to share it, a line with the score and
// the match stats.

export const COMMENT_MAX = 1000; // characters of the player's own text

const outcome = (s: MatchStats) =>
  s.dailyMode
    ? s.cleared
      ? 'Cleared'
      : 'Failed'
    : s.goalsFor > s.goalsAgainst
      ? 'Won'
      : s.goalsFor < s.goalsAgainst
        ? 'Lost'
        : 'Drew';

const capital = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function statsLine(stats: MatchStats, config: MatchConfig | null) {
  // Solo: no teams, AI, passes or tackles to report.
  if (stats.dailyMode === 'target')
    return `⚽ **${DAILY_LABEL.target} · ${resultLabel(stats)}**`;
  const teams = config ? `${config.home.name} vs ${config.away.name}, ` : '';
  return (
    `⚽ **${outcome(stats)} ${stats.dailyMode ? `${DAILY_LABEL[stats.dailyMode]} · ${resultLabel(stats)}` : `${stats.goalsFor}-${stats.goalsAgainst}`}** ` +
    `(${teams}${stats.dailyMode === 'survival' ? survivalRange(config ?? stats) : capital(DIFFICULTY_LABEL[stats.difficulty])} AI) · ` +
    `${config?.dailyMode === 'chaos' ? `${chaosLabel(config)} · ` : ''}Shots ${stats.shots} · Passes ${stats.passes} · Tackles won ${stats.tacklesWon}`
  );
}

// The comment body, or why there is nothing to post. `byline` names the
// player when the app account posts for them.
export function scoreComment(
  comment: string,
  includeStats: boolean,
  stats: MatchStats,
  config: MatchConfig | null,
  byline?: string
): string {
  const parts = [
    byline ? `**u/${byline}:**` : '',
    comment.trim(),
    includeStats ? statsLine(stats, config) : '',
  ].filter((part) => part !== '');
  return parts.join('\n\n');
}
