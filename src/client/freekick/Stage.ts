import Phaser from 'phaser';
import { BALL, FREE_KICK as FK, PITCH } from '../../shared/tuning';
import {
  BALL_FRAMES,
  BALL_KEY,
  BALL_SHADOW_KEY,
  BALL_SHOT_FRAMES,
  BALL_TEXTURE_W,
} from '../art/ballArt';
import {
  createFreeKickCourtTextures,
  END_WALL_KEY,
  FREE_KICK_BASKETBALL,
  FREE_KICK_GROUND_KEY,
  FREE_KICK_GROUND_EXTENT,
  CAP_KEY,
  FENCE_KEY,
  GROUND_EXTENT,
} from '../art/pitchArt';
import {
  LOOKS,
  PLAYER_HAIR_TEXTURE,
  PLAYER_ORIGIN_Y,
  PLAYER_PX,
  PLAYER_SKIN_TEXTURE,
  playerTexture,
  type Kit,
  type Look,
} from '../art/playerArt';
import {
  createFreeKickHoopTexture,
  FREE_KICK_HOOP_KEY,
} from '../art/sceneryArt';
import { ProjectedPlane, type PlaneCorners } from '../render/ProjectedPlane';
import { newProjected } from '../render/Projector';
import { JERSEY_SWATCH, PAL, PX } from '../ui/palette';
import { Daylight } from './Daylight';
import type { KickCamera } from './KickCamera';
import { drawRibbon, type RibbonLayer, type RibbonPoint } from './ribbon';
import {
  BAR_Z,
  GOAL_X,
  GOAL_Y,
  goalSway,
  playSec,
  wallAt,
  POST_HALF,
  wallTop,
  type KickPlay,
  type Keeper,
  type KickSetup,
} from './rules';

// Draw order: the ground, then the far wall and fence beyond the court,
// then everything else by distance down the pitch (depth = -x), so the
// kicker covers the ball, the ball covers the wall it flies past, the
// keeper stands in front of the frame and the net is behind it all.
const DEPTH_GROUND = -10_000_000;
const DEPTH_LINES = DEPTH_GROUND + 1;
const DEPTH_FAR = -1_000_000;
const DEPTH_SKY = DEPTH_GROUND - 1;
const WALL_HEIGHT = BAR_Z / 3;
const NET_BACK_X = GOAL_X + FK.goalDepth;
const R = BALL.radius;
const NET_SHADE = 0x1d2b53; // the net's inside is shaded dark
const MAX_ROLL_PX_PER_SEC = 14 * 30; // the ball's spin frames change at most 30 times a second (as the match)

export const TRAIL_COLOR = 0xc8ff2a; // the glowing yellow-green streak ...
const TRAIL_CORE = 0xf4ffb8; // ... and its bright core
// A soft glow, the streak and its core.
const TRAIL_LAYERS: readonly RibbonLayer[] = [
  [2, TRAIL_COLOR, 0.12],
  [1.25, TRAIL_COLOR, 0.42],
  [0.5, TRAIL_CORE, 0.95],
];

const at = newProjected();
const at2 = newProjected();

type Pt = { x: number; y: number; z: number };

// A player sprite: kit body with tinted skin and hair layers on top.
class Figure {
  private readonly layers: Phaser.GameObjects.Sprite[];

  constructor(scene: Phaser.Scene, kit: Kit, look: Look) {
    this.layers = [
      scene.add.sprite(0, 0, playerTexture(kit), 'idle1'),
      scene.add.sprite(0, 0, PLAYER_SKIN_TEXTURE, 'idle1').setTint(look.skin),
      scene.add.sprite(0, 0, PLAYER_HAIR_TEXTURE, 'idle1').setTint(look.hair),
    ];
    for (const layer of this.layers) layer.setOrigin(0.5, PLAYER_ORIGIN_Y);
  }

  // `z`: height the feet are lifted off the ground (a jumping wall man).
  draw(
    cam: KickCamera,
    x: number,
    y: number,
    frame: string,
    flip = false,
    z = 0
  ) {
    cam.project(x, y, z, at);
    for (const layer of this.layers)
      layer
        .setVisible(true)
        .setFrame(frame)
        .setPosition(at.x, at.y)
        .setScale(PLAYER_PX * at.scale)
        .setFlipX(flip)
        // By distance down the pitch; side by side (the wall), the nearer
        // man covers the further.
        .setDepth(-x - at.depth * 1e-3);
  }

  hide() {
    for (const layer of this.layers) layer.setVisible(false);
  }

  fade(alpha: number) {
    for (const layer of this.layers) layer.setAlpha(alpha);
  }
}

type Cast = {
  kicker: Figure;
  rival: Figure;
  wall: Figure[];
  lyer: Figure; // lying behind the wall, against low shots
  keeper: Figure;
  ball: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
};

