import { journeyAppReady } from '../journeys';
import { playReady } from '../playMetrics';
import Phaser from 'phaser';
import { context, exitExpandedMode } from '@devvit/web/client';
import { customChaosConfig, type CustomState } from '../../shared/custom';
import { customScreen } from '../ui/customScreen';
import {
  loadCustomState,
  openCustomGame,
  saveCustomState,
  takeCustomLaunch,
} from '../ui/customLaunch';

// The Custom game screen on the match page. Match and Chaos play here;
// Free kick opens the Free Kick page (ui/customLaunch.ts).
export class CasualScene extends Phaser.Scene {
  constructor() {
    super('Casual');
  }

  create() {
    let state = loadCustomState();
    const start = (custom: CustomState) => {
      saveCustomState(custom);
      if (this.registry.get('casualHelpShown') !== true) {
        this.registry.set('helpAtStart', true);
        this.registry.set('casualHelpShown', true);
      }
      this.scene.start(
        'Match',
        custom.tab === 'chaos' ? customChaosConfig(custom) : custom.match
      );
    };
    // Play pressed for a match on the Free Kick page: start it now.
    const launch = takeCustomLaunch(['match', 'chaos']);
    if (launch) {
      journeyAppReady();
      playReady('casual');
      start({ ...state, tab: launch });
      return;
    }
    const screen = customScreen(state, {
      change: (next) => {
        state = next;
        saveCustomState(state);
      },
      play: (custom, event) => {
        if (custom.tab === 'freekick') openCustomGame(custom, event);
        else start(custom);
      },
      back: (event) => {
        if (context?.postId) exitExpandedMode(event);
        else this.scene.start('Menu');
      },
    });
    document.body.append(screen.element);
    journeyAppReady();
    playReady('casual');
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      screen.element.remove()
    );
  }
}
