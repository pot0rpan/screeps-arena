import { RoleFn } from "arena_alpha_spawn_and_swamp/main";
import { getObjectsByPrototype } from "game";
import { ATTACK, RANGED_ATTACK } from "game/constants";
import { Creep, OwnedStructure, RoomPosition, StructureSpawn } from "game/prototypes";
import _ from "lodash";
import { healCreeps } from "shared/combat";
import { CreepRole } from ".";

interface DefenderMedicCreep extends Creep {
  role: "defender_medic";
}

function isDefenderMedicCreep(creep: Creep): creep is DefenderMedicCreep {
  return creep.role === "defender_medic";
}

export const run: RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>): void => {
  if (!isDefenderMedicCreep(creep)) return;

  const mySpawn = getObjectsByPrototype(StructureSpawn).find(s => s.my);
  if (!mySpawn) return;

  const closeEnemies = getObjectsByPrototype(Creep).filter(
    c => !c.my && (c.hasPart(ATTACK) || c.hasPart(RANGED_ATTACK)) && c.getRangeTo(mySpawn) < 8
  );

  const injuredDefenders = getObjectsByPrototype(Creep).filter(
    c => c.my && c.getRangeTo(mySpawn) <= 6 && c.hits && c.hits < c.hitsMax
  );

  healCreeps(creep, injuredDefenders);

  if (closeEnemies.length) {
    console.log("defender medic", creep.id, "retreating");
    creep.moveTo(mySpawn, { range: 1 });
    return;
  }

  if (injuredDefenders.length) {
    const closest = creep.findClosestByRange(injuredDefenders);

    if (closest) {
      creep.moveTo(closest, { range: 1 });
    } else {
      if (creep.getRangeTo(mySpawn) < 3) {
        creep.moveTo(mySpawn, { flee: true, range: 3 });
      } else if (creep.getRangeTo(mySpawn) > 3) {
        creep.moveTo(mySpawn, { range: 3 });
      }
    }

    return;
  }
};
