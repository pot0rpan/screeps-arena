import { GameObject, RoomPosition } from "game/prototypes";

export function getLinearRangeTo({ x: x1, y: y1 }: GameObject, { x: x2, y: y2 }: GameObject): number {
  return Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2);
}

export function getAdjacentPositions(startPos: RoomPosition, range = 1): RoomPosition[] {
  const positions: RoomPosition[] = [];

  for (let x = startPos.x - range; x <= startPos.x + range; x++) {
    for (let y = startPos.y - range; y <= startPos.y + range; y++) {
      if (x === startPos.x && y === startPos.y) continue; // Skip start pos
      positions.push({ x, y });
    }
  }

  return positions;
}