// What the scene tells the stage each frame besides the kick itself.
export type StagePose = {
  ball: Pt; // ball centre
  ballAge: number; // seconds since the strike (Infinity before it)
  kicker: { x: number; y: number; frame: string; flip: boolean };
  timeSec: number;
  goalFlash: boolean;
  rival?: boolean; // the other kit takes the kick (a penalty to save)
  keeper?: Keeper; // a keeper already diving before the strike ...
  keeperSec?: number; // ... at this time from it (below 0)
};

// The world of a free kick, drawn through the KickCamera: the court
// (rebuilt per kick so nothing behind the camera is drawn), chalk and
// spray marks, the goal with a rippling net, the kicker, the wall, the
// keeper, the ball and its trail.
export class Stage {
  private planes: ProjectedPlane[] = [];
  private readonly aimLayers: Phaser.GameObjects.Graphics[] = [];
  private endWalls: ((shift: number) => void)[] = [];
  private endWallShift = 0;
  private readonly daylight: Daylight;
  private readonly hoopShadows: Phaser.GameObjects.Graphics;
  private readonly hoops: Phaser.GameObjects.Image[];
  private readonly lines: Phaser.GameObjects.Graphics;
  private readonly net: Phaser.GameObjects.Graphics;
  private readonly frame: Phaser.GameObjects.Graphics;
  private readonly trailBands: Phaser.GameObjects.Graphics[];
  // The players and the ball: null until their art is in (the feed
  // preview shows the court first).
  private cast: Cast | null = null;
  private trail: Pt[] = [];
  private trailFade = 1;
  // Practice: the last shot's path, faint, until the next shot is struck.
  private ghost: Pt[] = [];
  private rolled = 0;
  private last: Pt = { x: 0, y: 0, z: 0 };
  private lastTime = 0;
  private near = 0; // nothing at a lower x is on screen

  constructor(
    private readonly scene: Phaser.Scene,
    kits?: { kicker: Kit; wall: Kit }
  ) {
    createFreeKickCourtTextures(scene);
    createFreeKickHoopTexture(scene);
    this.hoops = [0, 1].map(() =>
      scene.add
        .image(0, 0, FREE_KICK_HOOP_KEY)
        .setOrigin(26 / 30, 1)
        .setDepth(-(FREE_KICK_BASKETBALL.x0 + FREE_KICK_BASKETBALL.x1) / 2)
    );
    this.daylight = new Daylight(scene, DEPTH_SKY);
    this.hoopShadows = scene.add.graphics().setDepth(DEPTH_LINES);
    this.lines = scene.add.graphics().setDepth(DEPTH_LINES);
    this.net = scene.add.graphics().setDepth(-NET_BACK_X);
    this.frame = scene.add.graphics().setDepth(-GOAL_X);
    this.trailBands = Array.from({ length: 4 }, () =>
      scene.add.graphics().setBlendMode(Phaser.BlendModes.ADD)
    );
    if (kits) this.addCast(kits);
  }

  // The players and the ball, once their atlases and the ball texture are
  // registered (the constructor does this when given the kits).
  addCast(kits: { kicker: Kit; wall: Kit }) {
    if (this.cast) return;
    const scene = this.scene;
    const look = (i: number) =>
      LOOKS[i % LOOKS.length] ?? { skin: 0xffffff, hair: 0xffffff };
    this.cast = {
      kicker: new Figure(scene, kits.kicker, look(0)),
      rival: new Figure(scene, kits.wall, look(3)),
      wall: Array.from(
        { length: Math.max(...FK.wallMen) },
        (_, i) => new Figure(scene, kits.wall, look(i + 1))
      ),
      lyer: new Figure(scene, kits.wall, look(5)),
      keeper: new Figure(scene, 'awayKeeper', look(4)),
      shadow: scene.add.image(0, 0, BALL_SHADOW_KEY),
      ball: scene.add.image(0, 0, BALL_KEY, 'a'),
    };
  }

  hasCast() {
    return this.cast !== null;
  }

  // Rebuild the court for the camera and clear the previous flight trail.
  setKick(cam: KickCamera) {
    this.trail = [];
    this.trailFade = 1;
    for (const plane of this.planes) plane.mesh.destroy();
    this.planes = [];
    this.endWalls = [];
    this.endWallShift = 0;
    this.near = cam.nearX() - 60;
    this.buildCourt(this.near);
  }

  // Ball positions of the flight so far (call once per sim step).
  recordTrail(play: KickPlay) {
    const b = play.ball;
    const last = this.trail[this.trail.length - 1];
    if (last && Math.hypot(b.x - last.x, b.y - last.y, b.z - last.z) < 6)
      return;
    this.trail.push({ x: b.x, y: b.y, z: b.z });
  }

  // The finished flight's path, to show again as a ghost.
  lastTrail(): Pt[] {
    return [...this.trail];
  }

