import { getTerrainAt } from "game";
import { TERRAIN_WALL, TERRAIN_SWAMP } from "game/constants";
import { CostMatrix } from "game/path-finder";
import { Creep, RoomPosition, StructureExtension, StructureSpawn, StructureTower } from "game/prototypes";
import { getObjectsByPrototype, getRange } from "game/utils";
import { getAdjacentPositions } from "./position";

export const SWAMP_COST = 10;

let _baseCm: CostMatrix | null = null;

export function getBaseCostMatrix(friendlyStart?: RoomPosition, enemyStart?: RoomPosition): CostMatrix {
  if (!_baseCm) {
    _baseCm = new CostMatrix();

    for (let x = 1; x < 99; x++) {
      for (let y = 1; y < 99; y++) {
        const terrain = getTerrainAt({ x, y });

        if (terrain === TERRAIN_WALL) {
          _baseCm.set(x, y, 255);
        } else if (terrain === TERRAIN_SWAMP) {
          _baseCm.set(x, y, SWAMP_COST);
        } else if (friendlyStart && enemyStart && getRange({ x, y }, enemyStart) < getRange({ x, y }, friendlyStart)) {
          _baseCm.set(x, y, 2);
        }
      }
    }
  }
  return _baseCm.clone();
}

export function addCreepsToCostMatrix(costMatrix: CostMatrix, creeps?: Creep[], cost = 255): CostMatrix {
  (creeps || getObjectsByPrototype(Creep)).forEach(c => costMatrix.set(c.x, c.y, cost));
  return costMatrix;
}

export function addStructuresToCostMatrix(costMatrix: CostMatrix): CostMatrix {
  [
    ...getObjectsByPrototype(StructureExtension),
    ...getObjectsByPrototype(StructureTower),
    ...getObjectsByPrototype(StructureSpawn)
  ].forEach(s => costMatrix!.set(s.x, s.y, 255));

  return costMatrix;
}

/** Fills in adjacent positions to all enemies with slightly below swamp cost */
export function getEnemyCostMatrix(enemies: Creep[], range = 0, cost?: number): CostMatrix {
  return addEnemiesToCostMatrix(getBaseCostMatrix(), enemies, range, cost);
}

export function addEnemiesToCostMatrix(
  costMatrix: CostMatrix,
  enemies: Creep[],
  range = 0,
  cost = SWAMP_COST - 2
): CostMatrix {
  enemies.forEach(e => {
    const positions = range ? getAdjacentPositions(e, range) : [e];

    positions.forEach(p => {
      if (costMatrix.get(p.x, p.y) !== 255) {
        costMatrix.setIfHigher(p.x, p.y, cost);
      }
    });
  });

  return costMatrix;
}
