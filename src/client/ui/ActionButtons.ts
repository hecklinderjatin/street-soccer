import Phaser from 'phaser';
import { SHOOT, VIEW } from '../../shared/tuning';
import { createButtonTexture, createHudDisc } from '../art/playerArt';
import { hex } from '../art/paint';
import type { ButtonId, Controls } from '../systems/Controls';
import { PAL, PX } from './palette';
import { pixelText } from './pixelFont';

// What each button does right now, set by the Match scene every frame.
export type ButtonContext = {
  b1: string;
  b2: string;
  charge: number; // shot/kick charge 0..1 while charging, otherwise < 0
  sweetSpot: boolean; // show the shot sweet-spot colours (false for a keeper kick)
};

// Width of the green "perfect strike" band on the shot charge ring.
const SWEET_BAND = SHOOT.perfectBand;

type SwipeDir = {
  dx: number;
  dy: number;
};
const SWIPES: SwipeDir[] = [
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
];
const SWIPE_NAMES: Record<string, readonly string[]> = {
  PASS: ['AIR', 'GROUND', 'CURL', 'CURL'],
  SHOOT: ['CHIP', 'POWER', 'CURL', 'CURL'],
  KICK: ['PUNT', 'DRIVE', 'CURL', 'CURL'],
};
// Below this amount a direction counts as not swiped (display only).
const SWIPE_SHOWN = 0.1;

const BUTTON_RADIUS = 18 * PX;
// Touch: two round buttons, each inside a ring that carries its swipe
// arrows. SHOOT (the main action) is gold and larger; PASS is cream.
const TOUCH_RADIUS: Record<ButtonId, number> = { 1: 58, 2: 72 };
const TOUCH_RING_GAP = 22; // ring radius beyond the button
export const TOUCH_PASS_BUTTON = { x: VIEW.width - 340, y: VIEW.height - 128 };
const TOUCH_SHOOT_BUTTON = { x: VIEW.width - 134, y: VIEW.height - 170 };
export const TOUCH_KICKOFF_HINT = {
  x: TOUCH_PASS_BUTTON.x,
  y: TOUCH_PASS_BUTTON.y - TOUCH_RADIUS[1] - TOUCH_RING_GAP - 34,
};

export const ACTION_COLORS: Record<string, number> = {
  PASS: PAL.green,
  SHOOT: PAL.red,
  TACKLE: PAL.orange,
  SWITCH: PAL.blue,
  THROW: PAL.green,
  KICK: PAL.red,
  DIVE: PAL.yellow,
};

const CREAM = 0xf5f7ed;
const KICKOFF_GOLD = 0xf5b82e;
const TOUCH_ACTION_COLORS: Record<string, number> = {
  PASS: CREAM,
  SHOOT: KICKOFF_GOLD,
  TACKLE: 0xffc97a,
  SWITCH: 0x9dcfff,
  THROW: CREAM,
  KICK: KICKOFF_GOLD,
  DIVE: 0xffe370,
};
// Strikes fill their button gold (dark label); everything else is a dark
// disc outlined in its colour.
const TOUCH_FILLED = new Set(['SHOOT', 'KICK']);

type Button = {
  id: ButtonId;
  x: number;
  y: number;
  radius: number; // screen px
  disc: Phaser.GameObjects.Image;
  ring: Phaser.GameObjects.Image | null; // touch: the swipe ring
  label: Phaser.GameObjects.BitmapText | HTMLElement;
  swipeLabels: Phaser.GameObjects.BitmapText[];
  touchSwipeLabels: HTMLElement[];
  filled: boolean; // touch: drawn as a gold strike button
  pointerId: number | null;
  downX: number; // where the thumb went down (for swipes)
  downY: number;
  action: string;
  accent: number;
  shown: string; // label currently drawn
};

