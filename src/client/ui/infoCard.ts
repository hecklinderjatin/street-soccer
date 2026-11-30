import Phaser from 'phaser';
import { VIEW } from '../../shared/tuning';
import { PX } from './palette';
import { pixelText } from './pixelFont';

// Canvas panels for Free Kick match information.

export const CARD = {
  x: 40,
  y: 20,
  width: VIEW.width - 80,
  height: VIEW.height - 40,
  fill: 0x0c192a,
  border: 0x3b506b,
  tile: 0x112037, // stat tiles and grouped sections
  tileBorder: 0x293e58,
  team: 0x15253b,
  muted: 0x91a4bc,
  soft: 0xa8b9cd,
  secondary: 0x22354c, // secondary buttons (casual-button.secondary)
} as const;

export const BODY = 0.5 * PX;

type Item = Phaser.GameObjects.GameObject;

// An outlined tag like .results-mode, left edge at x, centred on y.
export function tag(
  scene: Phaser.Scene,
  items: Item[],
  x: number,
  y: number,
  text: string,
  color: number
) {
  const label = pixelText(scene, x + 12, y, text, BODY, color).setOrigin(
    0,
    0.5
  );
  const w = label.displayWidth + 24;
  const box = scene.add
    .rectangle(x, y, w, 30, color, 0.08)
    .setOrigin(0, 0.5)
    .setStrokeStyle(2, color, 0.4);
  items.push(box, label);
  return w;
}

// A flat panel like .results-stats > div (fill plus a 2 px border).
export function tile(
  scene: Phaser.Scene,
  items: Item[],
  x: number,
  y: number,
  w: number,
  h: number,
  fill: number = CARD.tile
) {
  items.push(
    scene.add
      .rectangle(x, y, w, h, fill)
      .setOrigin(0)
      .setStrokeStyle(2, CARD.tileBorder)
  );
}
