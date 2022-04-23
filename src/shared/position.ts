import {
  BOTTOM,
  BOTTOM_LEFT,
  BOTTOM_RIGHT,
  DirectionConstant,
  LEFT,
  RIGHT,
  TOP,
  TOP_LEFT,
  TOP_RIGHT
} from "game/constants";
import { GameObject, RoomPosition } from "game/prototypes";
import { getDirection } from "game/utils";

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

export function packPos({ x, y }: RoomPosition): number {
  return x * 100 + y;
}

export function unpackPos(packedPos: number): RoomPosition {
  return { x: (packedPos / 100) | 0, y: packedPos % 100 };
}

export function isPosEqualTo(posA: RoomPosition, posB: RoomPosition): boolean {
  return posA.x === posB.x && posA.y === posB.y;
}

const directionOffsets: Record<DirectionConstant, [number, number]> = {
  [TOP]: [0, -1],
  [TOP_RIGHT]: [1, -1],
  [RIGHT]: [1, 0],
  [BOTTOM_RIGHT]: [1, 1],
  [BOTTOM]: [0, 1],
  [BOTTOM_LEFT]: [-1, 1],
  [LEFT]: [-1, 0],
  [TOP_LEFT]: [-1, -1]
};

export function positionAtDirection(fromPos: RoomPosition, direction: DirectionConstant): RoomPosition | undefined {
  const offset = directionOffsets[direction];
  const x = fromPos.x + offset[0];
  const y = fromPos.y + offset[1];

  if (x < 0 || x > 99 || y < 0 || y > 99) return;

  return { x, y };
}

export function getDirectionTo(fromPos: RoomPosition, toPos: RoomPosition): DirectionConstant {
  return getDirection(toPos.x - fromPos.x, toPos.y - fromPos.y);
}

export function getAveragePos(positions: RoomPosition[]): RoomPosition {
  let sumX = 0;
  let sumY = 0;

  for (const pos of positions) {
    sumX += pos.x;
    sumY += pos.y;
  }

  return {
    x: Math.round(sumX / positions.length),
    y: Math.round(sumY / positions.length)
  };
}
