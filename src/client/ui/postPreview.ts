export const previewBrand = '<header class="post-brand">Street Soccer</header>';
export const gamesPlayed =
  '<span class="post-count"><strong class="preview-games" aria-label="Games played">—</strong> <span class="games-unit">games played</span></span>';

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
