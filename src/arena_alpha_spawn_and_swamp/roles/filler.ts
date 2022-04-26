import { RoleFn } from "arena_alpha_spawn_and_swamp/main";
import { getObjectsByPrototype } from "game";
import { ATTACK, EXTENSION_ENERGY_CAPACITY, RANGED_ATTACK, RESOURCE_ENERGY } from "game/constants";
import { Creep, Resource, RoomPosition, StructureContainer, StructureExtension, StructureSpawn } from "game/prototypes";
import { addCreepsToCostMatrix, addStructuresToCostMatrix, getEnemyCostMatrix } from "shared/costMatrix";
import { SWAMP_COST } from "shared/costMatrix";
import { CreepRole } from ".";

interface FillerCreep extends Creep {
  role: "filler";
  state: "withdraw" | "transfer";
  target: StructureSpawn | StructureContainer | StructureExtension | Resource | undefined;
}

function isFillerCreep(creep: Creep): creep is FillerCreep {
  return creep.role === "filler";
}

export const run: RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>): void => {
  if (!isFillerCreep(creep)) return;

  const spawn = getObjectsByPrototype(StructureSpawn).find(s => s.my);

  if (!spawn) return;

  const creeps = getObjectsByPrototype(Creep);
  const enemies = creeps.filter(c => !c.my && (c.hasPart(ATTACK) || c.hasPart(RANGED_ATTACK)));

  if (!creep.state) creep.state = "withdraw";

  // Catch failed optimistic state switches next tick
  if (creep.state === "withdraw" && creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
    creep.state = "transfer";
  } else if (creep.state === "transfer" && creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0) {
    creep.state = "transfer";
  }

  if (creep.hits < creep.hitsMax && byRole.defender_medic.length) {
    creep.moveTo(startingSpawnPos, { range: 2 });
    return;
  }

  if (creep.state === "withdraw") {
    if (!creep.target?.exists) {
      creep.target = findWithdrawTarget(creep, spawn);
    }

    if (!creep.target) return;

    if (creep.getRangeTo(creep.target) > 1) {
      creep.moveTo(creep.target, {
        range: 1,
        costMatrix: addStructuresToCostMatrix(
          addCreepsToCostMatrix(getEnemyCostMatrix(enemies, 8, SWAMP_COST + 2), creeps)
        )
      });
    } else {
      if (creep.target instanceof Resource) {
        creep.pickup(creep.target);

        if (creep.target.amount < creep.store.getFreeCapacity(RESOURCE_ENERGY)!) {
          delete creep.target;
          return;
        }
      } else {
        creep.withdraw(creep.target, RESOURCE_ENERGY);
      }

      // Switch state immediately and move since we didn't move yet this tick
      creep.target = findTransferTarget(creep, spawn);
      creep.state = "transfer";

      if (creep.target)
        creep.moveTo(creep.target, {
          range: 1,
          costMatrix: addStructuresToCostMatrix(
            addCreepsToCostMatrix(getEnemyCostMatrix(enemies, 8, SWAMP_COST + 2), creeps)
          )
        });
    }

    return;
  }

  // Creep state is transfer
  if (!creep.target || creep.target instanceof Resource || !creep.target.store.getFreeCapacity(RESOURCE_ENERGY)) {
    creep.target = findTransferTarget(creep, spawn);
  }

  if (!creep.target) return;

  if (creep.getRangeTo(creep.target) > 1) {
    creep.moveTo(creep.target, {
      range: 1,
      costMatrix: addStructuresToCostMatrix(
        addCreepsToCostMatrix(getEnemyCostMatrix(enemies, 8, SWAMP_COST + 2), creeps)
      )
    });
  } else {
    creep.transfer(creep.target, RESOURCE_ENERGY);

    // Switch state immediately and move since we didn't move yet this tick
    creep.target = findWithdrawTarget(creep, spawn);
    creep.state = "withdraw";

    if (creep.target)
      creep.moveTo(creep.target, {
        range: 1,
        costMatrix: addStructuresToCostMatrix(
          addCreepsToCostMatrix(getEnemyCostMatrix(enemies, 8, SWAMP_COST + 2), creeps)
        )
      });
  }
};

function findWithdrawTarget(creep: Creep, spawn: StructureSpawn): StructureContainer | Resource | undefined {
  return (
    creep.findClosestByRange([
      ...getObjectsByPrototype(StructureContainer).filter(c => c.store.getUsedCapacity(RESOURCE_ENERGY)),
      ...getObjectsByPrototype(Resource).filter(r => r.amount > 200)
    ]) || undefined
  );
}

function findTransferTarget(creep: Creep, spawn: StructureSpawn): StructureSpawn | StructureExtension | undefined {
  const targets: (StructureSpawn | StructureExtension)[] = [];

  if (spawn.store.energy < (spawn.store.getCapacity(RESOURCE_ENERGY) || 0)) {
    targets.push(spawn);
  }

  const extensions = getObjectsByPrototype(StructureExtension).filter(
    e => e.my && e.store.energy < EXTENSION_ENERGY_CAPACITY
  );

  if (extensions.length) {
    targets.push(...extensions);
  }

  return creep.findClosestByRange(targets) || undefined;
}
