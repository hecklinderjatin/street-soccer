import type {
  TournamentBoard,
  TournamentLeader,
} from '../../shared/tournament';

const row = (leader: TournamentLeader, me: boolean) => {
  const li = document.createElement('li');
  li.toggleAttribute('data-me', me);
  const rank = document.createElement('b');
  rank.textContent = String(leader.rank);
  const name = document.createElement('span');
  name.textContent = `u/${leader.username}`;
  const record = document.createElement('small');
  record.textContent = `${leader.wins}W ${leader.played - leader.wins}L`;
  const points = document.createElement('strong');
  points.textContent = `${leader.points} pts`;
  li.append(rank, name, record, points);
  return li;
};

// The tournament's one leaderboard: the feed card and the match screens.
// Ranked by points (a win 3, a finished loss 1), then wins.
export function tournamentBoardList(limit: number) {
  const root = document.createElement('section');
  root.className = 'tour-board';
  root.innerHTML =
    '<h2>Leaderboard</h2><p role="status">Loading...</p><ol></ol><p class="tour-me"></p>';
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
      list?.replaceChildren(
        ...board.top
          .slice(0, limit)
          .map((leader) => row(leader, leader.username === board.me?.username))
      );
      if (status)
        status.textContent = board.top.length
          ? ''
          : 'No matches yet. Play the first!';
      if (mine)
        mine.textContent =
          board.me && board.me.rank > limit
            ? `You: #${board.me.rank} · ${board.me.points} pts`
            : '';
    } catch {
      if (status) status.textContent = 'Leaderboard unavailable';
    }
  }
  return { root, refresh };
}