  setGhost(path: readonly Pt[]) {
    this.ghost = [...path];
  }

  fadeTrail(dt: number) {
    this.trailFade = Math.max(0, this.trailFade - dt / FK.trailFadeSec);
  }

  render(
    cam: KickCamera,
    setup: KickSetup,
    play: KickPlay | null,
    pose: StagePose
  ) {
    this.daylight.render(cam, pose.timeSec);
    const court = FREE_KICK_BASKETBALL;
    const hoopX = (court.x0 + court.x1) / 2;
    const shadows = this.hoopShadows.clear();
    this.hoops.forEach((hoop, index) => {
      const y = index === 0 ? court.y0 - 22 : court.y1 + 22;
      cam.project(hoopX, y, 0, at);
      cam.project(hoopX - 100, y + 65, 0, at2);
      shadows
        .lineStyle(Math.max(1, at.scale * 12), 0x263d3d, 0.42)
        .lineBetween(at.x, at.y, at2.x, at2.y);
      hoop.setPosition(at.x, at.y).setScale(1.13 * PX * at.scale);
    });
    // The low brick walls beside the goal keep to its posts as it moves.
    const shift = play ? play.goalShift : goalSway(setup, pose.timeSec);
    if (shift !== this.endWallShift) {
      this.endWallShift = shift;
      for (const move of this.endWalls) move(shift);
    }
    for (const plane of this.planes) plane.update(cam);
    this.drawLines(cam, setup);
    this.drawGoal(cam, setup.goal, shift, play, pose);
    this.drawAim(cam, setup, pose);
    if (this.cast) {
      this.drawPeople(this.cast, cam, setup, play, pose);
      this.drawBall(this.cast, cam, pose);
    }
    this.drawTrails(cam, setup, play, pose);
  }

  // Target mode: the ring on the goal line and the static obstacles, each
  // on its own layer so the ball passes in front of or behind it.
  private drawAim(cam: KickCamera, setup: KickSetup, pose: StagePose) {
    const { aim, obstacles = [] } = setup;
    const count = aim ? obstacles.length + 1 : 0;
    while (this.aimLayers.length < count)
      this.aimLayers.push(this.scene.add.graphics());
    for (const layer of this.aimLayers) layer.clear();
    const ringLayer = this.aimLayers[0];
    if (!aim || !ringLayer) return;
    const point = (x: number, y: number, z: number) => {
      cam.project(x, y, z, at);
      return new Phaser.Math.Vector2(at.x, at.y);
    };
    ringLayer.setDepth(-GOAL_X + 0.2);
    // A bullseye that breathes a little, so it reads against the net.
    const pulse = 1 + 0.05 * Math.sin(pose.timeSec * 6);
    const rings: [number, number][] = [
      [1, PAL.red],
      [0.66, PAL.white],
      [0.33, PAL.red],
    ];
    for (const [share, color] of rings) {
      const r = aim.radius * share * pulse;
      const edge = Array.from({ length: 24 }, (_, i) => {
        const a = (i / 24) * Math.PI * 2;
        return point(GOAL_X, aim.y + Math.cos(a) * r, aim.z + Math.sin(a) * r);
      });
      ringLayer
        .fillStyle(color, share === 1 ? 0.55 : 0.8)
        .fillPoints(edge, true);
      if (share === 1)
        ringLayer.lineStyle(3, PAL.yellow, 1).strokePoints(edge, true, true);
    }
    obstacles.forEach((ob, i) => {
      const g = this.aimLayers[i + 1];
      if (!g) return;
      g.setDepth(-ob.x);
      const color = JERSEY_SWATCH[aim.color];
      const box = (lo: number, hi: number, half: number, fill: number) => {
        const corners = [
          point(ob.x, ob.y - half, lo),
          point(ob.x, ob.y + half, lo),
          point(ob.x, ob.y + half, hi),
          point(ob.x, ob.y - half, hi),
        ];
        g.fillStyle(fill, 1).fillPoints(corners, true);
        g.lineStyle(2, PAL.navy, 1).strokePoints(corners, true, true);
      };
      if (ob.kind === 'board') {
        // Two ropes hold it from above.
        for (const side of [-0.8, 0.8]) {
          const from = point(ob.x, ob.y + side * ob.half, ob.top);
          const to = point(ob.x, ob.y + side * ob.half, ob.top + 220);
          g.lineStyle(2, PAL.white, 0.8).lineBetween(from.x, from.y, to.x, to.y);
        }
        box(ob.bottom, ob.top, ob.half, color);
        box((ob.bottom + ob.top) / 2 - 5, (ob.bottom + ob.top) / 2 + 5, ob.half, PAL.white);
        return;
      }
      // A training mannequin: legs, body and head, as wide as it blocks.
      box(0, ob.top * 0.35, ob.half * 0.45, PAL.navy);
      box(ob.top * 0.35, ob.top * 0.76, ob.half, color);
      box(ob.top * 0.76, ob.top, ob.half * 0.55, color);
    });
  }

