import { createMatchJourney } from '../matchJourney';
import { journeyAppReady, sendJourney } from '../journeys';
import {
  freeKickJourneySettings,
  freeKickJourneyResult,
} from '../../shared/freeKickJourneys';
import { context, exitExpandedMode } from '@devvit/web/client';
import { launchSpeedKmh } from '../../shared/goalSpeed';
import { finishTime, type FreeKickStats } from '../../shared/freeKick';
import { FreeKickRecords } from './records';
import { freeKickResults } from './results';
import { pixelLabel } from '../ui/pixelLabel';
import { practiceLevel } from './mode';
import { createFreeKickInfo, type FreeKickOverlay } from './overlay';
import { createMatchPauseMenu } from '../ui/desktopMatchMenu';
import {
  freeKickControls,
  freeKickGesture,
  type FreeKickGesture,
} from './controls';
import Phaser from 'phaser';
import { BALL, FREE_KICK as FK, TOURNAMENT } from '../../shared/tuning';
import { BALL_KEY, createBallTexture } from '../art/ballArt';
import { queueAssets, type Asset } from '../art/gameAssets';
import { FREE_KICK_GROUND_KEY, freeKickAssets } from '../art/assetList';
import { showLaunchError } from '../ui/launchError';
import type { SearchPractice } from './game';
import { registerPlayerAtlases } from '../art/playerArt';
import { previewAtlasFrames } from '../art/playerSheets';
import { freeKickChallenge, startingConfig } from '../challenge';
import {
  challengeOutcome,
  endlessFreeKick,
  endlessJourney,
  freeKickRankedMode,
  freeKickRoundLevel,
  infinitySkill,
  shrinkLabel,
  challengeRandom,
  type FreeKickChallengeConfig,
} from '../../shared/freeKickChallenge';
import { DIFFICULTY_LABEL } from '../../shared/types';
import { PlaygroundLink } from './playgroundLink';
import { TournamentLink } from '../tournament/link';
import { judgedDive, tournamentReplay } from '../../shared/tournament';
import {
  botDive,
  botKick,
  botStrike,
  hintText,
  readDive,
  type BotKick,
} from './penalty';
import { penaltyScore, penaltyTurn, shootout } from '../../shared/penalty';
import { practiceNextLabel, practicePicks } from './practicePicks';
import {
  ASSET_DOWNLOAD_TIMEOUT_MS,
  releaseEarlyDownloads,
  withEarlyDownloads,
} from '../earlyAssets';
import { playAttempt, playReady } from '../playMetrics';
import { newProjected } from '../render/Projector';
import { PAL, PX } from '../ui/palette';
import { createPixelFont, pixelText } from '../ui/pixelFont';
import { setSoundMuted, soundMuted } from '../ui/soundSetting';
import { StreamMusic } from '../ui/streamMusic';
import { TextButton } from '../ui/TextButton';
import { KickCamera } from './KickCamera';
import { kickerFrame, runupShares } from './kickerFrames';
import { ResultFx } from './resultFx';
import { GoalCelebration } from '../ui/GoalCelebration';
import {
  createFreeKickHud,
  type FreeKickHudFact,
  type FreeKickRole,
  type ShootoutMark,
  type TourCard,
} from './hud';
import { hex } from '../art/paint';
import { JERSEY_SWATCH } from '../ui/palette';
import { drawRibbon, smoothLine } from './ribbon';
import { Stage } from './Stage';
import {
  BAR_Z,
  GOAL_X,
  GOAL_Y,
  POST_HALF,
  STEP,
  SpotXg,
  aimAtGoalLine,
  ballContact,
  customKick,
  postKick,
  practiceKick,
  curvedStrike,
  goalPoints,
  greatSavePoints,
  levelFor,
  makeKick,
  powerBand,
  readSwipe,
  retryXg,
  scoreGoal,
  shotXgot,
  startPlay,
  startDive,
  settleKeeper,
  type Dive,
  type Keeper,
  stepPlay,
  streakMultiplier,
  swipeBow,
  type KickPlay,
  type KickSetup,
  type Outcome,
  type ScreenPoint,
  type Strike,
  type Swipe,
} from './rules';

// 'ready': the pause before the computer's penalty run-up.
// 'wait': for a tournament opponent.
type Phase =
  'loading' | 'wait' | 'aim' | 'ready' | 'runup' | 'flight' | 'next' | 'over';

// The post preview's colours for the canvas controls (power, shot type).
const THEME = {
  gold: 0xf5b82e,
  cream: 0xf5f7ed,
  ink: 0x231703,
};
const MUSIC_VOLUME = 0.8; // the match's mix
const EFFECTS_VOLUME = 0.25;
const SOUND_FILES: readonly [string, string][] = [
  ['ball-strike', 'shoot'],
  ['goal-celebration', 'goal'],
  ['match-start', 'start'],
  ['match-over', 'stop'],
  ['goal-miss', 'goal-miss'],
];
const SIDE_KEY = 'street-soccer-freekick-side';
const HUD = 10_000_000; // over the whole world
const R = BALL.radius;
// 'dive': the keeper's swipe while the computer takes a penalty.
type Gesture = { id: number; mode: FreeKickGesture | 'dive' };

const BANNER: Record<Outcome, string> = {
  goal: 'GOAL!',
  saved: 'SAVED!',
  wall: 'OFF THE WALL',
  post: 'OFF THE POST',
  over: 'OVER THE BAR',
  wide: 'WIDE',
  short: 'TOO SOFT',
  offtarget: 'OFF TARGET',
};

const SAVE_FEEDBACK = {
  guess: 'KEEPER GUESSED RIGHT',
  jump: 'KEEPER REACHED IT IN THE AIR',
  stretch: 'KEEPER SAVED IT AT FULL STRETCH',
  dive: 'KEEPER DIVED ACROSS',
  standing: 'KEEPER MADE A STANDING SAVE',
};

// What to try next after a miss (shown on the retry).
function advice(play: KickPlay) {
  const outcome = play.outcome;
  if (outcome === 'offtarget') return 'PUT THE BALL THROUGH THE RING';
  if (play.blockedBy === 'obstacle')
    return 'GO OVER, UNDER OR CURL ROUND THE BLOCKER';
  if (outcome === 'wall' && play.blockedBy === 'lyer')
    return 'A MAN LIES BEHIND THE WALL: GO OVER OR AROUND';
  if (outcome === 'wall' && play.wall.jumpAt === Infinity)
    return 'THE WALL STAYED DOWN: GO HIGHER OR CURL AROUND';
  if (outcome === 'wall')
    return 'GO OVER, CURL AROUND, OR DRIVE LOW UNDER THE JUMP';
  if (play.saveKind === 'guess') return 'TRY THE OTHER CORNER';
  if (play.saveKind === 'dive' || play.saveKind === 'stretch')
    return 'TRY A HIGHER SHOT INSIDE THE POST';
  if (outcome === 'over') return 'USE LESS POWER OR STRIKE HIGHER';
  if (outcome === 'short') return 'ADD POWER WITH THE SLIDER';
  if (outcome === 'saved') return 'AIM FOR THE CORNERS';
  if (outcome === 'wide') return 'AIM INSIDE THE POSTS';
  if (outcome === 'post') return 'SO CLOSE! A LITTLE INSIDE';
  return '';
}

