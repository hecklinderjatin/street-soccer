import { startFreeKickDownloads } from './earlyAssets';
import { showLaunchError } from './ui/launchError';
import { currentPostType } from './challenge';

// The ranked Free Kick challenge uses the post creator's settings.
// Infinity posts use their own ranked entry; Practice stays unranked.
startFreeKickDownloads();
// A Tournament post shares this entry: its screens start the game per match.
if (currentPostType() === 'tournament')
  void import('./tournament/app')
    .then(({ startTournament }) => startTournament())
    .catch(showLaunchError);
else
  void import('./freekick/game')
    .then(({ createFreeKickGame }) => createFreeKickGame())
    .catch(showLaunchError);
