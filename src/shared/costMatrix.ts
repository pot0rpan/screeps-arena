import { getTerrainAt } from "game";
import { TERRAIN_WALL, TERRAIN_SWAMP } from "game/constants";
import { CostMatrix } from "game/path-finder";
import { Creep } from "game/prototypes";
import { getAdjacentPositions } from "./position";

export const SWAMP_COST = 10;

let _baseCm: CostMatrix | null = null;

export function getBaseCostMatrix(): CostMatrix {
  if (!_baseCm) {
    _baseCm = new CostMatrix();

    for (let x = 1; x < 99; x++) {
      for (let y = 1; y < 99; y++) {
        const terrain = getTerrainAt({ x, y });

        if (terrain === TERRAIN_WALL) {
          _baseCm.set(x, y, 255);
        } else if (terrain === TERRAIN_SWAMP) {
          _baseCm.set(x, y, SWAMP_COST);
        }
      }
    }
  }
  return _baseCm.clone();
}

/** Fills in adjacent positions to all enemies with slightly below swamp cost */
export function getEnemyCostMatrix(enemies: Creep[], range = 0): CostMatrix {
  return addEnemiesToCostMatrix(getBaseCostMatrix(), enemies, range);
}

export function addEnemiesToCostMatrix(costMatrix: CostMatrix, enemies: Creep[], range = 0): CostMatrix {
  enemies.forEach(e => {
    const positions = range ? getAdjacentPositions(e, range) : [e];

    positions.forEach(p => {
      if (costMatrix.get(p.x, p.y) !== 255) {
        costMatrix.set(p.x, p.y, SWAMP_COST - 1);
      }
    });
  });

  return costMatrix;
}
