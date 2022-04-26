import { RoleFn } from "arena_alpha_spawn_and_swamp/main";
import { getObjectsByPrototype } from "game";
import { ATTACK, RANGED_ATTACK } from "game/constants";
import { Creep, RoomPosition, StructureSpawn } from "game/prototypes";
import _ from "lodash";
import { CreepRole } from ".";

interface DefenderCreep extends Creep {
  role: "defender";
}

function isDefenderCreep(creep: Creep): creep is DefenderCreep {
  return creep.role === "defender";
}

export const run: RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>): void => {
  if (!isDefenderCreep(creep)) return;

  const mySpawn = getObjectsByPrototype(StructureSpawn).find(s => s.my);
  if (!mySpawn) return;

  let moved = false;

  if (creep.hits < creep.hitsMax * 0.6 && byRole.defender_medic.length) {
    creep.moveTo(mySpawn, { range: 2 });
    moved = true;
  }

  const enemies = getObjectsByPrototype(Creep).filter(c => !c.my && c.exists);

  if (enemies.length) {
    const closest = mySpawn.findClosestByRange(enemies);

    if (closest && closest.getRangeTo(mySpawn) <= 10) {
      if (!moved) creep.moveTo(closest, { range: 1 });

      if (creep.getRangeTo(closest) <= 1) {
        creep.attack(closest);
      }
    } else if (!moved) {
      // Bounce so hopefully friendlies don't get stuck on us if all stationary
      if (creep.getRangeTo(mySpawn) < 4) {
        creep.moveTo(mySpawn, { flee: true, range: 4 });
      } else if (creep.getRangeTo(mySpawn) >= 4) {
        creep.moveTo(mySpawn, { range: 3 });
      }
    }

    return;
  }
};
