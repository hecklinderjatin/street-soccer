import Phaser from 'phaser';
import type { WallTarget } from '../../shared/targetPractice';
import { PAL } from '../ui/palette';
import { newProjected, type Projector } from './Projector';

const SEGMENTS = 28;
// Over the far wall, behind the end walls, players and ball.
const DEPTH = -2_550_000;
// Outside in: share of the radius, colour.
const RINGS = [
  [1.1, PAL.black],
  [1, PAL.red],
  [0.68, PAL.white],
  [0.36, PAL.red],
] as const;

// The Target Practice bullseye, painted flat on the far wall (y = 0).
export class TargetMark {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly at = newProjected();

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(DEPTH);
  }

  draw(projector: Projector, target: WallTarget) {
    const g = this.graphics.clear();
    for (const [share, color] of RINGS) {
      const radius = target.radius * share;
      const points = Array.from({ length: SEGMENTS }, (_, i) => {
        const angle = (i / SEGMENTS) * Math.PI * 2;
        projector.project(
          target.x + Math.cos(angle) * radius,
          0,
          target.z + Math.sin(angle) * radius,
          this.at
        );
        return new Phaser.Math.Vector2(this.at.x, this.at.y);
      });
      g.fillStyle(color, 1).fillPoints(points, true);
    }
  }
}
