import { GameObject } from "game/prototypes";

export function getLinearRangeTo({ x: x1, y: y1 }: GameObject, { x: x2, y: y2 }: GameObject): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
}