// The two context buttons in the bottom-right thumb zone. They react on
// touch down (scale + press registered at once) and track their own pointer
// id, so the joystick thumb and the button thumb never interfere. Labels and
// colours swap instantly with the situation (PASS/SHOOT with the ball,
// TACKLE/SWITCH without). Button 2 shows a ring filling with shot charge.
// On PASS, SHOOT and KICK the thumb can also slide. The slide is analog:
// how far the thumb goes
// (up to SHOOT.swipeFullPx) is how much of each effect the strike gets, and
// diagonals mix. Arrows around the button grow and light up with the
// amount; the label above the player spells it out.
export class ActionButtons {
  enabled = true;
  private readonly buttons: Button[];
  private readonly chargeArc: Phaser.GameObjects.Graphics;
  private readonly swipeArrows: Phaser.GameObjects.Graphics;

  constructor(
    scene: Phaser.Scene,
    private readonly controls: Controls,
    private readonly touchLayer?: HTMLElement
  ) {
    this.chargeArc = scene.add.graphics().setDepth(1);
    this.swipeArrows = scene.add.graphics().setDepth(1);
    this.buttons = [
      // (PASS / TACKLE, same size as SHOOT / SWITCH; nudged up-left to fit)
      this.makeButton(
        scene,
        1,
        touchLayer ? TOUCH_PASS_BUTTON.x : VIEW.width - 316,
        touchLayer ? TOUCH_PASS_BUTTON.y : VIEW.height - 112
      ),
      this.makeButton(
        scene,
        2,
        touchLayer ? TOUCH_SHOOT_BUTTON.x : VIEW.width - 136,
        touchLayer ? TOUCH_SHOOT_BUTTON.y : VIEW.height - 196
      ),
    ];
    scene.input.on(Phaser.Input.Events.POINTER_DOWN, this.onDown, this);
    scene.input.on(Phaser.Input.Events.POINTER_MOVE, this.onMove, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP, this.onUp, this);
    scene.input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onUp, this);
  }

  update(context: ButtonContext, kickoff = false) {
    this.swipeArrows.clear();
    for (const b of this.buttons) {
      const action = b.id === 1 ? context.b1 : context.b2;
      const accent = this.touchLayer
        ? kickoff && action === 'PASS'
          ? KICKOFF_GOLD
          : (TOUCH_ACTION_COLORS[action] ?? PAL.white)
        : (ACTION_COLORS[action] ?? PAL.darkGray);
      b.action = action;
      const filled = this.touchLayer !== undefined && TOUCH_FILLED.has(action);
      if (accent !== b.accent || filled !== b.filled) {
        b.accent = accent;
        b.filled = filled;
        if (this.touchLayer)
          b.disc.setTexture(
            this.touchDisc(b.disc.scene, b.radius, accent, filled)
          );
        else b.disc.setTint(accent);
        if (b.label instanceof HTMLElement)
          b.label.style.color = filled ? '#231703' : hex(accent);
      }
      const shown = this.drawSwipeHints(b, SWIPE_NAMES[action]) ?? action;
      if (shown !== b.shown) {
        b.shown = shown;
        if (b.label instanceof HTMLElement) b.label.textContent = shown;
        else b.label.setText(shown);
      }
      // No action (Target Practice has only SHOOT): no button.
      b.disc.setVisible(action !== '');
      b.ring?.setVisible(action !== '');
      if (b.label instanceof HTMLElement && b.label.hidden !== !action)
        b.label.hidden = !action;
      const pressed = b.pointerId !== null || this.controls.isHeld(b.id);
      b.disc.setScale((this.touchLayer ? 1 : PX) * (pressed ? 0.92 : 1));
    }

    const b2 = this.buttons[1];
    this.chargeArc.clear();
    if (b2 && context.charge >= 0) {
      const start = -Math.PI / 2;
      this.chargeArc
        .lineStyle(3 * PX, PAL.black, 0.6)
        .strokeCircle(b2.x, b2.y, b2.radius + 2 * PX);
      // White while building, green in the sweet spot, red when over-hitting
      // (extra lift that can send the shot over the bar).
      const color = !context.sweetSpot
        ? context.charge >= 1
          ? PAL.yellow
          : PAL.white
        : context.charge > SHOOT.sweetSpot
          ? PAL.red
          : context.charge >= SHOOT.sweetSpot - SWEET_BAND
            ? PAL.green
            : PAL.white;
      this.chargeArc
        .lineStyle(2 * PX, color, 1)
        .beginPath()
        .arc(
          b2.x,
          b2.y,
          b2.radius + 2 * PX,
          start,
          start + Math.PI * 2 * Math.max(0.02, context.charge)
        )
        .strokePath();
    }
  }

  // Small arrows around swipe actions: faint while idle, bright while the
  // thumb is on it; each grows and turns yellow with how far it's swiped.
  private drawSwipeHints(b: Button, names: readonly string[] | undefined) {
    const g = this.swipeArrows;
    const pressed = names !== undefined && this.controls.isHeld(b.id);
    const swipe = this.controls.swipeFor(b.id);
    let strongest = SWIPE_SHOWN;
    let best: string | undefined;
    SWIPES.forEach((s, i) => {
      const amount = pressed ? Math.max(0, swipe.x * s.dx + swipe.y * s.dy) : 0;
      const chosen = amount >= SWIPE_SHOWN;
      const name = names?.[i];
      const label = b.swipeLabels[i];
      if (label && pressed && name && label.text !== name) label.setText(name);
      label
        ?.setVisible(pressed && !this.touchLayer)
        .setTint(chosen ? PAL.yellow : PAL.white);
      // Touch: the swipe names stay on show around the ring and light up
      // gold when chosen.
      const touchLabel = b.touchSwipeLabels[i];
      if (touchLabel) {
        const shown = name !== undefined && b.action !== '';
        if (touchLabel.hidden === shown) touchLabel.hidden = !shown;
        if (name && touchLabel.textContent !== name)
          touchLabel.textContent = name;
        touchLabel.toggleAttribute('data-chosen', chosen);
      }
      if (!name) return;
      if (amount >= strongest) {
        strongest = amount;
        best = name;
      }
      const r = b.radius + (3.5 + 2 * amount) * PX;
      const cx = b.x + s.dx * r;
      const cy = b.y + s.dy * r;
      const size = (1.5 + 1.5 * amount) * PX;
      // Triangle pointing outward along (dx, dy); (px, py) is across it.
      const px = -s.dy;
      const py = s.dx;
      g.fillStyle(
        chosen ? PAL.yellow : this.touchLayer ? CREAM : PAL.white,
        pressed || this.touchLayer ? 0.95 : 0.35
      );
      g.fillTriangle(
        cx + s.dx * size,
        cy + s.dy * size,
        cx - s.dx * size + px * size,
        cy - s.dy * size + py * size,
        cx - s.dx * size - px * size,
        cy - s.dy * size - py * size
      );
    });
    return best;
  }

  // Lets go of everything (pause, app losing focus).
  release() {
    for (const b of this.buttons) {
      if (b.pointerId !== null) this.controls.release(b.id);
      b.pointerId = null;
    }
  }

  private makeButton(
    scene: Phaser.Scene,
    id: ButtonId,
    x: number,
    y: number
  ): Button {
    const radius = this.touchLayer ? TOUCH_RADIUS[id] : BUTTON_RADIUS;
    const ring = this.touchLayer
      ? scene.add.image(
          x,
          y,
          createHudDisc(
            scene,
            `touch-action-ring-${radius}`,
            radius + TOUCH_RING_GAP,
            '#090e1466',
            '#f5f7ed80',
            2
          )
        )
      : null;
    const disc = this.touchLayer
      ? scene.add.image(x, y, this.touchDisc(scene, radius, CREAM, false))
      : scene.add
          .image(x, y, createButtonTexture(scene, radius / PX))
          .setScale(PX)
          .setAlpha(0.9);
    const label = this.touchLayer
      ? this.makeTouchLabel(this.touchLayer, x, y)
      : pixelText(scene, x, y, '', 0.75 * PX, PAL.white).setOrigin(0.5);
    const swipeLabels = SWIPES.map(({ dx, dy }) => {
      // Vertical labels sit beyond their arrow; horizontal ones sit above it.
      const r = radius + (dx === 0 ? 7 : 3.5) * PX;
      return pixelText(
        scene,
        x + dx * r,
        y + dy * r - (dx === 0 ? 0 : 5 * PX),
        '',
        0.4 * PX,
        PAL.white
      )
        .setOrigin(0.5)
        .setDepth(2)
        .setVisible(false);
    });
    const layer = this.touchLayer;
    const touchSwipeLabels = layer
      ? SWIPES.map(({ dx, dy }) => {
          // Up/down names sit beyond the ring; left/right ones above their
          // arrow, inside the screen edge.
          const r = dx === 0 ? radius + TOUCH_RING_GAP + 14 : radius + 12;
          const tag = document.createElement('span');
          tag.className = 'touch-swipe-label';
          tag.style.left = `${x + dx * r}px`;
          tag.style.top = `${y + dy * r - (dx === 0 ? 0 : 30)}px`;
          tag.hidden = true;
          layer.append(tag);
          return tag;
        })
      : [];
    return {
      id,
      x,
      y,
      radius,
      disc,
      ring,
      label,
      swipeLabels,
      touchSwipeLabels,
      filled: false,
      pointerId: null,
      downX: x,
      downY: y,
      action: '',
      accent: -1,
      shown: '',
    };
  }

  private makeTouchLabel(layer: HTMLElement, x: number, y: number) {
    const label = document.createElement('span');
    label.className = 'touch-action-label';
    label.style.left = `${x}px`;
    label.style.top = `${y}px`;
    layer.append(label);
    return label;
  }

  private touchDisc(
    scene: Phaser.Scene,
    radius: number,
    accent: number,
    filled: boolean
  ) {
    return filled
      ? createHudDisc(
          scene,
          `touch-action-filled-${radius}`,
          radius,
          hex(KICKOFF_GOLD),
          '#ffdf8a',
          3
        )
      : createHudDisc(
          scene,
          `touch-action-${radius}-${accent}`,
          radius,
          '#1a222bf2',
          hex(accent),
          3
        );
  }

  private onDown(pointer: Phaser.Input.Pointer) {
    if (!this.enabled) return;
    for (const b of this.buttons) {
      if (b.pointerId !== null || !b.disc.visible) continue;
      if (Math.hypot(pointer.x - b.x, pointer.y - b.y) <= b.radius * 1.2) {
        b.pointerId = pointer.id;
        b.downX = pointer.x;
        b.downY = pointer.y;
        this.controls.press(b.id);
        return;
      }
    }
  }

  // The thumb's slide from where it pressed, as the analog
  // swipe: wobble under swipeDeadPx is ignored, full effect at
  // swipeFullPx. It follows the thumb, so sliding back takes effect away.
  private onMove(pointer: Phaser.Input.Pointer) {
    const b = this.buttons.find((button) => button.pointerId === pointer.id);
    if (!b || !SWIPE_NAMES[b.action]) return;
    const dx = pointer.x - b.downX;
    const dy = pointer.y - b.downY;
    const len = Math.hypot(dx, dy);
    if (len < SHOOT.swipeDeadPx) {
      this.controls.setSwipe(b.id, 0, 0);
      return;
    }
    const amount = Math.min(
      1,
      (len - SHOOT.swipeDeadPx) / (SHOOT.swipeFullPx - SHOOT.swipeDeadPx)
    );
    this.controls.setSwipe(b.id, (dx / len) * amount, (dy / len) * amount);
  }

  private onUp(pointer: Phaser.Input.Pointer) {
    this.onMove(pointer); // a quick flick can end without a move event
    for (const b of this.buttons) {
      if (b.pointerId === pointer.id) {
        b.pointerId = null;
        this.controls.release(b.id);
      }
    }
  }
}
