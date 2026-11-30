import { TOURNAMENT as T } from '../../shared/tuning';

// A single heartbeat follows the visitor from the lobby into their match.
// Hidden/closed pages stop renewing it; the server drops them after 15 s.
export function watchTournamentPlayers(
  changed: (players: number | null) => void
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let busy = false;
  let paused = false;
  let stopped = false;
  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const tick = async () => {
    if (stopped || paused || busy) return;
    clear();
    busy = true;
    try {
      if (!document.hidden) {
        const response = await fetch('/api/tournament/presence', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
        });
        const body: unknown = await response.json();
        const players: unknown =
          body && typeof body === 'object'
            ? Reflect.get(body, 'players')
            : null;
        if (
          !response.ok ||
          typeof players !== 'number' ||
          !Number.isInteger(players) ||
          players < 0
        )
          throw new Error('Invalid count');
        if (!stopped) changed(players);
      }
    } catch {
      if (!stopped) changed(null);
    } finally {
      busy = false;
      if (!stopped && !paused)
        timer = setTimeout(() => void tick(), T.presencePollMs);
    }
  };
  const visible = () => {
    if (!document.hidden) void tick();
  };
  const hide = () => {
    paused = true;
    clear();
  };
  const show = () => {
    paused = false;
    void tick();
  };
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  void tick();
  return () => {
    stopped = true;
    clear();
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
  };
}
