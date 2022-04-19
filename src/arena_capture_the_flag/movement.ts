import { getObjectsByPrototype, getTerrainAt, getTicks } from "game";
import { TERRAIN_WALL, TERRAIN_SWAMP } from "game/constants";
import { CostMatrix } from "game/path-finder";
import { Creep, StructureTower } from "game/prototypes";
import { getAdjacentPositions } from "shared/position";

let _baseCm: CostMatrix | null = null;

/** Cached forever */
export function getBaseCostMatrix(): CostMatrix {
  if (_baseCm) return _baseCm;

  _baseCm = new CostMatrix();

  for (const t of getObjectsByPrototype(StructureTower)) {
    _baseCm.set(t.x, t.y, 255);
  }

  for (let x = 0; x < 100; x++) {
    for (let y = 0; y < 100; y++) {
      const terr = getTerrainAt({ x, y });
      if (terr === TERRAIN_WALL) {
        _baseCm.set(x, y, 255);
      } else if (terr === TERRAIN_SWAMP) {
        _baseCm.set(x, y, 150);
      }
    }
  }

  return _baseCm;
}

/** NOT cached at all due to enemies and range options */
export function getEnemyCostMatrix(enemies: Creep[], range = 0): CostMatrix {
  const cm = getBaseCostMatrix().clone();

  enemies.forEach(e => {
    cm.set(e.x, e.y, 255);

    if (range) {
      getAdjacentPositions(e, range).forEach(pos => cm.set(pos.x, pos.y, 255));
    }
  });

  return cm;
}