// Which side the kicker stands on: 1 right (controls on the left), -1 left.
function readSide(): 1 | -1 {
  try {
    return localStorage.getItem(SIDE_KEY) === 'left' ? -1 : 1;
  } catch {
    return 1; // storage can be unavailable inside an embedded browser
  }
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const at = newProjected();

// Free Kick mode: set contact and power, then swipe at the goal to aim and shoot.
// Goals raise the level with more men in the wall, a sharper keeper and
// longer spots. A miss costs a life and retries the same spot.
export class FreeKickScene extends Phaser.Scene {
  private readonly cam = new KickCamera();
  private readonly reducedMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  );
  private stage: Stage | null = null;
  private music: StreamMusic | null = null;
  private phase: Phase = 'loading';
  private phaseAt = 0; // clock time the phase began
  private clock = 0; // seconds since the scene started

  private journey: ReturnType<typeof createMatchJourney> | null = null;
  private journeyStartedAt: number | null = null;
  private practice = false;
  private custom = false; // a Custom game run (see ranked)
  // The Playground page's builder (unranked, like Practice): its kick, and
  // while its settings sheet is up the kick can't be taken.
  private playground: PlaygroundLink | null = null;
  private playgroundKey = '';
  private editing = false;
  // A challenge run: this post's settings (goals to win with its lives,
  // its distance, wall and difficulty); null in Practice.
  private challenge: FreeKickChallengeConfig | null = null;
  private maxLives: number = FK.lives;
  private side: 1 | -1 = readSide();
  private practiceLevel = 1;
  // Practice on one of the post's Challenge rounds (0-based), or null for
  // random spots at practiceLevel.
  private practiceRound: number | null = null;
  private records = new FreeKickRecords();
  private shots = 0;
  private shotKmh = 0;
  private fastestGoalKmh = 0;
  private runStartedAt = 0;
  private introPending = false;
  private searchPractice: SearchPractice | null = null;
  private resultScreen: ReturnType<typeof freeKickResults> | null = null;
  private score = 0;
  private goals = 0;
  private lives: number = FK.lives;
  private streak = 0;
  private bestStreak = 0;
  // Expected goals: this spot's xG (worked out while aiming), how often it
  // has been retaken, the xG of the shot in flight, the run's xG so far and
  // the great saves (on-target shots saved that cost no life).
  private xgEstimate: SpotXg | null = null;
  private retries = 0;
  private shotXg = 0;
  private xgTotal = 0;
  private greatSaves = 0; // a shootout's saves
  // A Penalty shootout: whether this turn is a save, the computer's kick,
  // the player's dive and where its keeper is before the strike.
  private saving = false;
  private botKick: BotKick | null = null;
  private fooled = false; // it switched sides on an early dive
  // A tournament match (client/tournament): the turn begun ('round:shoot')
  // and its round, the last round whose own kick was watched, the kick to
  // save and the other keeper's dive.
  private tour: TournamentLink | null = null;
  private tourTurn = '';
  private tourRound = 0;
  private tourShown = -1;
  private incoming: Strike | null = null;
  private replayDive: Dive | null = null;
  private dive: Dive | null = null;
  private diving: Keeper | null = null;
  private conceded = 0;
  private faced = 0;
  private setup: KickSetup = makeKick(levelFor(0), Math.random);
  private contact = ballContact(0, 0);
  private power: number = FK.defaultPower;
  private band: ReturnType<typeof powerBand> = null;
  private retry = false;
  private measure = playAttempt('freekick');
  private lastPower: number | null = null; // the miss being retaken
  private hint = '';
  private strike: Strike | null = null;
  private play: KickPlay | null = null;
  private prevBall = { x: 0, y: 0, z: 0 };
  private acc = 0;
  private slowUntil = 0;
  private timeScale = 1; // play speed, eased (slow motion)
  private outcomeAt = 0;
  private zoomAnchor = { x: 0, y: 0 };

  private gesture: Gesture | null = null;
  private swipe: ScreenPoint[] = [];
  private swipeTrailUntil = 0;
  private swipeTrail!: Phaser.GameObjects.Graphics;
  private contactBall: Phaser.GameObjects.Image | null = null;

  private scoreText!: Phaser.GameObjects.BitmapText;
  private scoreLabel!: Phaser.GameObjects.BitmapText;
  private streakText!: Phaser.GameObjects.BitmapText;
  private kickText!: Phaser.GameObjects.BitmapText;
  private xgText!: Phaser.GameObjects.BitmapText;
  private hintText!: Phaser.GameObjects.BitmapText;
  private resultFx!: ResultFx;
  private penaltyCelebration: GoalCelebration | null = null;
  private penaltyTiming = '';
  private contactStyle!: Phaser.GameObjects.BitmapText;
  private powerLabel!: Phaser.GameObjects.BitmapText;
  private powerValue!: Phaser.GameObjects.BitmapText;
  private swipeLabel!: Phaser.GameObjects.BitmapText;
  private launchLabel!: Phaser.GameObjects.BitmapText;
  private controls!: Phaser.GameObjects.Graphics;
  private aimGuide!: Phaser.GameObjects.Graphics;
  private soundButton!: TextButton;
  private infoButton!: TextButton;
  private pauseButton!: TextButton;
  private sideButton!: TextButton;
  private nextButton!: TextButton;
  private setupButton!: TextButton;
  private practicePanel: HTMLElement | null = null;
  private overlay: FreeKickOverlay = null;
  private infoMenu: ReturnType<typeof createFreeKickInfo> | null = null;
  private pauseMenu: ReturnType<typeof createMatchPauseMenu> | null = null;
  private lifeIcons: Phaser.GameObjects.Image[] = [];
  // The readouts in the post preview's look (hud.ts); the pixel texts above
  // still hold their values but are never drawn.
  private hud: ReturnType<typeof createFreeKickHud> | null = null;
  private kickSerial = 0; // counts kicks, so each shows its details anew
  // A shootout's kicks so far, for the HUD's tracker, and this turn's number.
  private penYou: ShootoutMark[] = [];
  private penThem: ShootoutMark[] = [];
  private penTurn = 1;
  // The shot is sent on release. Continue only opens its resolved replay;
  // saving starts automatically when the other player's shot arrives.
  private tourGate: 'shoot' | null = null;
  private tourPending: number | null = null;
  private tourContinue = false;
  private tourReplay = false;

  constructor() {
    super('FreeKick');
  }

  create() {
    const link: unknown = this.registry.get('freekickPlayground');
    this.playground = link instanceof PlaygroundLink ? link : null;
    const tour: unknown = this.registry.get('freekickTournament');
    this.tour = tour instanceof TournamentLink ? tour : null;
    this.searchPractice = this.registry.get('freekickSearchPractice') ?? null;
    this.tourTurn = '';
    this.tourRound = 0;
    this.tourShown = -1;
    this.tourGate = null;
    this.tourPending = null;
    this.tourContinue = false;
    this.tourReplay = false;
    this.editing = this.playground?.editing ?? false;
    this.practice =
      this.playground !== null ||
      this.registry.get('freekickPractice') === true;
    this.custom =
      !this.practice &&
      (this.searchPractice !== null ||
        this.registry.get('freekickCustom') === true);
    this.practiceLevel = practiceLevel(
      this.registry.get('freekickPracticeLevel')
    );
    const round: unknown = this.registry.get('freekickPracticeRound');
    this.practiceRound =
      this.practice &&
      !this.playground &&
      typeof round === 'number' &&
      Number.isInteger(round) &&
      round >= 0 &&
      (endlessFreeKick(freeKickChallenge()) ||
        freeKickChallenge().mode === 'penalty' ||
        round < freeKickChallenge().goals)
        ? round
        : null;
    this.challenge = this.practice ? null : freeKickChallenge();
    this.records = new FreeKickRecords();
    this.maxLives = this.challenge?.lives ?? FK.lives;
    this.lives = this.maxLives;
    if (!this.ranked || this.tour) this.measure = () => {};
    this.overlay = null;
    this.infoMenu = null;
    this.pauseMenu = null;
    const host = this.game.canvas.parentElement!;
    if (!this.playground)
      this.infoMenu = createFreeKickInfo(host, {
        start: () => this.setOverlay(null, true),
        guide: () => this.setOverlay('help'),
        back: () => this.setOverlay('details'),
        play: () => this.setOverlay(null),
      });
    if (!this.playground && !this.tour) {
      this.pauseMenu = createMatchPauseMenu(
        host,
        {
          resume: () => this.setOverlay(null),
          restart: () => this.restart(),
          quit: (event) => this.quit(event),
          ...(this.practice
            ? {
                newSpot: () => {
                  this.setOverlay(null);
                  this.nextPractice();
                },
              }
            : {}),
        },
        {
          className: 'free-kick-pause',
          ...(this.searchPractice ? {} : { quitHref: 'splash.html' }),
        }
      );
    }
    createPixelFont(this);
    this.buildHud();
    const kits = freeKickChallenge();
    this.hud = createFreeKickHud(
      this.game.canvas.parentElement!,
      {
        you: hex(JERSEY_SWATCH[kits.kicker]),
        them: hex(JERSEY_SWATCH[kits.wall]),
      },
      () => this.switchSide(),
      () => this.tourReady()
    );
    this.layout();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.layout, this);
    this.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    this.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    this.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    this.input.on(
      Phaser.Input.Events.POINTER_UP_OUTSIDE,
      this.cancelGesture,
      this
    );
    const hidden = () => {
      this.resetGesture();
      this.music?.pause();
    };
    const visible = () => {
      if (this.overlay === null && this.phase !== 'over') this.music?.resume();
    };
    const openInfo = (event: KeyboardEvent) => {
      if (
        event.code !== 'Tab' ||
        event.defaultPrevented ||
        event.repeat ||
        !this.infoMenu ||
        !this.stage ||
        !this.infoButton.visible ||
        this.overlay ||
        this.practicePanel ||
        this.resultScreen
      )
        return;
      event.preventDefault();
      this.setOverlay('details');
    };
    document.addEventListener('keydown', openInfo);
    this.game.events.on(Phaser.Core.Events.HIDDEN, hidden);
    this.game.events.on(Phaser.Core.Events.VISIBLE, visible);
    const cleanup = () => {
      this.events.off(Phaser.Scenes.Events.SHUTDOWN, cleanup);
      this.events.off(Phaser.Scenes.Events.DESTROY, cleanup);
      document.removeEventListener('keydown', openInfo);
      this.game.events.off(Phaser.Core.Events.HIDDEN, hidden);
      this.game.events.off(Phaser.Core.Events.VISIBLE, visible);
      this.scale.off(Phaser.Scale.Events.RESIZE, this.layout, this);
      this.music?.destroy();
      this.music = null;
      this.resultScreen?.destroy();
      this.infoMenu?.root.remove();
      this.pauseMenu?.root.remove();
      this.practicePanel?.remove();
      this.hud?.destroy();
      this.hud = null;
      if (this.playground) this.playground.changed = null;
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    this.input.keyboard?.addCapture('ESC');
    this.input.keyboard?.on('keydown-ESC', (event: KeyboardEvent) => {
      if (event.repeat || this.playground || this.resultScreen)
        return;
      if (this.tour && this.overlay === null) return;
      event.preventDefault();
      if (this.practicePanel) {
        this.closePracticePanel();
        return;
      }
      // As the match: Escape closes any panel, else pauses.
      this.setOverlay(this.overlay ? null : 'pause');
    });
    // The art usually started downloading before this code arrived
    // (earlyAssets.ts); the loader then reads those copies.
    const assets = freeKickAssets(startingConfig());
    void this.loadArtwork(assets).catch((error: unknown) => {
      if (!this.sys.isActive()) return;
      if (this.searchPractice) this.searchPractice.loadFailed();
      else showLaunchError(error);
    });
  }

  private async loadArtwork(assets: readonly Asset[]) {
    try {
      const ready = await withEarlyDownloads(assets);
      if (!this.sys.isActive()) return;
      if (queueAssets(this, ready, ASSET_DOWNLOAD_TIMEOUT_MS)) {
        await new Promise<void>((resolve) => {
          this.load.once(Phaser.Loader.Events.COMPLETE, resolve);
          this.load.start();
        });
      }
      if (!this.sys.isActive()) return;
      // The ground can be painted locally. Missing player/ball art needs a
      // visible retry instead of broken sprites or a permanent loading bar.
      if (
        assets.some(
          (asset) =>
            asset.key !== FREE_KICK_GROUND_KEY &&
            !this.textures.exists(asset.key)
        )
      )
        throw new Error('Free Kick artwork could not be downloaded');
      this.ready();
      const loader = document.getElementById('boot-loading');
      loader?.classList.add('done');
      setTimeout(() => loader?.remove(), 400);
    } finally {
      await releaseEarlyDownloads(assets);
    }
  }

  private ready() {
    registerPlayerAtlases(this, previewAtlasFrames(), false);
    createBallTexture(this);
    this.contactBall = this.add
      .image(0, 0, BALL_KEY, 'a')
      .setDepth(HUD + 1)
      .setVisible(false);
    const config = startingConfig();
    this.stage = new Stage(this, {
      kicker: config.home.jersey,
      wall: config.away.jersey,
    });
    this.lifeIcons = Array.from({ length: this.maxLives }, () =>
      this.add.image(0, 0, BALL_KEY, 'a').setDepth(HUD)
    );
    this.loadSounds();
    const sound = this.sound;
    this.music = new StreamMusic(
      '/audio/bgm.mp3',
      MUSIC_VOLUME,
      sound instanceof Phaser.Sound.WebAudioSoundManager
        ? { context: sound.context, destination: sound.destination }
        : undefined
    );
    this.music.setMuted(soundMuted());
    this.music.play();
    this.newKick(false);
    this.prepareJourney(false);
    journeyAppReady();
    this.layout();
    this.drawWorld();
    if (this.ranked) playReady('freekick');
    // A tournament match runs once both players are ready.
    if (this.tour) {
      this.pauseButton.setVisible(false);
      this.infoButton.setVisible(false);
      this.setPhase('wait');
      this.tour.loaded = true;
      this.tour.onChange();
      return;
    }
    if (this.searchPractice) {
      this.drawControls();
      this.searchPractice.ready();
      return;
    }
    const link = this.playground;
    if (!link) {
      this.introPending = true;
      this.setOverlay('details');
      return;
    }
    // The Playground has its own settings sheet: no briefing or pause.
    // (Its EDIT / NEXT buttons sit where pause, info and sound would.)
    this.pauseButton.setVisible(false);
    this.infoButton.setVisible(false);
    this.soundButton.setVisible(false);
    link.changed = () => this.applyPlayground();
    this.applyPlayground();
    link.onReady();
  }

  // The Playground's kick or sheet changed: a new kick sets up at once
  // (whatever was happening), else only the framing follows the sheet.
  private applyPlayground() {
    const link = this.playground;
    if (!link || !this.stage) return;
    this.editing = link.editing;
    this.resetGesture();
    const key = JSON.stringify(link.kick);
    if (key !== this.playgroundKey) {
      this.playgroundKey = key;
      const main = this.cameras.main;
      main.removeAllListeners(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE);
      main.resetFX();
      this.slowUntil = 0;
      this.newKick(false);
    } else {
      this.frameCamera();
      this.stage.setKick(this.cam);
    }
    this.drawWorld();
    this.drawControls();
  }

  // Effects load in the background; each plays only once it is in.
  private loadSounds() {
    let queued = 0;
    for (const [key, file] of SOUND_FILES) {
      if (this.cache.audio.exists(key)) continue;
      this.load.audio(key, `/audio/${file}.mp3`);
      queued++;
    }
    if (queued) this.load.start();
  }

  private sfx(key: string) {
    if (!this.cache.audio.exists(key) || this.sound.locked) return;
    this.sound.stopByKey(key);
    this.sound.play(key, { volume: EFFECTS_VOLUME });
  }

  // ---- Kicks --------------------------------------------------------------

  // The next kick: a new spot after a goal (or a new run), the same one
  // again after a miss.
  private newKick(retry: boolean) {
    this.kickSerial++;
    this.tourReplay = false;
    this.resetGesture();
    if (!retry) {
      // Fixed post sequence: goals advance; misses keep the same setup.
      this.setup = this.playground
        ? customKick(this.playground.kick)
        : this.challenge
          ? postKick(this.challenge, this.goals, context?.postId ?? 'local')
          : this.practiceRound !== null
            ? postKick(
                freeKickChallenge(),
                this.practiceRound,
                context?.postId ?? 'local'
              )
            : practiceKick(
                freeKickChallenge(),
                this.practiceLevel,
                Math.random
              );
      this.lastPower = null;
      this.contact = ballContact(0, 0);
      this.power = FK.defaultPower;
      this.xgEstimate = new SpotXg(this.setup);
      this.retries = 0;
    } else this.retries++;
    this.retry = retry;
    this.newTurn();
    this.penTurn = (this.saving ? this.faced : this.shots) + 1;
    this.band = powerBand(this.setup, this.footContact());
    this.play = null;
    this.strike = null;
    this.acc = 0;
    this.frameCamera();
    // Practice: the shot just taken stays as a faint ghost on a retaken
    // spot until the next strike (user request, 2026-11-11).
    const ghost = this.practice && retry ? (this.stage?.lastTrail() ?? []) : [];
    this.stage?.setKick(this.cam);
    this.stage?.setGhost(ghost);
    this.nextButton.setLabel(
      practiceNextLabel(freeKickChallenge(), this.practiceRound)
    );
    this.resultFx.hide();
    // What the player can read before the kick: a man lying behind the
    // wall, a keeper cheating toward it.
    const read = this.setup.aim
      ? 'SCORE THROUGH THE RING'
      : this.setup.penalty
        ? ''
        : this.setup.wall.lyer
          ? 'A MAN LIES BEHIND THE WALL'
          : this.setup.keeperStyle === 'cheat'
            ? 'KEEPER CHEATS TO THE WALL SIDE'
            : '';
    this.hintText.setText(
      this.hint ||
        read ||
        (this.challenge
          ? this.challengeLine()
          : this.playground
            ? 'TEST YOUR KICK: SCORE ONCE TO SHARE IT'
            : 'SET POWER + SHOT TYPE, THEN SWIPE TO SHOOT')
    );
    this.hint = '';
    const metres = Math.round(this.setup.distance / FK.pxPerMetre);
    const mode = this.playground
      ? `PLAYGROUND  ${DIFFICULTY_LABEL[this.playground.kick.difficulty]}`
      : this.practice
        ? this.practiceRound !== null
          ? `PRACTICE ${endlessFreeKick(freeKickChallenge()) ? 'GOAL' : 'ROUND'} ${this.practiceRound + 1}`
          : `PRACTICE LEVEL ${this.setup.level.level}`
        : this.challenge?.mode === 'custom' && this.challenge.custom
          ? `PLAYGROUND  ${DIFFICULTY_LABEL[this.challenge.custom.difficulty]}`
          : this.challenge?.mode === 'infinity'
            ? `${infinitySkill(this.goals)}  LEVEL ${this.setup.level.level}`
            : this.challenge?.mode === 'shrink'
              ? shrinkLabel(this.goals)
              : this.challenge?.mode === 'penalty'
                ? this.turnLabel()
                : this.challenge?.mode === 'target'
                  ? `BULLSEYE ${this.goals + 1}`
                  : this.challenge
                    ? `ROUND ${this.goals + 1}  LEVEL ${this.setup.level.level}`
                    : this.retry
                      ? 'RETRY'
                      : `LEVEL ${this.setup.level.level}`;
    this.kickText.setText(
      this.setup.penalty
        ? this.practice
          ? `PRACTICE: ${this.saving ? 'SAVE IT' : 'SHOOT'}`
          : mode
        : `${mode}  ${metres} M`
    );
    this.updateHud();
    this.updateXgText();
    this.setPhase(this.saving ? 'ready' : 'aim');
  }

  // Whose turn a shootout is on, and the computer's kick if it is theirs.
  private newTurn() {
    this.dive = null;
    this.diving = null;
    this.botKick = null;
    this.saving = this.fooled = false;
    if (!this.setup.penalty) return;
    if (this.tour) {
      this.saving = this.tour.view.turn === 'dive';
      return;
    }
    this.saving = this.practice
      ? this.practiceRound === 1
      : penaltyTurn(this.shootoutScore()) === 'save';
    if (this.saving)
      this.botKick = botKick(
        this.difficulty(),
        this.setup,
        this.practice
          ? Math.random
          : challengeRandom(
              context?.postId ?? 'local',
              `penalty:bot:${this.faced}`
            )
      );
  }

  private difficulty() {
    return (this.challenge ?? freeKickChallenge()).difficulty;
  }

  private shootoutScore() {
    const { goals, shots, conceded, faced } = this;
    return { goals, shots, conceded, faced };
  }

  private turnLabel() {
    const turns = this.challenge?.goals ?? 0;
    const n = (this.saving ? this.faced : this.shots) + 1;
    const what = this.saving ? 'SAVE' : 'SHOOT';
    return n > turns ? `SUDDEN DEATH: ${what}` : `${what} ${n} OF ${turns}`;
  }

  // Where the run stands after the kicks so far.
  private runState() {
    const c = this.challenge;
    if (!c) return 'open';
    return c.mode === 'penalty'
      ? shootout(c.goals, this.shootoutScore())
      : challengeOutcome(this.goals, this.lives, c);
  }

  // Follows the tournament match: watches each finished kick, then begins
  // the player's next turn.
  private tourTick() {
    const tour = this.tour;
    if (!tour) return;
    const v = tour.view;
    if (this.phase === 'aim') {
      // (Out of time: the server has moved on.)
      if (`${v.round}:${v.turn}` !== this.tourTurn) {
        this.tourGate = null;
        this.setPhase('wait');
      } else
        this.kickText.setText(
          v.awaySec === null && !tour.offline
            ? `${this.turnLabel()}  ${v.secondsLeft}S`
            : tour.status()
        );
      return;
    }
    if (this.phase !== 'wait') return;
    const last = v.last;
    if (last && last.round > this.tourShown) {
      if (!last.strike) {
        this.tourShown = last.round;
        if (this.tourPending === last.round) {
          this.tourPending = null;
          this.tourContinue = false;
        }
      } else this.tourPending ??= last.round;
    }
    if (this.tourPending !== null) {
      // Continue has no network action. The keeper may already be playing
      // while this card is still up, or may finish after it is dismissed.
      if (!this.tourContinue) return;
      if (last?.round === this.tourPending && last.strike) {
        this.tourShown = last.round;
        this.kickText.setText('YOUR KICK');
        this.tourReplay = true;
        this.saving = false;
        this.shots++;
        this.strike = last.strike;
        this.replayDive = last.dive;
        this.setPhase('runup');
      }
      return;
    }
    const turn = `${v.round}:${v.turn}`;
    if (v.turn !== 'wait' && turn !== this.tourTurn) {
      this.tourTurn = turn;
      this.tourRound = v.round;
      this.incoming = v.incoming;
      this.tourScore();
      this.newKick(false);
      this.tourGate = this.saving ? null : 'shoot';
    } else if (v.turn === 'wait') {
      this.tourScore();
      this.kickText.setText('WAITING');
      if (v.status === 'done') tour.onWatched();
    }
  }

  // The server's score, once this phone has watched every kick in it.
  private tourScore() {
    const v = this.tour?.view;
    if (!v) return;
    const { goals, shots, conceded, faced } = v.score;
    // Keep a locally completed animation until its server response arrives.
    if (shots + faced < this.shots + this.faced) return;
    this.goals = goals;
    this.shots = shots;
    this.conceded = conceded;
    this.faced = faced;
    this.greatSaves = v.saves;
    this.updateHud();
  }

  // The player's dive, from a swipe before or during the computer's shot.
  private takeDive() {
    const read = readDive(this.swipe);
    if (!read || this.dive) return;
    const early = this.phase === 'runup';
    if (!early && (!this.play || this.play.outcome !== null)) return;
    this.swipeTrailUntil = this.clock + 0.35;
    const now = early
      ? this.clock - this.phaseAt - FK.runupSec
      : (this.play?.t ?? 0);
    this.dive = { ...read, at: now - FK.penaltySwipeGraceSec };
    if (early) {
      // Its keeper starts now; the kick takes the same dive on from here.
      this.diving = startPlay(
        this.setup,
        { power: 0, targetY: GOAL_Y, contact: ballContact(0, 0) },
        () => 0.5
      ).keeper;
      startDive(this.diving, this.tour ? judgedDive(this.dive) : this.dive);
    } else if (this.play)
      this.play.dive = this.tour ? judgedDive(this.dive) : this.dive;
    this.tour?.dive(this.tourRound, this.dive);
  }

  // This attempt's xG (finishing the estimate if it isn't done yet).
  private currentXg() {
    const base = this.xgEstimate?.value() ?? FK.xgMax;
    return retryXg(base, this.retries);
  }

  // Under the level line: the spot's xG and what a goal from it is worth
  // with the current streak, from the weakest to the best finish.
  private updateXgText() {
    if (this.setup.aim || this.setup.penalty) {
      this.xgText.setText('');
      return;
    }
    if (!this.xgEstimate?.ready) {
      this.xgText.setText('XG ...');
      return;
    }
    const xg = this.currentXg();
    const next = this.streak + 1;
    // Practice is unranked: the spot's xG only, no point values (user
    // request, 2026-11-11); each shot's XGOT shows on its banner.
    this.xgText.setText(
      (this.practice && !this.playground) || this.challenge?.mode === 'custom'
        ? `XG ${xg.toFixed(2)}`
        : `XG ${xg.toFixed(2)}  GOAL ${goalPoints(xg, 0, next)}-${goalPoints(xg, 1, next)}`
    );
  }

  private frameCamera() {
    // In the Playground, only the part of the view above its sheet.
    const shown =
      this.playground && this.editing ? this.playground.viewRatio : 1;
    const moving = (this.setup.mods?.movingGoal ?? 'off') !== 'off';
    this.cam.frame(
      this.setup.spot,
      this.scale.width,
      this.scale.height * shown,
      1,
      moving ? FK.goalSwayPx : 0
    );
    this.cam.project(GOAL_X, GOAL_Y, BAR_Z / 2, at);
    // The flight's push-in is about a point beyond the goal, which brings
    // the goal toward the middle of the view as it grows.
    const pull = FK.flightCentre / (FK.flightZoom - 1);
    this.zoomAnchor = {
      x: at.x - (this.scale.width / 2 - at.x) * pull,
      y: at.y,
    };
  }

  // Only Challenge submits records; Practice and Custom games never do.
  private get ranked() {
    return !this.practice && !this.custom;
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.phaseAt = this.clock;
  }

  // The arrow and the shot use the same aim point, including the wide limit.
  private aimTarget(swipe: Swipe) {
    const z = BAR_Z * FK.aimHeight;
    const { spot } = this.setup;
    this.cam.project(GOAL_X, GOAL_Y - POST_HALF, z, at);
    const a = { sx: at.x, sy: at.y, y: GOAL_Y - POST_HALF, d: at.depth };
    this.cam.project(GOAL_X, GOAL_Y + POST_HALF, z, at);
    const b = { sx: at.x, sy: at.y, y: GOAL_Y + POST_HALF, d: at.depth };
    this.cam.project(spot.x, spot.y, R, at);
    return aimAtGoalLine(at, swipe.dirX, swipe.dirY, a, b) ?? GOAL_Y;
  }

  private shoot(strike: Strike) {
    // The kick plays once the other keeper has answered it.
    if (this.tour) {
      this.tourPending = this.tourRound;
      this.tourContinue = false;
      this.tour.shot(this.tourRound, strike);
      this.setPhase('wait');
      return;
    }
    this.beginJourney();
    if (this.shots === 0) {
      this.runStartedAt = this.clock;
      if (this.ranked) this.records.start();
    }
    this.shots++;
    this.playground?.onShot();
    this.shotXg = this.currentXg();
    this.xgTotal += this.shotXg;
    this.measure('kickoff');
    this.strike = strike;
    this.hintText.setText('');
    this.setPhase('runup');
  }

  private strikeBall() {
    if (this.saving && this.botKick) {
      this.strike = botStrike(this.setup, this.botKick, this.dive);
      // (Kept now: the strike is copied below.)
      this.fooled = this.strike !== this.botKick.strike;
    }
    if (this.tour && this.saving) this.strike = this.incoming;
    if (!this.strike) return;
    this.measure('first_shot');
    // The mods' clock carries on from aiming into the flight.
    this.strike = { ...this.strike, at: this.clock };
    this.play = this.tour
      ? // The same ball and keeper the server decides the kick with.
        tournamentReplay(this.strike, this.saving ? this.dive : this.replayDive)
      : startPlay(
          this.setup,
          this.strike,
          this.challenge
            ? challengeRandom(
                context?.postId ?? 'local',
                `defence:${this.goals}`
              )
            : Math.random
        );
    if (this.setup.penalty && !this.tour) {
      // The player's dive, or the computer keeper's answer to the shot.
      const dive = this.saving
        ? this.dive
        : botDive(
            this.difficulty(),
            this.setup,
            this.strike,
            this.challenge
              ? challengeRandom(
                  context?.postId ?? 'local',
                  `penalty:keeper:${this.shots - 1}`
                )
              : Math.random
          );
      if (dive) this.play.dive = dive;
    }
    const b = this.play.ball;
    this.shotKmh = launchSpeedKmh(b.vx, b.vy, b.vz);
    this.prevBall = { x: b.x, y: b.y, z: b.z };
    this.stage?.setGhost([]); // the new shot replaces the ghost
    this.sfx('ball-strike');
    this.timeScale = 1;
    this.setPhase('flight');
  }

  // The play speed wanted now: slower for the last moment before the goal
  // line (the save or the finish) and after a goal.
  private playSpeed(play: KickPlay) {
    if (this.saving) return 1; // saving is pure timing: no slow motion
    if (this.reducedMotion.matches) return 1;
    if (play.outcome === 'goal')
      return this.clock < this.slowUntil ? FK.slowMoScale : 1;
    const b = play.ball;
    const close =
      play.outcome === null &&
      b.vx > 1 &&
      b.x < GOAL_X &&
      (GOAL_X - b.x) / b.vx < FK.approachSec;
    return close ? FK.approachScale : 1;
  }

  // Fixed steps at the eased play speed; the ball is drawn between the
  // last two.
  private fly(dt: number) {
    const play = this.play;
    if (!play || !this.stage) return;
    this.timeScale +=
      (this.playSpeed(play) - this.timeScale) *
      (1 - Math.exp(-FK.timeEaseRate * dt));
    this.acc += dt * this.timeScale;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      const b = play.ball;
      this.prevBall = { x: b.x, y: b.y, z: b.z };
      const decided = play.outcome !== null;
      stepPlay(play, STEP);
      if (play.outcome === null || play.t - play.outcomeAt < 0.15)
        this.stage.recordTrail(play);
      if (!decided && play.outcome !== null) this.onOutcome(play);
    }
    if (play.outcome !== null && this.clock - this.outcomeAt >= FK.resultSec)
      this.endKick();
  }

  private onOutcome(play: KickPlay) {
    this.outcomeAt = this.clock;
    const outcome = play.outcome;
    if (!outcome) return;
    if (this.setup.penalty) {
      this.onPenalty(outcome);
      return;
    }
    const xgot = shotXgot(play);
    const xgotLine = `XGOT ${xgot.toFixed(2)}`;
    if (outcome === 'goal') {
      this.fastestGoalKmh = Math.max(this.fastestGoalKmh, this.shotKmh);
      this.measure('first_goal');
      this.playground?.onGoal();
      this.goals++;
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      const { points, tags } = scoreGoal(play, this.streak, this.shotXg, xgot);
      this.score += points;
      this.hud?.flash(true);
      if (this.ranked && this.challenge?.mode === 'custom')
        this.records.finish(this.currentStats());
      const up = this.challenge
        ? challengeOutcome(this.goals, this.lives, this.challenge) === 'open' &&
          freeKickRoundLevel(this.challenge, this.goals) >
            this.setup.level.level
        : false;
      // Infinity milestones (user request, 2026-11-11) take the banner's
      // headline: a new skill (NORMAL, HARD, PRO, PRO 2 ...), every 10
      // goals, then any level rise; the goal's details stay underneath.
      const milestone = this.milestone();
      // One line per style tag: all five side by side overflow the view.
      this.showBanner(
        milestone ?? 'GOAL!',
        milestone ? PAL.orange : PAL.yellow,
        [
          ...(milestone ? ['GOAL!'] : []),
          this.practice
            ? xgotLine
            : this.challenge?.mode === 'custom'
              ? 'GOAL! CHECK RESULTS'
              : `+${points}  ${xgotLine}`,
          ...(this.challenge ? [this.challengeLine()] : []),
          ...tags,
        ].join('\n'),
        true
      );
      if (up) this.hint = `ROUND ${this.goals + 1}: NEW ANGLE, TOUGHER DEFENCE`;
      else if (this.challenge?.mode === 'target') this.hint = 'NEW BULLSEYE';
      // Shrink keeps one level: only the goal changes.
      else if (this.challenge?.mode === 'shrink')
        this.hint = `NEW SPOT: ${shrinkLabel(this.goals)}`;
      // A Challenge keeps one level: each round is a new, harder spot.
      else if (
        this.challenge &&
        !endlessFreeKick(this.challenge) &&
        this.challenge.mode !== 'custom' &&
        challengeOutcome(this.goals, this.lives, this.challenge) === 'open'
      )
        this.hint = `ROUND ${this.goals + 1}: FURTHER OUT, WIDER ANGLE`;
      this.sfx('goal-celebration');
      this.slowUntil = this.clock + FK.slowMoSec;
      if (!this.reducedMotion.matches) this.cameras.main.shake(220, 0.006);
    } else {
      // A shot good enough to beat most keepers, saved: no life lost.
      const great =
        !this.challenge && outcome === 'saved' && xgot >= FK.greatSaveXgot;
      if (great && !this.practice) {
        this.greatSaves++;
        this.score += greatSavePoints(xgot);
      } else if (!this.practice && this.challenge?.mode !== 'custom')
        this.lives--; // (a Playground post retries until scored, prize falling)
      this.streak = 0;
      this.lastPower = this.strike?.power ?? null;
      const livesLine = this.practice
        ? 'UNLIMITED PRACTICE'
        : this.challenge
          ? this.challengeLine()
          : great
            ? `+${greatSavePoints(xgot)}  NO LIFE LOST`
            : this.lives > 0
              ? `${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`
              : '';
      this.showBanner(
        great
          ? 'GREAT SAVE!'
          : play.blockedBy === 'obstacle'
            ? 'BLOCKED'
            : BANNER[outcome],
        outcome === 'saved' ? PAL.blue : PAL.orange,
        [
          play.saveKind ? SAVE_FEEDBACK[play.saveKind] : '',
          outcome === 'saved' || this.practice ? xgotLine : '',
          livesLine,
        ]
          .filter((line) => line !== '')
          .join('\n'),
        false
      );
      this.hud?.flash(false);
      if (!this.reducedMotion.matches) this.cameras.main.shake(140, 0.003);
      this.hint = great ? 'UNLUCKY! SAME SPOT, HIGHER XG' : advice(play);
      this.sfx('goal-miss');
    }
    this.updateHud();
  }

  // A shootout kick decided, from either side.
  private onPenalty(outcome: Outcome) {
    // A keeper who never swiped stayed in the middle.
    if (this.tour && this.saving && !this.dive)
      this.tour.dive(this.tourRound, null);
    const scored = outcome === 'goal';
    let title: string;
    let good: boolean; // for the player
    if (this.saving) {
      this.faced++;
      if (scored) this.conceded++;
      const saved = outcome === 'saved';
      if (saved) this.greatSaves++;
      good = !scored;
      title = scored ? 'THEY SCORE' : saved ? 'SAVED!' : 'THEY MISSED';
      this.penThem.push(scored ? 'goal' : 'miss');
    } else {
      good = scored;
      this.penYou.push(scored ? 'goal' : 'miss');
      title = scored
        ? 'GOAL!'
        : outcome === 'saved'
          ? 'SAVED'
          : BANNER[outcome];
      if (scored) {
        this.goals++;
        this.fastestGoalKmh = Math.max(this.fastestGoalKmh, this.shotKmh);
        this.measure('first_goal');
        this.bestStreak = Math.max(this.bestStreak, ++this.streak);
      } else this.streak = 0;
    }
    // A won shootout's score is its leaderboard value; the HUD shows goals.
    if (!this.practice && this.runState() === 'won')
      this.score = penaltyScore(this.goals - this.conceded, this.greatSaves);
    const timing = !this.saving
      ? ''
      : this.tour && this.dive && this.dive.at < -FK.penaltyEarlySec
        ? 'DIVED TOO EARLY'
        : this.fooled
          ? 'DIVED TOO EARLY: THEY SAW YOU'
          : scored && this.dive && this.dive.at > FK.penaltyLateSec
            ? 'DIVED TOO LATE'
            : '';
    this.penaltyTiming = timing;
    if (!this.tour)
      this.hud?.penaltyResult(
        title,
        timing || (this.practice ? 'Unlimited practice' : ''),
        good
      );
    this.sfx(good ? 'goal-celebration' : 'goal-miss');
    this.hud?.flash(good);
    if (!this.reducedMotion.matches) this.cameras.main.shake(180, 0.004);
    this.updateHud();
  }

  // The Infinity milestone the goal just scored reached, if any.
  private milestone() {
    const c = this.challenge;
    if (!c || c.mode !== 'infinity') return null;
    const before = infinitySkill(this.goals - 1);
    const after = infinitySkill(this.goals);
    if (after !== before) return `NOW ${after}!`;
    if (this.goals % 10 === 0) return `${this.goals} GOALS!`;
    const level = freeKickRoundLevel(c, this.goals);
    if (level > freeKickRoundLevel(c, this.goals - 1)) return `LEVEL ${level}!`;
    return null;
  }

  private endKick() {
    this.setPhase('next');
    if (this.tour) {
      if (this.tourReplay) {
        this.tourPending = null;
        this.tourContinue = false;
        this.tour.watched(this.tourShown);
      }
      this.clearKick();
      return;
    }
    if (
      this.challenge
        ? this.runState() !== 'open'
        : !this.practice && this.lives <= 0
    ) {
      this.gameOver();
      return;
    }
    const goal = this.play?.outcome === 'goal';
    const half = (FK.fadeSec * 1000) / 2;
    const main = this.cameras.main;
    main.fadeOut(half, 0x1d, 0x2b, 0x53);
    main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      // Every shootout kick is set up afresh.
      this.newKick(!this.setup.penalty && (this.practice || !goal));
      main.fadeIn(half, 0x1d, 0x2b, 0x53);
    });
  }

  // A tournament kick is over: back to the spot, waiting for the next.
  private clearKick() {
    const half = (FK.fadeSec * 1000) / 2;
    const main = this.cameras.main;
    main.fadeOut(half, 0x1d, 0x2b, 0x53);
    main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.play = this.strike = this.dive = this.diving = null;
      this.saving = false;
      this.tourReplay = false;
      this.resultFx.hide();
      this.stage?.setKick(this.cam);
      this.setPhase('wait');
      main.fadeIn(half, 0x1d, 0x2b, 0x53);
    });
  }

  private gameOver() {
    if (this.practice) return;
    this.measure('completed');
    this.finishJourney(false);
    this.setPhase('over');
    this.sfx('match-over');
    this.music?.stop();
    this.showCard();
  }

  private prepareJourney(rematch: boolean) {
    this.journeyStartedAt = null;
    if (this.playground || this.tour || this.searchPractice) {
      this.journey = null;
      return;
    }
    this.journey = createMatchJourney(
      freeKickJourneySettings(
        freeKickChallenge(),
        this.practice,
        this.setup.level.level,
        rematch
      ),
      sendJourney
    );
  }
  private beginJourney() {
    if (!this.journey || this.journeyStartedAt !== null) return;
    this.journeyStartedAt = this.clock;
    this.journey.start();
  }
  private finishJourney(quit: boolean) {
    if (!this.journey || this.journeyStartedAt === null) return;
    this.journey.end(
      freeKickJourneyResult(
        this.practice,
        this.runState() === 'won',
        this.goals,
        // (A shootout reports the computer's goals as those against.)
        this.challenge?.mode === 'penalty'
          ? this.goals + this.conceded
          : this.shots,
        this.score,
        this.clock - this.journeyStartedAt,
        quit,
        this.challenge ? endlessJourney(this.challenge) : undefined,
        this.challenge?.mode === 'penalty'
      )
    );
  }

  private restart() {
    this.finishJourney(true);
    if (this.resultScreen) {
      this.resultScreen.destroy();
      this.resultScreen = null;
      this.input.keyboard?.addCapture('ESC');
    }
    this.records = new FreeKickRecords();
    this.shots = this.shotKmh = this.fastestGoalKmh = 0;
    this.runStartedAt = 0;
    this.measure('rematch_tap');
    this.measure = this.ranked ? playAttempt('freekick') : () => {};
    this.score = this.goals = this.streak = this.bestStreak = 0;
    this.penYou = [];
    this.penThem = [];
    this.xgTotal = this.greatSaves = this.shotXg = 0;
    this.conceded = this.faced = 0;
    this.lives = this.maxLives;
    this.hint = '';
    this.sfx('match-start');
    this.newKick(false);
    this.prepareJourney(true);
    this.music?.play();
    if (this.searchPractice) {
      this.setOverlay(null);
      return;
    }
    this.introPending = true;
    this.setOverlay('details');
  }

  // ---- Input --------------------------------------------------------------

  private ballLayout() {
    const { spot } = this.setup;
    this.cam.project(spot.x, spot.y, R, at);
    const radius = R * at.scale;
    return {
      x: at.x,
      y: at.y,
      radius: radius * 0.86,
      frame: Math.max(48, radius + 9),
    };
  }

  // The strike the ball dot makes: the side of the ball you pick is the way
  // the ball curls, from either side of it (the kicker then uses the leg
  // that reaches that half; there is no sprite for it, so it is the same
  // run and strike). The rules' contact point is the opposite: striking the
  // right of the ball bends it left.
  private footContact() {
    return ballContact(-this.contact.x, this.contact.y);
  }

  private controlsLayout() {
    return freeKickControls(this.scale.width, this.scale.height);
  }

  // SIDE: only the kicker swaps sides of the ball (kept on the device); the
  // camera and controls stay put.
  private switchSide() {
    if (this.phase !== 'aim' || this.overlay !== null) return;
    this.side = this.side > 0 ? -1 : 1;
    try {
      localStorage.setItem(SIDE_KEY, this.side > 0 ? 'right' : 'left');
    } catch {
      // the choice only lasts this session
    }
  }

  private contactLayout() {
    return this.controlsLayout().contact;
  }

  private powerLayout() {
    return this.controlsLayout().power;
  }

  private swipeHintLayout() {
    // Above hud.ts's hint and Change side at the bottom centre.
    return { y: this.scale.height - 250, height: 90 };
  }

  private onDown(
    pointer: Phaser.Input.Pointer,
    over: Phaser.GameObjects.GameObject[]
  ) {
    if (
      this.overlay !== null ||
      this.editing ||
      this.practicePanel !== null ||
      this.gesture ||
      this.tourGate !== null ||
      over.length > 0
    )
      return;
    // (A swipe may start just before the run-up; it counts on release.)
    if (
      this.saving &&
      (this.phase === 'ready' ||
        this.phase === 'runup' ||
        this.phase === 'flight')
    ) {
      if (this.dive) return;
      this.gesture = { id: pointer.id, mode: 'dive' };
      this.swipe = [{ x: pointer.x, y: pointer.y }];
      return;
    }
    if (this.phase !== 'aim') return;
    const mode = freeKickGesture(pointer, this.controlsLayout());
    if (!mode) return;
    this.gesture = { id: pointer.id, mode };
    this.swipeTrailUntil = 0;
    if (mode === 'swipe') this.swipe = [{ x: pointer.x, y: pointer.y }];
    else this.onMove(pointer);
  }

  private onMove(pointer: Phaser.Input.Pointer) {
    if (pointer.id !== this.gesture?.id) return;
    if (this.gesture.mode === 'contact') {
      const ball = this.contactLayout();
      this.contact = ballContact(
        (pointer.x - ball.x) / ball.radius,
        (pointer.y - ball.y) / ball.radius
      );
      this.band = powerBand(this.setup, this.footContact());
      return;
    }
    if (this.gesture.mode === 'power') {
      const slider = this.powerLayout();
      this.power = Phaser.Math.Clamp(
        (slider.bottom - pointer.y) / (slider.bottom - slider.top),
        0,
        1
      );
      return;
    }
    this.swipe.push({ x: pointer.x, y: pointer.y });
    // Preserve the launch chord's first point and bound the visual trail.
    if (this.swipe.length > 96) this.swipe.splice(1, 1);
  }

  private onUp(pointer: Phaser.Input.Pointer) {
    if (pointer.id !== this.gesture?.id) return;
    if (pointer.event?.type === 'touchcancel') {
      this.cancelGesture(pointer);
      return;
    }
    this.onMove(pointer);
    const { mode } = this.gesture;
    this.gesture = null;
    if (mode === 'dive') {
      this.takeDive();
      return;
    }
    if (mode !== 'swipe' || this.phase !== 'aim') return;
    this.swipeTrailUntil = this.clock + 0.35;
    const swipe = readSwipe(this.swipe);
    if (swipe)
      this.shoot(
        curvedStrike(
          this.setup.spot,
          {
            power: this.power,
            contact: this.footContact(),
            targetY: this.aimTarget(swipe),
          },
          swipeBow(this.swipe)
        )
      );
  }

  private resetGesture() {
    this.gesture = null;
    this.swipe = [];
    this.swipeTrailUntil = 0;
    this.swipeTrail.clear();
  }

  private cancelGesture(pointer: Phaser.Input.Pointer) {
    if (pointer.id === this.gesture?.id) this.resetGesture();
  }

  // ---- Frame --------------------------------------------------------------

  override update(_time: number, deltaMs: number) {
    if (!this.practice && this.challenge?.mode === 'custom' && this.scoreText)
      this.updateHud();
    this.syncHud();
    if (this.overlay !== null && !this.tour) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    this.clock += dt;
    if (!this.stage) return;
    this.tourTick();
    if (
      this.phase === 'ready' &&
      this.tourGate === null &&
      this.clock - this.phaseAt >=
        (this.tour ? TOURNAMENT.keeperReadySec : FK.penaltyReadySec)
    )
      this.setPhase('runup');
    if (this.phase === 'runup' && this.clock - this.phaseAt >= FK.runupSec)
      this.strikeBall();
    if (this.phase === 'aim' && this.xgEstimate && !this.xgEstimate.ready) {
      this.xgEstimate.step(FK.xgStepSamples);
      if (this.xgEstimate.ready) this.updateXgText();
    }
    if (this.phase === 'flight') this.fly(dt);
    if (this.play?.outcome) this.stage.fadeTrail(dt);
    this.drawWorld();
    this.drawControls();
    this.drawSwipeTrail();
  }

  private drawWorld() {
    const stage = this.stage;
    if (!stage) return;
    const play = this.play;
    const { spot } = this.setup;
    const k =
      play && !this.reducedMotion.matches
        ? 1 +
          (FK.flightZoom - 1) * smooth(Math.min(1, play.t / FK.flightZoomSec))
        : 1;
    this.cam.zoom(k, this.zoomAnchor.x, this.zoomAnchor.y);

    const alpha = this.acc / STEP;
    const b = play?.ball;
    const p = this.prevBall;
    const ball = b
      ? {
          x: p.x + (b.x - p.x) * alpha,
          y: p.y + (b.y - p.y) * alpha,
          z: p.z + (b.z - p.z) * alpha,
        }
      : { x: spot.x, y: spot.y, z: R };
    const goal = play?.outcome === 'goal';
    // A dive begun before the strike plays on while the computer runs up.
    const diveSec = this.clock - this.phaseAt - FK.runupSec;
    if (!play && this.diving) settleKeeper(this.diving, diveSec);
    stage.render(this.cam, this.setup, play, {
      rival: this.saving,
      ...(!play && this.diving
        ? { keeper: this.diving, keeperSec: diveSec }
        : {}),
      ball,
      ballAge: play ? play.t : Infinity,
      kicker: this.kickerPose(),
      timeSec: this.clock,
      goalFlash:
        goal && Math.floor((this.clock - this.outcomeAt) * 8) % 2 === 0,
    });
    this.resultFx.update(
      this.clock - this.outcomeAt,
      FK.resultSec,
      this.scale.width,
      this.scale.height,
      this.reducedMotion.matches
    );
    if (this.penaltyCelebration) {
      const config = startingConfig();
      this.penaltyCelebration.update(
        {
          active: this.phase === 'flight' && play?.outcome != null,
          age: this.clock - this.outcomeAt,
          team: null,
          tag: this.penaltyTiming,
          kmh: 0,
          personalBest: false,
          result:
            play?.outcome === 'goal'
              ? 'goal'
              : play?.outcome === 'saved'
                ? 'saved'
                : 'missed',
        },
        { home: config.home, away: config.away }
      );
    }
  }

  // Waiting behind and left of the ball, the run-up, the follow-through,
  // and a celebration after a goal. The strike sheet faces screen-left, so
  // he is drawn mirrored on the ball's left; a left-curl strike (the
  // rules' contact right of centre) flips the sprite again from the moment
  // of the shot.
  private kickerPose() {
    // The computer always runs up from the same side.
    const kickerSide = this.saving ? 1 : this.side;
    const flip = kickerSide < 0;
    const curlLeft = (this.strike?.contact.x ?? 0) > 0;
    const strike = (run: number | null, play: number | null) => {
      const k = kickerFrame(run, play, curlLeft);
      return { frame: k.frame, flip: flip !== k.mirror };
    };
    const { spot } = this.setup;
    const dx = GOAL_X - spot.x;
    const dy = GOAL_Y - spot.y;
    const d = Math.hypot(dx, dy);
    const ux = dx / d;
    const uy = dy / d;
    const place = (back: number, side: number) => ({
      x: spot.x - ux * back - uy * side,
      y: spot.y - uy * back + ux * side,
    });
    const startSide = kickerSide * FK.kickerStartSide;
    const contactSide = kickerSide * FK.kickerContactSide;
    const start = place(FK.kickerStartBack, startSide);
    if (this.phase === 'runup') {
      const t = Math.min(1, (this.clock - this.phaseAt) / FK.runupSec);
      const run = runupShares(t);
      return {
        ...place(
          FK.kickerStartBack +
            (FK.kickerContactBack - FK.kickerStartBack) * run.back,
          startSide + (contactSide - startSide) * run.side
        ),
        ...strike(t, null),
      };
    }
    const play = this.play;
    if (!play) return { ...start, ...strike(null, null) };
    // On after the strike toward the goal (the way the curve ends), easing
    // to a stop.
    const follow = FK.kickerFollow * (1 - Math.exp(-Math.min(play.t, 0.4) * 9));
    const pose = place(FK.kickerContactBack - follow, contactSide);
    const since = this.clock - this.outcomeAt;
    if (play.outcome === 'goal' && since > 0.3)
      return {
        ...pose,
        frame: `celebrate_a${1 + (Math.floor(since * 6) % 6)}`,
        flip,
      };
    return { ...pose, ...strike(null, play.t) };
  }

  private drawLaunchArrow(
    ball: ReturnType<FreeKickScene['ballLayout']>,
    swipe: Swipe,
    ready: boolean
  ) {
    const g = this.aimGuide;
    const targetY = this.aimTarget(swipe);
    this.cam.project(GOAL_X, targetY, BAR_Z * FK.aimHeight, at);
    const angle = Math.atan2(at.y - ball.y, at.x - ball.x);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const start = ball.frame / Math.max(Math.abs(dx), Math.abs(dy)) + 8;
    const x = ball.x + (start + 106) * dx;
    const y = ball.y + (start + 106) * dy;
    const color = ready ? PAL.yellow : PAL.white;
    const layers: [number, number, number][] = [
      [PAL.ink, 13, 15],
      [color, 6, 10],
    ];
    for (const [ink, width, head] of layers) {
      // A shaft that widens toward the head.
      drawRibbon(
        [
          {
            x: ball.x + start * dx,
            y: ball.y + start * dy,
            w: width * 0.2,
            a: 1,
          },
          { x, y, w: width * 0.6, a: 1 },
        ],
        [[1, ink, 1]],
        () => g
      );
      g.fillStyle(ink).fillTriangle(
        x + head * dx,
        y + head * dy,
        x - 13 * dx - head * dy,
        y - 13 * dy + head * dx,
        x - 13 * dx + head * dy,
        y - 13 * dy - head * dx
      );
    }
    const labelX = Phaser.Math.Clamp(x, 145, this.scale.width - 145);
    g.fillStyle(PAL.ink, 0.9).fillRoundedRect(labelX - 123, y - 54, 246, 30, 7);
    this.launchLabel
      .setPosition(labelX, y - 47)
      .setTint(color)
      .setVisible(true);
  }

  private drawSwipeHint(swiping: boolean, ready: boolean) {
    // This is a hint, not a button: the clear pitch to the right accepts swipes.
    this.swipeLabel
      .setTint(ready ? PAL.yellow : PAL.white)
      .setText(
        ready
          ? 'RELEASE TO SHOOT'
          : swiping
            ? 'KEEP SWIPING'
            : 'SWIPE AT THE GOAL'
      );
  }

  private drawSwipeTrail() {
    const g = this.swipeTrail.clear();
    const dragging =
      this.gesture?.mode === 'swipe' || this.gesture?.mode === 'dive';
    const alpha = dragging
      ? 1
      : Phaser.Math.Clamp((this.swipeTrailUntil - this.clock) / 0.35, 0, 1);
    if (alpha <= 0 || this.swipe.length < 2) return;
    // A smooth, tapered stroke: thin where the finger started.
    const line = smoothLine(smoothLine(this.swipe));
    const last = line.length - 1;
    drawRibbon(
      line.map((p, i) => ({
        x: p.x,
        y: p.y,
        w: 7 * (0.25 + (0.75 * i) / last),
        a: alpha * (0.2 + (0.8 * i) / last),
      })),
      [
        [2.4, PAL.blue, 0.2],
        [1.2, PAL.blue, 0.55],
        [0.5, PAL.white, 0.95],
      ],
      () => g
    );
  }

  // While the computer takes its penalty: how to dive, and its eyes.
  private drawKeeping() {
    const watching =
      this.phase === 'ready' ||
      this.phase === 'runup' ||
      (this.phase === 'flight' && !this.play?.outcome);
    this.sideButton.setVisible(false);
    this.swipeLabel.setVisible(watching);
    this.hintText.setVisible(watching);
    if (!watching) return;
    this.swipeLabel
      .setTint(this.dive ? PAL.yellow : PAL.white)
      .setText(
        this.dive
          ? 'DIVING!'
          : this.phase === 'ready'
            ? 'GET READY TO SAVE'
            : 'SWIPE AS THEY KICK'
      );
    const seen = this.botKick;
    this.hintText.setText(seen ? hintText(seen.hint) : '');
    this.hintText.setTint(PAL.yellow);
  }

  private drawControls() {
    const g = this.controls.clear();
    this.aimGuide.clear();
    const playing = this.overlay === null;
    const previewButton =
      this.tourPending !== null &&
      this.phase === 'wait' &&
      !this.tourContinue;
    const show =
      playing &&
      this.phase === 'aim' &&
      !this.editing &&
      this.tourGate === null;
    this.pauseButton.setVisible(playing && !this.playground && !this.tour);
    this.infoButton.setVisible(
      playing &&
        !this.playground &&
        !previewButton &&
        this.tour?.view.status !== 'ready'
    );
    this.soundButton.setVisible(playing && !this.playground && !previewButton);
    const swiping = this.gesture?.mode === 'swipe';
    // (A tournament replay has no side to change.)
    this.sideButton.setVisible(
      playing && !this.editing && (!this.tour || show)
    );
    const practiceUi =
      this.practice &&
      !this.playground &&
      this.overlay === null &&
      this.practicePanel === null &&
      this.phase === 'aim';
    this.nextButton.setVisible(practiceUi);
    this.setupButton.setVisible(practiceUi);
    this.contactStyle.setVisible(show);
    this.contactBall?.setVisible(show);
    this.powerLabel.setVisible(show);
    this.powerValue.setVisible(show);
    this.swipeLabel.setVisible(show);
    this.launchLabel.setVisible(false);
    this.hintText.setVisible(show && !swiping);
    if (!playing) return;
    if (this.tour && this.phase === 'wait') {
      // The HUD owns the waiting message; don't repeat it on the canvas.
      return;
    }
    if (this.saving) {
      this.drawKeeping();
      return;
    }
    this.hintText.setTint(PAL.white);
    if (!show) return;

    const ball = this.contactLayout();
    const ready = swiping ? readSwipe(this.swipe) : null;
    const direction = ready ?? (swiping ? readSwipe(this.swipe, 8) : null);
    if (direction)
      this.drawLaunchArrow(this.ballLayout(), direction, ready !== null);
    this.drawSwipeHint(swiping, ready !== null);

    const { x, y, radius, frame } = ball;
    this.contactBall?.setPosition(x, y).setDisplaySize(radius * 2, radius * 2);
    // The post preview's look: a square gold outline over the court.
    g.lineStyle(
      4,
      THEME.gold,
      this.gesture?.mode === 'contact' ? 1 : 0.85
    ).strokeRect(x - frame, y - frame, frame * 2, frame * 2);
    const dotX = x + this.contact.x * radius;
    const dotY = y + this.contact.y * radius;
    g.fillStyle(THEME.ink).fillRect(dotX - 11, dotY - 11, 22, 22);
    g.fillStyle(THEME.gold).fillRect(dotX - 7, dotY - 7, 14, 14);
    const foot = this.footContact();
    const curl = foot.x > 0 ? 'LEFT' : 'RIGHT';
    const curls = Math.abs(foot.x) >= 0.25;
    const style =
      this.contact.y >= 0.25
        ? 'CHIP'
        : this.contact.y <= -0.25
          ? 'LOW DRIVE'
          : '';
    const curlLabel = `CURL ${curl}`;
    this.contactStyle
      .setText(
        curls
          ? style
            ? `${style}\n${curlLabel}`
            : curlLabel
          : style || 'POWER SHOT'
      )
      .setPosition(x, y + frame + 12);

    const { x: sx, top, bottom } = this.powerLayout();
    const yOf = (power: number) => bottom - (bottom - top) * power;
    const handle = yOf(this.power);
    // A cream outline and a gold fill, over the court (no backing).
    g.lineStyle(4, THEME.cream, 0.4).strokeRect(
      sx - 55,
      top - 54,
      110,
      bottom - top + 112
    );
    g.fillStyle(THEME.cream, 0.15).fillRect(sx - 14, top, 28, bottom - top);
    g.fillStyle(THEME.gold).fillRect(sx - 14, handle, 28, bottom - handle);
    const band = this.band;
    if (band)
      g.fillStyle(PAL.green).fillRect(
        sx + 26,
        yOf(band.hi),
        6,
        Math.max(4, yOf(band.lo) - yOf(band.hi))
      );
    if (this.lastPower !== null)
      g.fillStyle(PAL.orange).fillRect(sx - 36, yOf(this.lastPower) - 2, 10, 4);
    g.fillStyle(THEME.ink).fillRect(sx - 26, handle - 11, 52, 22);
    g.fillStyle(
      this.gesture?.mode === 'power' ? THEME.gold : THEME.cream
    ).fillRect(sx - 23, handle - 8, 46, 16);
    this.powerValue.setText(`${Math.round(this.power * 100)}%`);
  }

  // ---- HUD ----------------------------------------------------------------

  private buildHud() {
    const text = (size: number, color: number = PAL.white) =>
      pixelText(this, 0, 0, '', size, color).setDepth(HUD);
    this.scoreLabel = text(2, PAL.lightGray).setText(
      this.practice ? 'PRACTICE GOALS' : this.challenge ? 'POINTS' : 'SCORE'
    );
    this.scoreText = text(6);
    this.streakText = text(3, PAL.yellow);
    this.kickText = text(3).setOrigin(0.5, 0);
    this.xgText = text(2, PAL.yellow).setOrigin(0.5, 0);
    // (Above the control graphics, which draw its backing.)
    this.hintText = text(2)
      .setOrigin(0.5, 1)
      .setDepth(HUD + 3);
    // hud.ts draws these readouts; the texts keep their values for it.
    for (const readout of [
      this.scoreLabel,
      this.scoreText,
      this.streakText,
      this.kickText,
      this.xgText,
      this.hintText,
    ])
      readout.setAlpha(0);
    this.resultFx = new ResultFx(this, HUD + 5);
    this.penaltyCelebration = this.tour ? new GoalCelebration(this, true) : null;
    this.penaltyCelebration?.root.setDepth(HUD + 5);
    this.aimGuide = this.add.graphics().setDepth(HUD);
    this.controls = this.add.graphics().setDepth(HUD + 2);
    this.swipeTrail = this.add.graphics().setDepth(HUD + 4);
    const label = (size: number, color: number) =>
      text(size, color)
        .setDepth(HUD + 3)
        .setOrigin(0.5, 0)
        .setVisible(false);
    this.contactStyle = label(1.5, THEME.gold).setCenterAlign();
    this.powerLabel = label(2, PAL.white).setText('POWER');
    this.powerValue = label(3, THEME.gold);
    this.swipeLabel = label(3, PAL.white).setOrigin(0.5);
    this.launchLabel = label(2, PAL.white).setText('LAUNCH DIRECTION');

    this.infoButton = new TextButton(
      this,
      0,
      0,
      '',
      () => this.setOverlay('details'),
      {
        width: 72,
        height: 64,
        icon: 'info',
        outline: true,
      }
    ).setDepth(HUD + 2);
    this.pauseButton = new TextButton(
      this,
      0,
      0,
      '',
      () => this.setOverlay('pause'),
      {
        width: 72,
        height: 64,
        icon: 'pause',
        outline: true,
      }
    ).setDepth(HUD + 2);

    this.sideButton = new TextButton(
      this,
      0,
      0,
      'CHANGE SIDE',
      () => this.switchSide(),
      { width: 220, height: 52, textSize: 2, fill: PAL.darkGray }
    )
      .setDepth(HUD + 2)
      // Its visibility still says when Change side is offered (hud.ts).
      .setAlpha(0)
      .disableInteractive();

    // Practice (user request, 2026-11-11): move on and change the setup
    // without the pause menu.
    this.nextButton = new TextButton(
      this,
      0,
      0,
      'NEW SPOT',
      () => this.nextPractice(),
      { width: 220, height: 52, textSize: 2, fill: PAL.blue }
    )
      .setDepth(HUD + 2)
      .setVisible(false);
    this.setupButton = new TextButton(
      this,
      0,
      0,
      'SETUP',
      () => this.openPracticePanel(),
      { width: 220, height: 52, textSize: 2, fill: PAL.darkGray }
    )
      .setDepth(HUD + 2)
      .setVisible(false);

    // One master sound switch, as in the match.
    setSoundMuted(this.sound, soundMuted());
    this.soundButton = new TextButton(
      this,
      0,
      0,
      '',
      () => {
        setSoundMuted(this.sound, !soundMuted());
        this.music?.setMuted(soundMuted());
        drawSound();
      },
      { width: 72, height: 64, outline: true }
    );
    this.soundButton.setDepth(HUD + 2);
    const speaker = this.add.graphics();
    this.soundButton.add(speaker);
    const drawSound = () => {
      speaker.clear();
      const mute = soundMuted();
      speaker.fillStyle(mute ? PAL.lightGray : 0xf5f7ed);
      const rows = [
        '....#......',
        '...##..#...',
        '.####...#..',
        '.####...#..',
        '.####...#..',
        '...##..#...',
        '....#......',
      ];
      rows.forEach((row, y) =>
        [...row].forEach((pixel, x) => {
          if (pixel === '#' && (x < 5 || !mute))
            speaker.fillRect((x - 5) * PX, (y - 3) * PX, PX, PX);
        })
      );
      if (mute) {
        speaker.fillStyle(PAL.red);
        for (let i = 0; i < 7; i++)
          speaker.fillRect((i - 3) * PX, (3 - i) * PX, PX, PX);
      }
      this.soundButton.setFill(mute ? PAL.darkGray : PAL.darkGreen);
    };
    drawSound();
  }

  // Places the HUD for the current view size and reframes the kick.
  private layout() {
    this.resetGesture();
    const W = this.scale.width;
    this.scoreLabel.setPosition(24, 24);
    this.scoreText.setPosition(24, 44);
    this.streakText.setPosition(24, 100);
    this.kickText.setPosition(W / 2, 132);
    this.xgText.setPosition(W / 2, 166);
    const pad = this.swipeHintLayout();
    this.swipeLabel.setPosition(W / 2, pad.y + pad.height / 2);
    this.hintText.setPosition(W / 2, pad.y - 14);
    const slider = this.powerLayout();
    this.powerLabel.setPosition(slider.x, slider.top - 39);
    this.powerValue.setPosition(slider.x, slider.bottom + 19);
    // As the match's HUD: pause at the right, i left of it, sound left of i.
    this.pauseButton.setPosition(W - 60, 56);
    this.sideButton.setPosition(W / 2, pad.y - 70);
    // Practice: under the goals count, top left.
    this.setupButton.setPosition(24 + 110, 176);
    this.nextButton.setPosition(24 + 110, 238);
    this.infoButton.setPosition(W - 144, 56);
    this.soundButton.setPosition(W - 228, 56);
    // Up to five a row, right to left; a challenge's extra lives wrap below.
    this.lifeIcons.forEach((icon, i) => {
      const j = this.maxLives - 1 - i;
      icon
        .setPosition(W - 288 - (j % 5) * 44, 56 + Math.floor(j / 5) * 44)
        .setScale(36 / 64);
    });
    if (this.stage) this.frameCamera();
    if (this.phase === 'over' && !this.resultScreen) this.showCard();
  }

  // The match's flow (HudScene.setOverlay): closing the first-entry
  // briefing from page 1 shows how to play first, unless `skipIntro`
  // (page 1's START GAME); any other close resumes play.
  private setOverlay(which: FreeKickOverlay, skipIntro = false) {
    if (this.phase === 'loading' || this.phase === 'over' || !this.stage)
      return;
    if (which !== null && this.practicePanel) this.closePracticePanel();
    if (
      which === null &&
      this.introPending &&
      this.overlay !== 'help' &&
      !skipIntro
    )
      which = 'help';
    else if (which === null) {
      if (this.introPending) {
        this.beginJourney();
        if (this.ranked && this.challenge?.mode === 'custom')
          this.records.start();
      }
      this.introPending = false;
    }
    const previous = this.overlay;
    this.overlay = which;
    // Releasing a held control while opening/closing a panel cannot shoot.
    this.resetGesture();
    this.drawControls();
    this.pauseMenu?.show(which === 'pause', false);
    if ((which === 'details' || which === 'help') && this.infoMenu) {
      const menu = this.infoMenu;
      menu.show(which, {
        challenge: this.challenge ?? freeKickChallenge(),
        level: this.setup.level.level,
        metres: Math.round(this.setup.distance / FK.pxPerMetre),
        lives: this.lives,
        practice: this.practice,
        custom: this.custom,
        saving: this.saving,
        intro: this.introPending,
        target: Boolean(this.setup.aim),
        penalty: Boolean(this.setup.penalty),
        hasWall: this.setup.wall.men.length > 0 || this.setup.wall.lyer,
        tournament: this.tour
          ? this.tour.view.friendly
            ? 'friendly'
            : 'ranked'
          : this.searchPractice
            ? 'bot'
            : undefined,
      });
      if (which === 'details' && previous !== 'help') {
        menu.setArtwork('');
        this.captureInfoCourt(menu);
      }
    } else this.infoMenu?.hide();
    if (this.tour) return;
    if (which !== null) {
      this.tweens.pauseAll();
      this.music?.pause();
    } else {
      this.tweens.resumeAll();
      if (!document.hidden) this.music?.resume();
    }
  }

  // The header uses the current court, including the ring, goal and kits.
  private captureInfoCourt(menu: ReturnType<typeof createFreeKickInfo>) {
    const { width: viewWidth, height: viewHeight } = this.game.canvas;
    this.cam.project(GOAL_X, GOAL_Y, BAR_Z / 2, at);
    const width = Math.min(viewWidth, Math.round(viewHeight * 0.65));
    const height = Math.round(width * 0.34);
    if (width < 1 || height < 1) return;
    const x = Phaser.Math.Clamp(
      Math.round(at.x - width / 2),
      0,
      viewWidth - width
    );
    const y = Phaser.Math.Clamp(
      Math.round(at.y - height * 0.36),
      0,
      viewHeight - height
    );
    this.game.renderer.snapshotArea(
      x,
      y,
      width,
      height,
      (image) => {
        if (
          image instanceof HTMLImageElement &&
          menu.root.isConnected &&
          this.overlay !== null
        )
          menu.setArtwork(image.src);
      },
      'image/webp',
      0.86
    );
  }

  // ---- Practice: move on, and the in-game setup panel --------------------

  // NEW SPOT (random spots), or the next picked Challenge round / Infinity
  // kick (a Challenge's rounds wrap round).
  private nextPractice() {
    if (!this.practice || this.playground) return;
    if (this.phase !== 'aim') return;
    this.hint = '';
    const config = freeKickChallenge();
    if (this.practiceRound !== null && config.mode !== 'penalty')
      this.practiceRound = endlessFreeKick(config)
        ? this.practiceRound + 1
        : (this.practiceRound + 1) % Math.max(1, config.goals);
    this.newKick(false);
  }

  private applyPractice(round: number | null, level: number) {
    this.practiceRound = round;
    this.practiceLevel = practiceLevel(level);
    this.hint = '';
    this.newKick(false);
  }

  // A slide-up sheet over the bottom of the view: what to practise (random
  // spots or a picked kick) and the level, applied as soon as they change.
  private openPracticePanel() {
    const host = document.getElementById('freekick');
    if (!host || this.practicePanel || this.phase !== 'aim') return;
    this.resetGesture();
    const config = freeKickChallenge();
    const picks = practicePicks(config);
    const panel = document.createElement('section');
    panel.className = 'fk-practice-sheet';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Practice setup');
    panel.innerHTML =
      '<header><strong class="fk-ps-title"></strong><button type="button" class="casual-button fk-ps-done"></button></header><label class="fk-ps-row"><span class="fk-ps-label">PRACTISE</span><select class="fk-ps-pick"></select></label><label class="fk-ps-row fk-ps-level-row"><span class="fk-ps-label">LEVEL</span><select class="fk-ps-level"></select></label>';
    const get = <T extends HTMLElement>(selector: string) =>
      panel.querySelector<T>(selector);
    const title = get('.fk-ps-title');
    const done = get<HTMLButtonElement>('.fk-ps-done');
    const pick = get<HTMLSelectElement>('.fk-ps-pick');
    const level = get<HTMLSelectElement>('.fk-ps-level');
    const levelRow = get('.fk-ps-level-row');
    if (title) pixelLabel(title, 'PRACTICE SETUP');
    if (done) pixelLabel(done, 'DONE');
    pick?.add(
      new Option(config.mode === 'penalty' ? 'SHOOTING' : 'RANDOM SPOTS', '')
    );
    for (const option of picks)
      pick?.add(new Option(option.label, String(option.round + 1)));
    if (!picks.length) pick?.closest('label')?.remove();
    for (let n = 1; n <= FK.maxLevel; n++)
      level?.add(new Option(`LEVEL ${n}`, String(n)));
    // A picked kick no longer on the list (Infinity, stepped past it) still shows.
    if (
      pick &&
      this.practiceRound !== null &&
      !picks.some((option) => option.round === this.practiceRound)
    )
      pick.add(
        new Option(
          `${config.mode === 'target' ? 'BULLSEYE' : config.mode === 'shrink' ? 'SHRINK GOAL' : endlessFreeKick(config) ? 'INFINITY GOAL' : 'CHALLENGE ROUND'} ${this.practiceRound + 1}`,
          String(this.practiceRound + 1)
        )
      );
    if (pick)
      pick.value =
        this.practiceRound === null ? '' : String(this.practiceRound + 1);
    if (level) level.value = String(this.practiceLevel);
    const sync = () => {
      if (levelRow)
        levelRow.hidden = config.mode === 'penalty' || Boolean(pick?.value);
    };
    const apply = () => {
      const picked = Number(pick?.value || 0);
      this.applyPractice(
        picked >= 1 ? picked - 1 : null,
        Number(level?.value ?? this.practiceLevel)
      );
      sync();
    };
    pick?.addEventListener('change', apply);
    level?.addEventListener('change', apply);
    done?.addEventListener('click', () => this.closePracticePanel());
    sync();
    host.append(panel);
    this.practicePanel = panel;
    this.drawControls();
    done?.focus({ preventScroll: true });
  }

  private closePracticePanel() {
    this.practicePanel?.remove();
    this.practicePanel = null;
    this.drawControls();
  }

  private quit(event: MouseEvent) {
    this.resetGesture();
    this.music?.stop();
    if (this.searchPractice) {
      this.searchPractice.exit();
      return;
    }
    if (this.phase !== 'over') {
      this.measure('quit');
      this.finishJourney(true);
    }
    if (context?.postId) {
      event.preventDefault();
      exitExpandedMode(event);
    }
  }

  // The snapshot hud.ts draws, every frame.
  private syncHud() {
    const hud = this.hud;
    if (!hud) return;
    const c = this.challenge;
    const shown =
      this.stage !== null &&
      this.overlay === null &&
      this.phase !== 'loading' &&
      this.phase !== 'over' &&
      !this.editing &&
      this.practicePanel === null &&
      this.tour?.view.status !== 'ready';
    const shootout = this.setup.penalty && !this.practice;
    const custom = c?.mode === 'custom';
    const metres = Math.round(this.setup.distance / FK.pxPerMetre);
    const facts: FreeKickHudFact[] = [];
    let line = '';
    if (!this.tour && !this.setup.penalty) {
      facts.push(
        ['Level', String(this.setup.level.level)],
        ['Distance', `${metres} m`]
      );
      if (!this.setup.aim && this.xgEstimate?.ready) {
        const xg = this.currentXg();
        facts.push(['xG', xg.toFixed(2), true]);
        if (!((this.practice && !this.playground) || custom)) {
          const next = this.streak + 1;
          line = `Goal pays ${goalPoints(xg, 0, next)}–${goalPoints(xg, 1, next)}`;
        }
      }
    }
    hud.update({
      shown,
      // Tournaments keep the details up (they carry the turn's timer), and
      // so do penalties (they say whose turn it is).
      playing:
        this.overlay === null &&
        this.phase === 'aim' &&
        !this.tour &&
        !this.setup.penalty,
      score: shootout
        ? { kind: 'shootout', you: this.goals, them: this.conceded }
        : {
            kind: 'points',
            label: this.scoreLabel.text,
            value: this.scoreText.text,
            goals:
              !c || this.practice || custom
                ? null
                : c.mode === 'infinity' ||
                    c.mode === 'shrink' ||
                    c.mode === 'target'
                  ? String(this.goals)
                  : `${this.goals}/${c.goals}`,
          },
      caption: this.searchPractice
        ? 'Practice Bot'
        : shootout
          ? ''
          : custom || (!c && this.streak >= 2)
            ? this.streakText.text
            : '',
      lives:
        c && !this.practice && !custom && !this.setup.penalty
          ? { left: Math.max(0, this.lives), total: this.maxLives }
          : null,
      kick: {
        key: String(this.kickSerial),
        tag: this.setup.penalty
          ? this.penaltyTag()
          : this.tour
            ? this.kickText.text
            : this.kickTag(),
        facts,
        line,
      },
      hint: this.hintText.visible
        ? { text: this.hintText.text, gold: this.saving }
        : null,
      side: this.sideButton.visible,
      penalty: this.setup.penalty ? this.penaltyHud() : null,
      tourCard: this.tourCard(),
      centerResult: Boolean(
        this.tour && this.phase === 'flight' && this.play?.outcome
      ),
    });
  }

  // Shoot only opens the local replay; the swipe already sent the shot.
  private tourReady() {
    if (this.tourPending !== null && this.phase === 'wait') {
      this.tourContinue = true;
      return;
    }
    if (!this.tourGate) return;
    this.tourGate = null;
  }

  // What the HUD's tournament card shows, if anything.
  private tourCard(): TourCard | null {
    const v = this.tour?.view;
    if (!v) return null;
    const seconds =
      v.awaySec === null && !this.tour?.offline ? v.secondsLeft : null;
    if (this.tourGate === 'shoot')
      return {
        kind: 'shoot',
        title: 'Your kick',
        sub: 'Tap when ready, then aim and swipe',
        seconds,
      };
    if (this.tourPending !== null && this.phase === 'wait')
      return {
        kind: this.tourContinue ? 'wait' : 'preview',
        title: this.tourContinue ? 'Waiting for the save' : 'Shoot',
        sub: this.tourContinue
          ? this.tour?.offline
            ? 'Reconnecting…'
            : v.awaySec !== null
              ? `Opponent away · you win in ${v.awaySec}s`
              : 'Your replay starts when your opponent finishes'
          : 'Watch your shot and their save attempt',
        seconds: null,
      };
    if (
      this.tourReplay &&
      (this.phase === 'runup' ||
        (this.phase === 'flight' && !this.play?.outcome))
    )
      return {
        kind: 'replay',
        title: 'Your shot',
        sub: 'Replay: did they save it?',
        seconds: null,
      };
    return null;
  }

  // A shootout turn's number in words: "Kick 3 of 5", or sudden death.
  private penaltyTurnText() {
    const turns = this.challenge?.mode === 'penalty' ? this.challenge.goals : 0;
    if (this.practice || !turns) return '';
    return this.penTurn > turns
      ? 'Sudden death'
      : `Kick ${this.penTurn} of ${turns}`;
  }

  // The role first, so the player always knows which side they are on.
  private penaltyTag() {
    const role = this.saving ? 'You save' : 'You shoot';
    if (this.tour) return `${role} · ${this.kickText.text}`;
    const turn = this.penaltyTurnText();
    return turn
      ? `${role} · ${this.saving ? 'their ' : ''}${turn.toLowerCase()}`
      : role;
  }

  private penaltyHud() {
    const c = this.challenge;
    const turns = c?.mode === 'penalty' ? c.goals : 0;
    const tracked = !this.tour && !this.practice && turns > 0;
    const next: 'you' | 'them' | null =
      this.phase === 'over' ? null : this.saving ? 'them' : 'you';
    const row = (marks: ShootoutMark[]) => {
      const length = Math.max(
        turns,
        this.penYou.length + (next === 'you' ? 1 : 0),
        this.penThem.length + (next === 'them' ? 1 : 0)
      );
      return Array.from({ length }, (_, i) => marks[i] ?? null);
    };
    const turn = this.penaltyTurnText();
    const role: FreeKickRole = this.saving ? 'save' : 'shoot';
    const v = this.tour?.view;
    const waiting = this.phase === 'wait';
    const round =
      v && v.round >= TOURNAMENT.kicksEach
        ? 'Sudden death'
        : `Kick ${(v?.round ?? 0) + 1} of ${TOURNAMENT.kicksEach}`;
    const title =
      waiting && v
        ? v.status === 'replay'
          ? 'Opponent watching'
          : v.status === 'shoot'
            ? 'Opponent shooting'
            : 'Waiting for opponent'
        : this.saving
          ? 'You’re in goal'
          : 'Your kick';
    return {
      role,
      turn: String(this.kickSerial),
      card: {
        title,
        // (The score is in the score boxes.)
        sub: this.practice
          ? 'Practice'
          : this.tour && v
            ? this.tour.offline
              ? 'Reconnecting…'
              : v.awaySec !== null
                ? `Opponent away · you win in ${v.awaySec}s`
                : `${round} · ${v.secondsLeft}s`
            : this.saving && turn.startsWith('Kick')
              ? `Their kick${turn.slice(4)}`
              : turn,
      },
      tracker: tracked
        ? {
            you: row(this.penYou),
            them: row(this.penThem),
            next,
          }
        : null,
    };
  }

  // This kick's mode and stage for the HUD (its level and distance are
  // shown beside it).
  private kickTag() {
    const c = this.challenge;
    if (this.playground)
      return `Playground · ${DIFFICULTY_LABEL[this.playground.kick.difficulty]}`;
    if (this.practice)
      return this.practiceRound !== null
        ? `Practice ${endlessFreeKick(freeKickChallenge()) ? 'goal' : 'round'} ${this.practiceRound + 1}`
        : 'Practice';
    if (!c) return this.retry ? 'Retry' : 'Free kick';
    if (c.mode === 'custom' && c.custom)
      return `Playground · ${DIFFICULTY_LABEL[c.custom.difficulty]}`;
    if (c.mode === 'infinity') return `Infinity · ${infinitySkill(this.goals)}`;
    if (c.mode === 'shrink') return shrinkLabel(this.goals);
    if (c.mode === 'target') return `Bullseye ${this.goals + 1}`;
    return `Challenge · Round ${this.goals + 1}`;
  }

  private updateHud() {
    if (this.setup.penalty) {
      this.scoreLabel.setText(
        this.practice
          ? this.saving
            ? 'PRACTICE SAVES'
            : 'PRACTICE GOALS'
          : 'YOU - THEM'
      );
      this.scoreText.setText(
        this.practice
          ? String(this.saving ? this.greatSaves : this.goals)
          : `${this.goals} - ${this.conceded}`
      );
      this.streakText.setText(
        this.practice ? '' : `PENALTY - ${this.greatSaves} SAVES`
      );
      for (const icon of this.lifeIcons) icon.setVisible(false);
      return;
    }
    const timed = !this.practice && this.challenge?.mode === 'custom';
    const elapsed = this.records.elapsedMs();
    this.scoreText.setText(
      timed
        ? elapsed === null
          ? '—'
          : finishTime(elapsed)
        : String(this.practice ? this.goals : this.score)
    );
    const multiplier = streakMultiplier(this.streak);
    this.streakText.setText(
      this.challenge
        ? this.challenge.mode === 'infinity'
          ? `INFINITY - ${this.goals} GOALS`
          : this.challenge.mode === 'shrink' || this.challenge.mode === 'target'
            ? `${this.challenge.mode.toUpperCase()} - ${this.goals} GOALS`
            : this.challenge.mode === 'custom'
              ? this.records.finishLocked
                ? 'RUN COMPLETE'
                : 'PLAYGROUND - FASTEST FINISH'
              : `GOALS ${this.goals}/${this.challenge.goals}`
        : this.streak >= 2
          ? `STREAK ${this.streak}  X${multiplier}`
          : ''
    );
    // (hud.ts shows the lives.)
    for (const icon of this.lifeIcons) icon.setVisible(false);
  }

  // Where the challenge stands after this kick.
  private challengeLine() {
    const c = this.challenge;
    if (!c) return '';
    if (c.mode === 'custom')
      return this.goals > 0
        ? 'SCORED! RUN COMPLETE'
        : this.shots === 0
          ? 'SCORE TO FINISH: TIMER KEEPS RUNNING'
          : `SHOT ${this.shots + 1} - TIMER KEEPS RUNNING`;
    if (c.mode === 'penalty') {
      const state = this.runState();
      const score = `YOU ${this.goals} - ${this.conceded} THEM`;
      return state === 'open'
        ? score
        : `${score}  ${state === 'won' ? 'YOU WIN!' : 'YOU LOSE'}`;
    }
    if (c.mode === 'shrink' || c.mode === 'target')
      return this.lives <= 0
        ? `${c.mode.toUpperCase()} RUN COMPLETE`
        : `${this.goals} GOALS - ${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`;
    if (c.mode === 'infinity' && this.lives <= 0)
      return 'INFINITY RUN COMPLETE';
    if (c.mode === 'infinity')
      return `${infinitySkill(this.goals)} - ${this.goals} GOALS - ${this.lives} LIVES LEFT`;
    const state = challengeOutcome(this.goals, this.lives, c);
    if (state === 'won') return 'CHALLENGE COMPLETE!';
    if (state === 'lost') return 'CHALLENGE FAILED';
    return `GOALS ${this.goals}/${c.goals}  ${this.lives} ${this.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`;
  }

  private showBanner(text: string, color: number, sub: string, goal: boolean) {
    this.resultFx.show(goal, text, color, sub);
  }

  private currentStats(): FreeKickStats {
    return {
      mode: this.challenge ? freeKickRankedMode(this.challenge) : 'play',
      score: this.score,
      goals: this.goals,
      shots: this.shots,
      bestStreak: this.bestStreak,
      level: this.challenge
        ? this.setup.level.level
        : levelFor(this.goals).level,
      fastestGoalKmh: this.fastestGoalKmh,
      elapsedSec: Math.floor(this.clock - this.runStartedAt),
      greatSaves: this.greatSaves,
      xg: Math.round(this.xgTotal * 100),
      ...(this.challenge?.mode === 'penalty'
        ? { xg: 0, conceded: this.conceded, faced: this.faced }
        : {}),
    };
  }

  // Results: score, goals, best streak and the best score on this device.
  private showCard() {
    if (this.practice || this.resultScreen || !this.challenge) return;
    this.resultFx.hide();
    this.hintText.setText('');
    const stats = this.currentStats();
    // Results use native controls and may open a modal dialog.
    this.input.keyboard?.removeCapture('ESC');
    this.resultScreen = freeKickResults(
      stats,
      this.records,
      () => this.restart(),
      {
        won: this.runState() === 'won',
        config: this.challenge,
      },
      this.custom,
      this.searchPractice?.exit
    );
  }
}
