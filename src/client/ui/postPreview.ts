export const previewBrand = '<header class="post-brand">Street Soccer</header>';
export const gamesPlayed =
  '<span class="post-count"><strong class="preview-games" aria-label="Games played">—</strong> <span class="games-unit">games played</span></span>';

export type PostStat = [label: string, value: string];

// The Custom game button (a row under Play): a gear, its name and the three
// game types it opens.
export function customGameButton(button: HTMLElement) {
  button.classList.add('post-custom');
  button.innerHTML = `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" shape-rendering="crispEdges"><path fill="#f5b82e" d="M1 2h6v2H1zM9 2h2v2H9zM7 1h2v4H7zM1 8h2v2H1zM5 8h6v2H5zM3 7h2v4H3z"/></svg><span class="post-custom-text"><span>Custom game</span><small>Match · Chaos · Free kick</small></span><svg aria-hidden="true" width="9" height="15" viewBox="0 0 3 5" shape-rendering="crispEdges"><path fill="currentColor" d="M0 0h1v1H0zM1 1h1v1H1zM2 2h1v1H2zM1 3h1v1H1zM0 4h1v1H0z"/></svg>`;
  button.setAttribute('aria-label', 'Custom game: match, chaos or free kick');
}

// The match settings as scoreboard boxes.
export function postStats(stats: PostStat[]) {
  const list = document.createElement('dl');
  list.className = 'post-stats';
  list.hidden = !stats.length;
  for (const [label, value] of stats) {
    const box = document.createElement('div');
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.textContent = value;
    box.append(term, detail);
    list.append(box);
  }
  return list;
}

export function setGamesPlayed(element: HTMLElement, count: number | null) {
  const total = element.querySelector('.preview-games');
  const unit = element.querySelector('.games-unit');
  if (total) total.textContent = count === null ? '—' : count.toLocaleString();
  if (unit) unit.textContent = count === 1 ? 'game played' : 'games played';
}

export const titleCase = (label: string) =>
  label.toLowerCase().replace(/^./, (first) => first.toUpperCase());

export function postLeaderboardRow(
  rank: number,
  username: string,
  value: string
) {
  const row = document.createElement('li');
  const place = document.createElement('span');
  place.className = 'post-rank';
  place.textContent = `#${rank}`;
  const player = document.createElement('span');
  player.textContent = username;
  const score = document.createElement('strong');
  score.textContent = value;
  row.append(place, player, score);
  return row;
}
