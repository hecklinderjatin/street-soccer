import type { Dive, Strike } from '../../shared/freeKickRules';
import type { MatchView, PlayResponse } from '../../shared/tournament';
import { TOURNAMENT as T } from '../../shared/tuning';

export async function tournamentRequest(body: unknown): Promise<PlayResponse> {
  const response = await fetch('/api/tournament/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      typeof value.error === 'string' ? value.error : 'Request failed'
    );
  return value;
}

type Send =
  | { action: 'ready' | 'leave' }
  | { action: 'shot'; round: number; strike: Strike }
  | { action: 'dive'; round: number; dive: Dive | null }
  | { action: 'watched'; round: number };

// This phone's end of one match. It checks in about once a second, faster
// while waiting (which is also how the server knows the player is still
// here), and keeps sending an action until it gets through.
// shortcut: polling, not Devvit realtime: kicks are replayed, so a second's
// delay costs nothing; move to realtime if request limits ever bite.
export class TournamentLink {
  view: MatchView;
  counted: boolean | undefined;
  offline = false; // this phone's last check-in failed
  loaded = false; // the game's art is in
  onChange: () => void = () => {};
  // The game has shown every kick of a finished match.
  onWatched: () => void = () => {};
  private queue: Send[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private stopped = false;

  constructor(view: MatchView) {
    this.view = view;
    void this.tick();
  }

  ready() {
    this.send({ action: 'ready' });
  }
  leave() {
    this.send({ action: 'leave' });
  }
  shot(round: number, strike: Strike) {
    this.send({ action: 'shot', round, strike });
  }
  dive(round: number, dive: Dive | null) {
    this.send({ action: 'dive', round, dive });
  }
  watched(round: number) {
    this.send({ action: 'watched', round });
  }

  stop() {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  private send(action: Send) {
    this.queue.push(action);
    if (!this.busy) void this.tick();
  }

  private async tick() {
    if (this.stopped || this.busy) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.busy = true;
    const next = this.queue[0];
    try {
      const response = await tournamentRequest({
        ...(next ?? { action: 'poll' }),
        id: this.view.id,
      });
      if (next) this.queue.shift();
      this.offline = false;
      if (response.state === 'match') {
        this.view = response.match;
        this.counted = response.counted;
      } else {
        // The match is gone from the server.
        this.view = { ...this.view, status: 'void', turn: 'wait' };
      }
    } catch {
      this.offline = true;
    }
    this.busy = false;
    if (this.stopped) return;
    this.onChange();
    const live = this.view.status !== 'done' && this.view.status !== 'void';
    if (live)
      this.timer = setTimeout(
        () => void this.tick(),
        this.queue.length && !this.offline
          ? 0
          : this.view.turn === 'wait' && !this.offline
            ? T.waitPollMs
            : T.pollMs
      );
  }

  // What to tell the player while it isn't their move.
  status() {
    const v = this.view;
    if (this.offline) return 'RECONNECTING...';
    if (v.awaySec !== null) return `OPPONENT AWAY: YOU WIN IN ${v.awaySec}S`;
    // (Their turn is done here, but the server hasn't answered yet.)
    if (this.queue.length || v.turn !== 'wait') return 'SENDING...';
    if (v.status === 'dive')
      return `THEY ARE SAVING YOUR SHOT  ${v.secondsLeft}S`;
    if (v.status === 'shoot') return `THEY ARE SHOOTING  ${v.secondsLeft}S`;
    if (v.status === 'replay') return 'THEY ARE WATCHING THEIR SHOT';
    return '';
  }
}
