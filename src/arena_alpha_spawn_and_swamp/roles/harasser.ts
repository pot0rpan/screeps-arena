import { RoleFn } from "arena_alpha_spawn_and_swamp/main";
import { getObjectsByPrototype } from "game";
import { ATTACK, RANGED_ATTACK, RESOURCE_ENERGY } from "game/constants";
import { CostMatrix, FindPathOpts, searchPath } from "game/path-finder";
import { Creep, RoomPosition, StructureContainer, StructureSpawn } from "game/prototypes";
import _ from "lodash";
import { getAdjacentPositions, getDirectionTo, isPosEqualTo } from "shared/position";
import { CreepRole } from ".";

interface HarasserCreep extends Creep {
  role: "filler";
}

function isHarasserCreep(creep: Creep): creep is HarasserCreep {
  return creep.role === "harasser";
}

export const run: RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>): void => {
  const defaultPathOpts: FindPathOpts = { plainCost: 1, swampCost: creep.hits === creep.hitsMax ? 1 : 2 };

  if (!isHarasserCreep(creep)) return;

  const enemies = getObjectsByPrototype(Creep).filter(c => !c.my && c.exists);

  const dangerousEnemies = enemies.filter(e => e.hasPart(ATTACK) || e.hasPart(RANGED_ATTACK));

  // If hostile that can kill us, just kite forever
  if (dangerousEnemies.length) {
    const mySpawn = getObjectsByPrototype(StructureSpawn).find(s => s.my);
    if (!mySpawn) return;

    const inRangeToAttack = _.minBy(creep.findInRange(dangerousEnemies, 1), e => e.hits);
    if (inRangeToAttack) {
      creep.attack(inRangeToAttack);
    }

    const closest = mySpawn.findClosestByPath(
      dangerousEnemies.sort((a, b) => a.getRangeTo(mySpawn) - b.getRangeTo(mySpawn)).slice(0, 5),
      { ...defaultPathOpts, range: 1 }
    );

    if (closest) {
      const { incomplete, path } = searchPath(closest, { pos: mySpawn, range: 1 }, defaultPathOpts);

      if (!incomplete && path.length > 5) {
        creep.moveTo(path[5], defaultPathOpts);
        return;
      }
    }

    creep.moveTo({ x: 50, y: 50 }, { ...defaultPathOpts, range: 15 });

    return;
  }

  // If no hostiles to kill us, target their spawn
  const enemySpawn = getObjectsByPrototype(StructureSpawn).find(s => !s.my);
  if (enemySpawn) {
    if (creep.getRangeTo(enemySpawn) > 1) {
      creep.moveTo(enemySpawn, { ...defaultPathOpts, range: 1 });
    } else {
      creep.attack(enemySpawn);
    }
  }
};
