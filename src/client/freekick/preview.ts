import Phaser from 'phaser';
import { context } from '@devvit/web/client';
import { BALL, FREE_KICK as FK } from '../../shared/tuning';
import { createBallTexture } from '../art/ballArt';
import { queueAssets } from '../art/gameAssets';
import {
  FREE_KICK_GROUND_ASSET,
  freeKickPreviewAssets,
  type Asset,
} from '../art/assetList';
import { registerPlayerAtlases } from '../art/playerArt';
import { previewAtlasFrames } from '../art/playerSheets';
import { startingConfig, freeKickChallenge } from '../challenge';
import { releaseEarlyDownloads, withEarlyDownloads } from '../earlyAssets';
import { endlessFreeKick } from '../../shared/freeKickChallenge';
import { parseTournament, tournamentKickConfig } from '../../shared/tournament';
import { botDive } from './penalty';
import { PAL } from '../ui/palette';
import { KickCamera } from './KickCamera';
import { kickerFrame, runupShares } from './kickerFrames';
import { Stage } from './Stage';
import {
  GOAL_X,
  GOAL_Y,
  STEP,
  ballContact,
  levelFor,
  postKick,
  makeKick,
  powerBand,
  startPlay,
  stepPlay,
  type KickPlay,
  type Strike,
} from './rules';

// The actual court, players and physics, with no player session, audio,
// scores, metrics or controls. Preview attempts never become played games.
class FreeKickPreviewScene extends Phaser.Scene {
  private readonly cam = new KickCamera();
  private stage: Stage | null = null;
  private setup = makeKick(levelFor(0), Math.random);
  private play: KickPlay | null = null;
  private strike!: Strike;
  private clock = 0;
  private acc = 0;
  private attempt = 0;
  private nextAt = 0;
  private resultAt: number | null = null;

  constructor(private readonly visibleRatio: () => number) {
    super('FreeKickPreview');
  }