  private quad(
    key: string,
    corners: PlaneCorners,
    cols: number,
    rows: number,
    uv: { u0: number; v0: number; u1: number; v1: number },
    depth: number,
    alpha = 1,
    tint = 0xffffff
  ) {
    const plane = new ProjectedPlane(this.scene, key, corners, {
      cols,
      rows,
      uv,
    });
    plane.mesh.setDepth(depth).setAlpha(alpha).setTint(tint);
    this.planes.push(plane);
    return plane;
  }

  // Street surface, fences and low masonry around the goal.
  private buildCourt(near: number) {
    const { x0, x1, y1 } = FREE_KICK_GROUND_EXTENT;
    const H = PITCH.height;
    const T = PITCH.wallThickness;
    const wh = PITCH.wallHeight;
    const v = (x: number, y: number, z: number) => ({ x, y, z });
    const u = (x: number) => (x - x0) / (x1 - x0);

    // Ground in strips, finer near the camera where perspective is steepest.
    const cuts = [near, near + 300, near + 900, x1];
    for (let i = 0; i < 3; i++) {
      const a = cuts[i] ?? near;
      const b = cuts[i + 1] ?? x1;
      this.quad(
        FREE_KICK_GROUND_KEY,
        { tl: v(a, 0, 0), tr: v(b, 0, 0), bl: v(a, y1, 0), br: v(b, y1, 0) },
        12,
        24,
        { u0: u(a), v0: 0, u1: u(b), v1: 1 },
        DEPTH_GROUND
      );
    }

    const sideEnd = GROUND_EXTENT.x1;
    const along = { u0: (near - x0) / (sideEnd - x0), u1: 1 };
    this.quad(
      CAP_KEY,
      {
        tl: v(near, -T, wh),
        tr: v(sideEnd, -T, wh),
        bl: v(near, 0, wh),
        br: v(sideEnd, 0, wh),
      },
      24,
      1,
      { ...along, v0: 0, v1: 1 },
      DEPTH_FAR
    );
    this.quad(
      END_WALL_KEY,
      {
        tl: v(near, 0, wh),
        tr: v(sideEnd, 0, wh),
        bl: v(near, 0, 0),
        br: v(sideEnd, 0, 0),
      },
      24,
      2,
      { ...along, v0: 0, v1: 1 },
      DEPTH_FAR
    );
    this.quad(
      FENCE_KEY,
      {
        tl: v(near, H, PITCH.fenceHeight),
        tr: v(sideEnd, H, PITCH.fenceHeight),
        bl: v(near, H, 0),
        br: v(sideEnd, H, 0),
      },
      24,
      2,
      { ...along, v0: 0, v1: 1 },
      DEPTH_FAR,
      0.6
    );

    // Leave the goal mouth open between two low brick walls extending to the sidelines.
    const front = GOAL_X;
    const back = front + T;
    const wallDepth = -front;
    const faceUv = {
      u0: 0,
      v0: 0,
      u1: 1,
      v1: WALL_HEIGHT / PITCH.endWallHeight,
    };
    for (const side of [-1, 1]) {
      // This side's wall, from its sideline to the post at `shift`.
      const edges = (shift: number) => {
        const inner = GOAL_Y + shift + side * POST_HALF;
        const outer = side < 0 ? 0 : H;
        return {
          inner,
          outer,
          left: Math.min(inner, outer),
          right: Math.max(inner, outer),
        };
      };
      const endFace = (y: number) => ({
        tl: v(front, y, WALL_HEIGHT),
        tr: v(back, y, WALL_HEIGHT),
        bl: v(front, y, 0),
        br: v(back, y, 0),
      });
      const face = (shift: number) => {
        const { left, right } = edges(shift);
        return {
          corners: {
            tl: v(front, left, WALL_HEIGHT),
            tr: v(front, right, WALL_HEIGHT),
            bl: v(front, left, 0),
            br: v(front, right, 0),
          },
          u0: left / H,
          u1: right / H,
        };
      };
      const cap = (shift: number) => {
        const { left, right } = edges(shift);
        return {
          corners: {
            tl: v(back, left, WALL_HEIGHT),
            tr: v(back, right, WALL_HEIGHT),
            bl: v(front, left, WALL_HEIGHT),
            br: v(front, right, WALL_HEIGHT),
          },
          u0: 0,
          u1: (right - left) / (sideEnd - x0),
        };
      };
      const ends = (['inner', 'outer'] as const).map((edge) => ({
        edge,
        plane: this.quad(
          END_WALL_KEY,
          endFace(edges(0)[edge]),
          1,
          1,
          { ...faceUv, u1: T / H },
          wallDepth,
          1,
          0xd4c5ba
        ),
      }));
      const start = face(0);
      const facePlane = this.quad(
        END_WALL_KEY,
        start.corners,
        12,
        1,
        { ...faceUv, u0: start.u0, u1: start.u1 },
        wallDepth
      );
      const top = cap(0);
      const capPlane = this.quad(
        CAP_KEY,
        top.corners,
        12,
        1,
        { u0: top.u0, v0: 0, u1: top.u1, v1: 1 },
        wallDepth
      );
      this.endWalls.push((shift) => {
        // The wall's outer end stays on its sideline.
        for (const { edge, plane } of ends)
          plane.reshape(endFace(edges(shift)[edge]), 0, T / H);
        const nextFace = face(shift);
        facePlane.reshape(nextFace.corners, nextFace.u0, nextFace.u1);
        const nextCap = cap(shift);
        capPlane.reshape(nextCap.corners, nextCap.u0, nextCap.u1);
      });
    }
  }

