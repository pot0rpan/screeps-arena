import { RoleFn } from "arena_alpha_spawn_and_swamp/main";
import { getObjectsByPrototype } from "game";
import {
  ATTACK,
  BuildableStructure,
  CONSTRUCTION_COST,
  EXTENSION_ENERGY_CAPACITY,
  RANGED_ATTACK,
  RESOURCE_ENERGY,
  STRUCTURE_PROTOTYPES,
  TERRAIN_WALL
} from "game/constants";
import {
  ConstructionSite,
  Creep,
  Resource,
  RoomPosition,
  StructureContainer,
  StructureExtension,
  StructureRampart,
  _Constructor
} from "game/prototypes";
import { createConstructionSite, getTerrainAt } from "game/utils";
import _ from "lodash";
import { addCreepsToCostMatrix, addStructuresToCostMatrix, getEnemyCostMatrix, SWAMP_COST } from "shared/costMatrix";
import { getAdjacentPositions, isPosEqualTo } from "shared/position";
import { CreepRole } from ".";

declare module "game/prototypes" {
  interface StructureContainer {
    _worker?: Id<Creep>;
  }
}

export interface WorkerCreep extends Creep {
  role: "worker";
  container: StructureContainer;
  state?: "empty_container" | "build" | "done";
  _sites?: ConstructionSite[];
}

export function isWorkerCreep(creep: Creep): creep is WorkerCreep {
  return creep.role === "worker";
}

export const run: RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>): void => {
  if (!isWorkerCreep(creep)) return;

  if (!creep.state) creep.state = "empty_container";

  const dropped = (creep.container.exists ? creep.container : creep).findInRange(
    getObjectsByPrototype(Resource),
    1
  )[0] as Resource | undefined;

  const extensionToFill = getObjectsByPrototype(StructureExtension).find(
    e => e.my && e.store.energy < EXTENSION_ENERGY_CAPACITY && e.getRangeTo(creep) <= 2
  );

  console.log("worker", creep.id, "dropped:", dropped?.id);

  // Switch states

  if (
    creep.state === "empty_container" &&
    (!creep.container.exists || creep.container.store.getUsedCapacity(RESOURCE_ENERGY) === 0)
  ) {
    console.log("worker", creep.id, "switching to building");

    creep.state = "build";

    if (!creep._sites) creep._sites = [];

    // Bail if not enough energy to be worth it
    if (!dropped || dropped.amount < CONSTRUCTION_COST.StructureRampart + CONSTRUCTION_COST.StructureExtension) {
      console.log("worker", creep.id, "bailing, not enough energy to build with");
      return;
    }

    // Place construction sites
    if (isPosEqualTo(creep, dropped)) {
      // Add any left over ones from previous containers nearby
      creep._sites.push(...creep.findInRange(getObjectsByPrototype(ConstructionSite), 3));

      getAdjacentPositions(creep)
        .filter(pos => getTerrainAt(pos) !== TERRAIN_WALL)
        .forEach((pos, i, positions) => {
          if (positions.length < 2) return;

          let structureType: _Constructor<BuildableStructure> = StructureExtension;

          if (i === 0) {
            structureType = StructureRampart;
          }

          const ret = createConstructionSite(pos.x, pos.y, structureType);

          if (ret.error) {
            console.log("csite error:", ret.error);
          } else if (ret.object) {
            console.log("placed site:", ret.object);
            creep._sites!.push(ret.object);
          }
        });
    }

    return; // Return since we need to wait a tick for sites to show up
  }

  if (creep.state === "build") {
    creep._sites = creep._sites?.filter(s => s.exists);

    if (!creep._sites?.length || (!dropped && creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0)) {
      creep.state = "done";
      delete creep.container._worker;
    }
  }

  console.log("worker", creep.id, creep.state);

  // Handle states

  const dangerousEnemies = getObjectsByPrototype(Creep).filter(
    c => !c.my && (c.hasPart(ATTACK) || c.hasPart(RANGED_ATTACK))
  );

  const costMatrix = addStructuresToCostMatrix(
    addCreepsToCostMatrix(getEnemyCostMatrix(dangerousEnemies, undefined, SWAMP_COST + 2), undefined)
  );

  // Bail if not safe
  if (creep.hits < creep.hitsMax || creep.findInRange(dangerousEnemies, 4).length) {
    creep.moveTo(startingSpawnPos, { range: 4, costMatrix });
    return;
  }

  if (creep.state === "done") {
    creep.moveTo(startingSpawnPos, { range: 12, costMatrix });

    return;
  }

  if (creep.state === "empty_container") {
    if (creep.getRangeTo(creep.container) > 1) {
      creep.moveTo(creep.container, { range: 1, costMatrix });
    } else {
      if (creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
        creep.drop(RESOURCE_ENERGY);
      } else {
        creep.withdraw(creep.container, RESOURCE_ENERGY);
      }
    }

    return;
  }

  if (creep.state === "build") {
    if (dropped) creep.pickup(dropped);

    if (extensionToFill) {
      if (creep.getRangeTo(extensionToFill) === 1) {
        creep.transfer(extensionToFill, RESOURCE_ENERGY);
      } else {
        creep.moveTo(extensionToFill, { range: 1 });
      }
      return;
    }

    let target: ConstructionSite | undefined;

    const rampartSite = creep._sites?.find(s => s.structurePrototypeName === STRUCTURE_PROTOTYPES.StructureRampart);

    if (rampartSite) {
      target = rampartSite;
    }

    const rampart = getObjectsByPrototype(StructureRampart).find(s => s.my && s.getRangeTo(creep) <= 1);

    if (rampart && !isPosEqualTo(creep, rampart)) {
      creep.moveTo(rampart);
    }

    if (!target) {
      target = _.maxBy(creep._sites, s => s.progress);
    }

    if (!target) return;

    creep.build(target);

    return;
  }
};