  create() {
    this.scale.on(Phaser.Scale.Events.RESIZE, this.frame, this);
    this.game.events.on('preview-layout', this.frame, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.frame, this);
      this.game.events.off('preview-layout', this.frame, this);
    });
    const config = startingConfig();
    const court = [FREE_KICK_GROUND_ASSET];
    const cast = freeKickPreviewAssets(config).filter(
      (asset) => asset.key !== FREE_KICK_GROUND_ASSET.key
    );
    // The court first (its baked ground is one small image), then the
    // players and the ball as soon as their art is in.
    void this.fetchArt(court)
      .then(() => {
        if (!this.sys.isActive()) return;
        // Paints whatever is not loaded (the ground only if its download
        // failed).
        this.stage = new Stage(this);
        this.nextKick();
        // The court is drawn from this frame on: show the canvas over the
        // card's CSS poster (lobby.css).
        this.events.once(Phaser.Scenes.Events.POST_UPDATE, () =>
          this.game.events.emit('preview-ready')
        );
        return this.fetchArt(cast);
      })
      .then(() => {
        if (!this.sys.isActive() || !this.stage) return;
        if (cast.some((asset) => !this.textures.exists(asset.key))) return;
        registerPlayerAtlases(this, previewAtlasFrames(), false);
        createBallTexture(this);
        this.stage.addCast({
          kicker: config.home.jersey,
          wall: config.away.jersey,
        });
        // The kicker has just appeared: give him his whole run-up.
        if (!this.play)
          this.nextAt = Math.max(this.nextAt, this.clock + FK.runupSec + 0.1);
      })
      .catch((error: unknown) =>
        console.error('Could not load Free Kick preview', error)
      );
  }

  // Loads `assets` (from their early downloads where there are some).
  private async fetchArt(assets: readonly Asset[]) {
    const ready = await withEarlyDownloads(assets);
    if (this.sys.isActive() && queueAssets(this, ready))
      await new Promise<void>((done) => {
        this.load.once(Phaser.Loader.Events.COMPLETE, () => done());
        this.load.start();
      });
    void releaseEarlyDownloads(assets);
  }

  private frame() {
    this.cam.frame(
      this.setup.spot,
      this.scale.width,
      this.scale.height * this.visibleRatio(),
      1,
      (this.setup.mods?.movingGoal ?? 'off') === 'off' ? 0 : FK.goalSwayPx
    );
  }

  private nextKick() {
    // A Tournament post shows its own shootout: penalties, the keeper diving.
    const post = freeKickChallenge();
    const config = parseTournament(context?.postData)
      ? tournamentKickConfig(post.kicker, post.wall)
      : post;
    this.setup = postKick(
      config,
      config.mode === 'shrink' || config.mode === 'target'
        ? (this.attempt++ * 3) % 12 // the card shows how the run gets harder
        : config.mode === 'penalty' || endlessFreeKick(config)
          ? this.attempt++
          : this.attempt++ % config.goals,
      context?.postId ?? 'local'
    );
    const contact = ballContact(((this.attempt % 3) - 1) * 0.5, 0.4);
    const band = powerBand(this.setup, contact);
    this.strike = this.setup.aim?.strike ?? {
      contact,
      power: band ? (band.lo + band.hi) / 2 : FK.defaultPower,
      targetY:
        GOAL_Y + (this.attempt % 2 ? -1 : 1) * this.setup.goal.half * 0.7,
    };
    this.play = null;
    this.acc = 0;
    this.resultAt = null;
    // The first run-up starts as the canvas fades in; later kicks pause.
    this.nextAt = this.clock + (this.attempt === 1 ? FK.runupSec + 0.1 : 1.2);
    this.frame();
    this.stage?.setKick(this.cam);
  }

  override update(_time: number, deltaMs: number) {
    if (!this.stage) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    this.clock += dt;
    if (!this.play && this.stage.hasCast() && this.clock >= this.nextAt) {
      this.play = startPlay(
        this.setup,
        { ...this.strike, at: this.clock },
        Math.random
      );
      // A penalty keeper only moves on its dive: the computer's, as in play.
      if (this.setup.penalty)
        this.play.dive = botDive(
          'normal',
          this.setup,
          this.strike,
          Math.random
        );
    }
    if (this.play && this.resultAt === null) {
      this.acc += dt;
      while (this.acc >= STEP && this.play.outcome === null) {
        this.acc -= STEP;
        stepPlay(this.play, STEP);
        this.stage.recordTrail(this.play);
      }
      if (this.play.outcome !== null) this.resultAt = this.clock;
    }
    if (this.resultAt !== null) {
      this.stage.fadeTrail(dt);
      if (this.clock - this.resultAt >= 1.4) this.nextKick();
    }
    const { spot } = this.setup;
    const dx = GOAL_X - spot.x,
      dy = GOAL_Y - spot.y;
    const length = Math.hypot(dx, dy);
    const ux = dx / length,
      uy = dy / length;
    const run = this.play
      ? 1
      : Phaser.Math.Clamp(
          (this.clock - (this.nextAt - FK.runupSec)) / FK.runupSec,
          0,
          1
        );
    // Round in a curve on the ball's right, then on toward the goal.
    const share = runupShares(run);
    const follow = this.play
      ? FK.kickerFollow * (1 - Math.exp(-Math.min(this.play.t, 0.4) * 9))
      : 0;
    const back =
      FK.kickerStartBack +
      (FK.kickerContactBack - FK.kickerStartBack) * share.back -
      follow;
    const side =
      FK.kickerStartSide +
      (FK.kickerContactSide - FK.kickerStartSide) * share.side;
    // Unmirrored on the ball's right; a left curl flips at the strike.
    const kick = kickerFrame(
      run,
      this.play?.t ?? null,
      this.strike.contact.x > 0
    );
    this.stage.render(this.cam, this.setup, this.play, {
      ball: this.play?.ball ?? { ...spot, z: BALL.radius },
      ballAge: this.play?.t ?? Infinity,
      kicker: {
        x: spot.x - ux * back - uy * side,
        y: spot.y - uy * back + ux * side,
        frame: kick.frame,
        flip: kick.mirror,
      },
      timeSec: this.clock,
      goalFlash: false,
    });
  }
}

export function createFreeKickPreview(parent: HTMLElement) {
  const visibleRatio = () => {
    const details = parent.parentElement?.querySelector<HTMLElement>(
      '.freekick-lobby-details'
    );
    return Phaser.Math.Clamp(
      (parent.clientHeight - (details?.offsetHeight ?? 0)) /
        Math.max(1, parent.clientHeight),
      0.15,
      1
    );
  };
  const game = new Phaser.Game({
    type: Phaser.WEBGL,
    parent,
    width: FK.viewWidth,
    height: FK.viewHeight,
    backgroundColor: PAL.navy,
    antialias: false,
    roundPixels: false,
    fps: { target: 30, limit: 30 },
    audio: { noAudio: true },
    input: { mouse: false, touch: false, keyboard: false, gamepad: false },
    scale: { mode: Phaser.Scale.EXPAND, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [new FreeKickPreviewScene(visibleRatio)],
  });
  game.events.once('preview-ready', () => parent.classList.add('is-live'));
  game.events.once(Phaser.Core.Events.DESTROY, () =>
    parent.classList.remove('is-live')
  );
  const details = parent.parentElement?.querySelector(
    '.freekick-lobby-details'
  );
  if (details && typeof ResizeObserver !== 'undefined') {
    const resize = new ResizeObserver(() => game.events.emit('preview-layout'));
    resize.observe(details);
    game.events.once(Phaser.Core.Events.DESTROY, () => resize.disconnect());
  }
  if (new URLSearchParams(window.location.search).has('debug'))
    Reflect.set(window, '__freekickPreview', game);
  return game;
}