  // Chalk markings near the goal, and the referee's spray: a line where
  // the wall stands and an arc around the ball.
  private drawLines(cam: KickCamera, setup: KickSetup) {
    const g = this.lines.clear();
    const near = this.near;
    const W = PITCH.width;
    const H = PITCH.height;
    const segment = (
      ax: number,
      ay: number,
      bx: number,
      by: number,
      color: number,
      alpha: number
    ) => {
      // Cut off the part behind the near edge.
      if (ax < near && bx < near) return;
      if (ax < near || bx < near) {
        const f = (near - ax) / (bx - ax);
        if (ax < near) {
          ay += (by - ay) * f;
          ax = near;
        } else {
          by = ay + (by - ay) * f;
          bx = near;
        }
      }
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 60));
      for (let s = 0; s < steps; s++) {
        cam.project(
          ax + ((bx - ax) * s) / steps,
          ay + ((by - ay) * s) / steps,
          0,
          at
        );
        cam.project(
          ax + ((bx - ax) * (s + 1)) / steps,
          ay + ((by - ay) * (s + 1)) / steps,
          0,
          at2
        );
        const width = Math.min(
          8,
          Math.max(2, (PX * (at.scale + at2.scale)) / 2)
        );
        g.lineStyle(width, color, alpha).lineBetween(at.x, at.y, at2.x, at2.y);
      }
    };
    const chalk = (pts: readonly (readonly [number, number])[]) => {
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1];
        const q = pts[i];
        if (p && q) segment(p[0], p[1], q[0], q[1], PAL.white, 0.9);
      }
    };
    const rect = (xa: number, ya: number, xb: number, yb: number) =>
      chalk([
        [xa, ya],
        [xb, ya],
        [xb, yb],
        [xa, yb],
        [xa, ya],
      ]);
    rect(
      W - PITCH.boxDepth,
      (H - PITCH.boxHeight) / 2,
      W,
      (H + PITCH.boxHeight) / 2
    );
    rect(
      W - PITCH.goalAreaDepth,
      (H - PITCH.goalAreaHeight) / 2,
      W,
      (H + PITCH.goalAreaHeight) / 2
    );
    chalk([
      [near, 0],
      [W, 0],
      [W, H],
      [near, H],
    ]);
    const spotX = W - (PITCH.boxDepth - 80);
    chalk([
      [spotX - 5, GOAL_Y],
      [spotX + 5, GOAL_Y],
    ]);

    // Spray: dashes across the wall's feet and around the ball.
    const { wall, spot } = setup;
    const lo = wall.men.length ? Math.min(...wall.men) - 26 : 0;
    const hi = wall.men.length ? Math.max(...wall.men) + 26 : 0;
    for (let y = lo; y < hi; y += 16)
      segment(wall.x - 14, y, wall.x - 14, y + 9, PAL.white, 0.7);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.55 + (i / 8) * 0.9);
      const b = a + 0.12;
      segment(
        spot.x + Math.cos(a) * 26,
        spot.y + Math.sin(a) * 26,
        spot.x + Math.cos(b) * 26,
        spot.y + Math.sin(b) * 26,
        PAL.white,
        0.7
      );
    }
  }

  // Posts, crossbar and net. The back net bulges where the ball hits it.
  private drawGoal(
    cam: KickCamera,
    { half, barZ }: KickSetup['goal'],
    shift: number,
    play: KickPlay | null,
    pose: StagePose
  ) {
    const net = this.net.clear();
    const front = this.frame.clear();
    const top = GOAL_Y + shift - half;
    const bot = GOAL_Y + shift + half;
    const backZ = barZ * 0.7;
    const hit = play?.netHit;
    const age = hit && play ? play.t - hit.t : 0;
    const amp = hit ? 60 * Math.exp(-3.5 * age) * Math.cos(10 * age) : 0;
    const bulge = (y: number, z: number) =>
      hit
        ? amp * Math.exp(-((y - hit.y) ** 2 + (z - hit.z) ** 2) / (2 * 55 ** 2))
        : 0;
    const line = (
      g: Phaser.GameObjects.Graphics,
      a: Pt,
      b: Pt,
      steps: number,
      bend: boolean
    ) => {
      for (let s = 0; s < steps; s++) {
        const p = s / steps;
        const q = (s + 1) / steps;
        const ay = a.y + (b.y - a.y) * p;
        const az = a.z + (b.z - a.z) * p;
        const by = a.y + (b.y - a.y) * q;
        const bz = a.z + (b.z - a.z) * q;
        cam.project(
          a.x + (b.x - a.x) * p + (bend ? bulge(ay, az) : 0),
          ay,
          az,
          at
        );
        cam.project(
          a.x + (b.x - a.x) * q + (bend ? bulge(by, bz) : 0),
          by,
          bz,
          at2
        );
        g.lineBetween(at.x, at.y, at2.x, at2.y);
      }
    };
    net.lineStyle(2, PAL.lightGray, 0.8);
    // Back net.
    for (let i = 0; i <= 12; i++) {
      const y = top + (i / 12) * (bot - top);
      line(
        net,
        { x: NET_BACK_X, y, z: 0 },
        { x: NET_BACK_X, y, z: backZ },
        6,
        true
      );
    }
    for (let j = 0; j <= 5; j++) {
      const z = (j / 5) * backZ;
      line(
        net,
        { x: NET_BACK_X, y: top, z },
        { x: NET_BACK_X, y: bot, z },
        12,
        true
      );
    }
    // Side nets.
    for (const y of [top, bot]) {
      for (let i = 0; i <= 3; i++) {
        const f = i / 3;
        const x = GOAL_X + f * FK.goalDepth;
        line(
          net,
          { x, y, z: 0 },
          { x, y, z: barZ + (backZ - barZ) * f },
          1,
          false
        );
      }
      for (let j = 1; j <= 4; j++) {
        const f = j / 5;
        line(
          net,
          { x: GOAL_X, y, z: barZ * f },
          { x: NET_BACK_X, y, z: backZ * f },
          1,
          false
        );
      }
    }
    // Net panels, faintly filled so the box of the goal reads as solid: the
    // back, both sides and the roof, with shading that darkens with depth.
    const panel = (
      g: Phaser.GameObjects.Graphics,
      p: Pt[],
      color: number,
      alpha: number
    ) => {
      const q = p.map((pt) => {
        cam.project(pt.x, pt.y, pt.z, at);
        return { x: at.x, y: at.y };
      });
      const [a0, a1, a2, a3] = q;
      if (!a0 || !a1 || !a2 || !a3) return;
      g.fillStyle(color, alpha);
      g.fillTriangle(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y);
      g.fillTriangle(a0.x, a0.y, a2.x, a2.y, a3.x, a3.y);
    };
    const P = (x: number, y: number, z: number): Pt => ({ x, y, z });
    panel(
      net,
      [
        P(NET_BACK_X, top, 0),
        P(NET_BACK_X, bot, 0),
        P(NET_BACK_X, bot, backZ),
        P(NET_BACK_X, top, backZ),
      ],
      NET_SHADE,
      0.5
    );
    for (const y of [top, bot])
      panel(
        net,
        [
          P(GOAL_X, y, 0),
          P(NET_BACK_X, y, 0),
          P(NET_BACK_X, y, backZ),
          P(GOAL_X, y, barZ),
        ],
        NET_SHADE,
        0.4
      );
    panel(
      front,
      [
        P(GOAL_X, top, barZ),
        P(GOAL_X, bot, barZ),
        P(NET_BACK_X, bot, backZ),
        P(NET_BACK_X, top, backZ),
      ],
      NET_SHADE,
      0.3
    );
    // Roof net (over a ball in the goal, so with the frame).
    front.lineStyle(2, PAL.lightGray, 0.7);
    for (let i = 0; i <= 12; i++) {
      const y = top + (i / 12) * (bot - top);
      line(
        front,
        { x: GOAL_X, y, z: barZ },
        { x: NET_BACK_X, y, z: backZ },
        1,
        false
      );
    }
    for (let j = 1; j <= 2; j++) {
      const f = j / 3;
      const x = GOAL_X + f * FK.goalDepth;
      const z = barZ + (backZ - barZ) * f;
      line(front, { x, y: top, z }, { x, y: bot, z }, 1, false);
    }
    // The goal's rear and base: thinner tubes (they are further off) from
    // the back posts, along the ground and down the sloping roof.
    const tube = (
      g: Phaser.GameObjects.Graphics,
      a: Pt,
      b: Pt,
      radius: number,
      color: number
    ) => {
      cam.project(a.x, a.y, a.z, at);
      cam.project(b.x, b.y, b.z, at2);
      const width = Math.max(2, (radius * (at.scale + at2.scale)) / 2);
      g.lineStyle(width + 3, PAL.black, 0.8).lineBetween(
        at.x,
        at.y,
        at2.x,
        at2.y
      );
      g.lineStyle(width, color, 1).lineBetween(at.x, at.y, at2.x, at2.y);
    };
    const rear = BALL.postRadius * 0.7;
    for (const y of [top, bot]) {
      tube(
        net,
        P(NET_BACK_X, y, 0),
        P(NET_BACK_X, y, backZ),
        rear,
        PAL.lightGray
      );
      tube(net, P(GOAL_X, y, 0), P(NET_BACK_X, y, 0), rear, PAL.white);
      tube(
        net,
        P(GOAL_X, y, barZ),
        P(NET_BACK_X, y, backZ),
        rear,
        PAL.lightGray
      );
    }
    tube(
      net,
      P(NET_BACK_X, top, backZ),
      P(NET_BACK_X, bot, backZ),
      rear,
      PAL.lightGray
    );
    tube(
      net,
      P(NET_BACK_X, top, 0),
      P(NET_BACK_X, bot, 0),
      rear,
      PAL.lightGray
    );
    // Frame: white tubes with a dark outline.
    const color = pose.goalFlash ? PAL.yellow : PAL.white;
    for (const [a, b] of [
      [
        { x: GOAL_X, y: top, z: 0 },
        { x: GOAL_X, y: top, z: barZ },
      ],
      [
        { x: GOAL_X, y: bot, z: 0 },
        { x: GOAL_X, y: bot, z: barZ },
      ],
      [
        { x: GOAL_X, y: top, z: barZ },
        { x: GOAL_X, y: bot, z: barZ },
      ],
    ] as const) {
      cam.project(a.x, a.y, a.z, at);
      cam.project(b.x, b.y, b.z, at2);
      const width = Math.max(3, (BALL.postRadius * (at.scale + at2.scale)) / 2);
      front
        .lineStyle(width + 4, PAL.black, 1)
        .lineBetween(at.x, at.y, at2.x, at2.y);
      front.lineStyle(width, color, 1).lineBetween(at.x, at.y, at2.x, at2.y);
    }
  }

  private drawPeople(
    cast: Cast,
    cam: KickCamera,
    setup: KickSetup,
    play: KickPlay | null,
    pose: StagePose
  ) {
    const t = play?.t ?? 0;
    // Mirrored when he stands to the ball's right.
    const taker = pose.rival ? cast.rival : cast.kicker;
    (pose.rival ? cast.kicker : cast.rival).hide();
    // Once it has struck, the computer's taker mustn't hide your save.
    taker.fade(pose.rival && play ? 0.35 : 1);
    taker.draw(
      cam,
      pose.kicker.x,
      pose.kicker.y,
      pose.kicker.frame,
      pose.kicker.flip
    );

    // The wall stands covering up; a jumping wall crouches from the strike,
    // rises as far as its reach does in the rules (so it blocks what it
    // looks like it blocks) and lands crouched. A wall that stays down
    // never moves.
    const wall = play?.wall ?? setup.wall;
    const u = (t - wall.jumpAt) / FK.wallJumpSec;
    const takeOff = -FK.wallReactSec / FK.wallJumpSec; // the strike
    const wallFrame =
      u < takeOff || u >= FK.wallLandUntil
        ? 'wall1'
        : u < FK.wallAirFrom
          ? 'wall2'
          : u < 1 - FK.wallAirFrom
            ? 'wall3'
            : 'wall4';
    const lift = wallTop(wall, t) - FK.wallHeight;
    // The invisible wall: only the part that is there right now.
    const there = wallAt(setup, wall, play ? playSec(play) : pose.timeSec);
    cast.wall.forEach((man, i) => {
      const y = wall.men[i];
      if (y === undefined || !there.men.includes(y)) man.hide();
      else man.draw(cam, wall.x, y, wallFrame, false, lift);
    });
    // A man lying across the back of the wall (the lying hurt pose).
    if (there.lyer && wall.men.length > 0) {
      const mid = wall.men.reduce((sum, m) => sum + m, 0) / wall.men.length;
      cast.lyer.draw(cam, wall.x + FK.wallLyerBehind, mid, 'hurt4');
    } else cast.lyer.hide();

    if (setup.aim) {
      cast.keeper.hide(); // Target has no keeper
      return;
    }
    // Keeper: stance, jump, dive (frames lead to +y; flipped for -y), or a
    // standing block when it saved the ball without moving.
    const k = play?.keeper ?? pose.keeper;
    if (!k) {
      const idle = 1 + (Math.floor(pose.timeSec * 4) % 3);
      cast.keeper.draw(
        cam,
        GOAL_X - FK.keeperLineOff,
        setup.keeperY + goalSway(setup, pose.timeSec),
        `keeper_idle${idle}`
      );
      return;
    }
    const since = (play ? t : pose.keeperSec ?? 0) - k.modeAt;
    let frame = `keeper_idle${1 + (Math.floor(pose.timeSec * 4) % 3)}`;
    if (k.mode === 'dive' || k.mode === 'down') {
      const n =
        k.mode === 'down'
          ? 5
          : Math.min(4, Math.floor((since / k.diveSec) * 5));
      frame = `dive${n + 1}`;
    } else if (k.mode === 'jump') {
      const p = since / FK.keeperJumpSec;
      const n = p < 0.1 ? 1 : p < 0.3 ? 2 : p < 0.8 ? 3 : 4;
      frame = `jump${n}`;
    } else if (play?.outcome === 'saved') frame = 'block1';
    else if (k.stepDir !== 0) frame = 'dive1'; // plant into the lateral step
    const diving = k.mode === 'dive' || k.mode === 'down';
    cast.keeper.draw(cam, k.x, k.y, frame, diving ? k.dir < 0 : k.stepDir < 0);
  }

  private drawBall(cast: Cast, cam: KickCamera, pose: StagePose) {
    const b = pose.ball;
    cam.project(b.x, b.y, 0, at);
    const high = Math.min(1, (b.z - R) / 200);
    cast.shadow
      .setPosition(at.x, at.y)
      .setScale(((2 * R) / 6) * at.scale * (1 - 0.4 * high))
      .setAlpha(0.45 * (1 - 0.6 * high))
      .setDepth(-b.x + 0.4);
    cam.project(b.x, b.y, b.z, at2);
    // Spinning frames by distance travelled; the squash-and-stretch shot
    // frames right after the strike.
    this.rolled += Math.min(
      Math.hypot(b.x - this.last.x, b.y - this.last.y),
      MAX_ROLL_PX_PER_SEC * Math.max(0, pose.timeSec - this.lastTime)
    );
    this.last = { ...b };
    this.lastTime = pose.timeSec;
    const shot = Math.floor(pose.ballAge * 18);
    const frame =
      shot < BALL_SHOT_FRAMES.length
        ? (BALL_SHOT_FRAMES[shot] ?? 'shot1')
        : (BALL_FRAMES[Math.floor(this.rolled / 14) % BALL_FRAMES.length] ??
          'a');
    cast.ball
      .setFrame(frame)
      .setPosition(at2.x, at2.y)
      .setScale(((2 * R) / BALL_TEXTURE_W) * at2.scale)
      .setDepth(-b.x + 0.5);
  }

  // The flight trail: a glowing streak, thin and faint where the kick was
  // struck, widest and brightest at the ball. Drawn in depth bands at the
  // wall, the keeper and the goal line so each part sorts with what it passes.
  private drawTrails(
    cam: KickCamera,
    setup: KickSetup,
    play: KickPlay | null,
    pose: StagePose
  ) {
    const cuts = [
      setup.wall.x,
      play?.keeper.x ?? GOAL_X - FK.keeperLineOff,
      GOAL_X,
      NET_BACK_X,
    ];
    this.trailBands.forEach((g, i) =>
      g.clear().setDepth(-(cuts[i] ?? GOAL_X) + 0.45)
    );
    const band = (path: readonly Pt[]) => (i: number) => {
      const x = ((path[i - 1]?.x ?? 0) + (path[i]?.x ?? 0)) / 2;
      const slot = cuts.findIndex((c) => x < c);
      return this.trailBands[slot < 0 ? 3 : slot];
    };
    // The ghost of the last shot: thin, faint and even along its length.
    if (this.ghost.length >= 2)
      drawRibbon(
        this.ghost.map((p) => {
          cam.project(p.x, p.y, p.z, at);
          return {
            x: at.x,
            y: at.y,
            w: Math.max(1, R * at.scale * 0.35),
            a: FK.ghostAlpha,
          };
        }),
        TRAIL_LAYERS,
        band(this.ghost)
      );
    if (this.trailFade <= 0 || this.trail.length < 2) return;
    // Up to the ball as drawn (between sim steps) while it is in flight.
    const path =
      play && play.outcome === null ? [...this.trail, pose.ball] : this.trail;
    const last = path.length - 1;
    const pts: RibbonPoint[] = path.map((p, i) => {
      cam.project(p.x, p.y, p.z, at);
      const f = i / last; // newer = wider and brighter
      return {
        x: at.x,
        y: at.y,
        w: Math.max(1.2, R * at.scale * (0.15 + 0.75 * f)),
        a: this.trailFade * (0.1 + 0.9 * f ** 1.6),
      };
    });
    drawRibbon(pts, TRAIL_LAYERS, band(path));
  }
}
