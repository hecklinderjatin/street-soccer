import { context, exitExpandedMode } from '@devvit/web/client';
import { currentPostType, useCustomFreeKick } from './challenge';
import { customFreeKickConfig, type CustomState } from '../shared/custom';
import { startFreeKickDownloads } from './earlyAssets';
import { customScreen } from './ui/customScreen';
import {
  loadCustomState,
  openCustomGame,
  saveCustomState,
  takeCustomLaunch,
} from './ui/customLaunch';
import { showLaunchError } from './ui/launchError';

// The Free Kick post's Custom game (it replaced Practice): the Custom game
// screen, opened on its Free kick tab. Free kick runs play here with the
// player's settings, unranked; Match and Chaos open the match page.
startFreeKickDownloads();
const host = document.getElementById('freekick');
const loader = document.getElementById('boot-loading');
if (loader) loader.style.display = 'none';

function play(state: CustomState) {
  saveCustomState(state);
  useCustomFreeKick(customFreeKickConfig(state));
  if (loader) loader.style.display = '';
  return import('./freekick/game').then(({ createFreeKickGame }) =>
    createFreeKickGame(false, 1, null, null, null, true)
  );
}

if (host) {
  const saved = loadCustomState();
  if (takeCustomLaunch(['freekick'])) {
    void play({ ...saved, tab: 'freekick' }).catch(showLaunchError);
  } else {
    // (A Tournament post's Custom game opens on penalties.)
    let state: CustomState = {
      ...saved,
      tab: 'freekick',
      freeKick:
        currentPostType() === 'tournament'
          ? { ...saved.freeKick, pick: 'penalty' }
          : saved.freeKick,
    };
    const screen = customScreen(state, {
      change: (next) => {
        state = next;
        saveCustomState(state);
      },
      play: (custom, event) => {
        if (custom.tab !== 'freekick') {
          openCustomGame(custom, event);
          return;
        }
        screen.element.remove();
        void play(custom).catch(showLaunchError);
      },
      back: (event) => {
        if (context?.postId) exitExpandedMode(event);
        else history.back();
      },
    });
    document.body.append(screen.element);
    screen.focus();
  }
}
