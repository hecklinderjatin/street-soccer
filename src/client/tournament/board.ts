import type { TournamentBoard, TournamentLeader } from '../../shared/tournament';

const row = (leader: TournamentLeader) => {
  const li = document.createElement('li');
  const name = document.createElement('span');
  name.textContent = `${leader.rank}. u/${leader.username}`;
  const score = document.createElement('strong');
  score.textContent = `${leader.wins} ${leader.wins === 1 ? 'win' : 'wins'} / ${leader.played}`;
  li.append(name, score);
  return li;
};

// The tournament's one leaderboard: the feed card and the match screens.
export function tournamentBoardList(limit: number) {
  const root = document.createElement('section');
  root.className = 'tour-board';
  root.innerHTML =
    '<h2>LEADERBOARD</h2><p role="status">Loading...</p><ol></ol><p class="tour-me"></p>';
  const status = root.querySelector('p');
  const list = root.querySelector('ol');
  const mine = root.querySelector('.tour-me');
  async function refresh() {
    try {
      const response = await fetch('/api/tournament/board', {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Leaderboard unavailable');
      const board: TournamentBoard = await response.json();
      list?.replaceChildren(...board.top.slice(0, limit).map(row));
      if (status)
        status.textContent = board.top.length
          ? ''
          : 'No matches yet. Play the first!';
      if (mine)
        mine.textContent = board.me
          ? `You: #${board.me.rank} with ${board.me.wins} ${board.me.wins === 1 ? 'win' : 'wins'}`
          : '';
    } catch {
      if (status) status.textContent = 'Leaderboard unavailable';
    }
  }
  return { root, refresh };
}
