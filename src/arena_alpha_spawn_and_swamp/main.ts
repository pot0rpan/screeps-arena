import { arenaInfo, getTicks } from "game";
import { ATTACK, CARRY, HEAL, MOVE, RANGED_ATTACK, RESOURCE_ENERGY, TOUGH, WORK } from "game/constants";
import { Creep, RoomPosition, StructureContainer, StructureSpawn } from "game/prototypes";
import { getCpuTime, getObjectsByPrototype } from "game/utils";
import _ from "lodash";

import "shared/prototypes/CostMatrix";
import "shared/prototypes/Creep";
import "shared/prototypes/Visual";
import { Swarm } from "shared/Swarm";
import { CreepRole, roleDefender, roleDefenderMedic, roleFiller, roleHarasser, roleWorker } from "./roles";
import { SpawnManager } from "./SpawnManager";
import { isWorkerCreep, WorkerCreep } from "./roles/worker";
import { OffenseManager } from "./OffenseManager";
import { Visual } from "game/visual";

export type RoleFn = (creep: Creep, startingSpawnPos: RoomPosition, byRole: Record<CreepRole, Creep[]>) => void;

const roleFn: Record<CreepRole, RoleFn> = {
  filler: roleFiller.run,
  harasser: roleHarasser.run,
  defender: roleDefender.run,
  swarmer: () => {},
  worker: roleWorker.run,
  defender_medic: roleDefenderMedic.run
};

let startingSpawnPos: RoomPosition = null!;

let myCreeps: Creep[] = [];
let enemyCreeps: Creep[] = [];
let byRole: Record<CreepRole, Creep[]> = {
  filler: [],
  harasser: [],
  defender: [],
  defender_medic: [],
  worker: [],
  swarmer: []
};

const spawnManager = new SpawnManager();
let offenseManager: OffenseManager;

function init(): void {
  if (!startingSpawnPos) {
    startingSpawnPos = getObjectsByPrototype(StructureSpawn).find(s => s.my)!;
  }

  if (!offenseManager) {
    offenseManager = new OffenseManager(new Swarm([]), startingSpawnPos);
  }

  const creeps = getObjectsByPrototype(Creep);

  enemyCreeps = creeps.filter(c => !c.my && c.exists);

  myCreeps = creeps.filter(c => c.my && c.exists);

  byRole = Object.assign(
    { filler: [], harasser: [], defender: [], defender_medic: [], swarmer: [], worker: [] },
    _.groupBy(
      myCreeps.filter(c => c.my),
      c => c.role
    )
  );

  Object.entries(byRole).forEach(([role, creeps]) => creeps.length && console.log(`${role}: ${creeps.length}`));

  offenseManager.swarm.creeps = byRole.swarmer.filter(c => !c.isSpawning());
}

// Spawn starts with 500/1000 energy
// 3 containers each have 2500 energy

export function loop(): void {
  init();

  spawnManager.preTick();

  // Handle spawning
  spawnCreeps();

  // Run roles
  for (const c of myCreeps) {
    if (c.exists && !c.isSpawning()) {
      roleFn[c.role]?.(c, startingSpawnPos, byRole);
    }
  }

  // runSwarm();
  offenseManager.run();

  displayVisuals();
}

function displayVisuals(): void {
  const visual = new Visual();

  const friendlies = _.flatten(Object.values(byRole));
  const enemies = getObjectsByPrototype(Creep).filter(c => !c.my && c.exists && c.hits);

  // Friendly creep count
  visual.versus(friendlies.length, enemies.length, { x: 41, y: 2 }, 15, "fraction", "Friendly Creeps");

  // Friendly hits
  visual.versus(
    friendlies.reduce((sumHits, c) => sumHits + c.hits, 0),
    enemies.reduce((sumHits, c) => sumHits + c.hits, 0),
    { x: 41, y: 4 },
    15,
    "fraction",
    "Friendly Hits"
  );

  // CPU
  visual.progress(getCpuTime(), arenaInfo.cpuTimeLimit, { x: 75, y: 2 }, 15, "percent", "CPU");
}

function spawnCreeps(): void {
  const startingContainersStillFull = getObjectsByPrototype(StructureContainer).some(
    c => c.getRangeTo(startingSpawnPos) < 5 && c.store.energy
  );

  // Filler
  if (byRole.filler.length < 2 && startingContainersStillFull) {
    spawnManager.spawnCreep([CARRY, MOVE], "filler");
    return;
  }

  // Defense medic
  if (
    [...byRole.defender, ...byRole.filler, ...byRole.worker].some(d => d.hits < d.hitsMax) &&
    byRole.defender_medic.length < 1
  ) {
    spawnManager.spawnCreep([MOVE, HEAL, MOVE, HEAL], "defender_medic");
    return;
  }

  // More fillers
  if (byRole.filler.length < 6 && !startingContainersStillFull) {
    spawnManager.spawnCreep([CARRY, CARRY, MOVE, MOVE], "filler");
    return;
  }

  const dangerousEnemies = enemyCreeps.filter(e => e.hasPart(ATTACK) || e.hasPart(RANGED_ATTACK));

  // Harasser
  if (byRole.harasser.length < 1 && getTicks() > 20 && getTicks() < 200) {
    spawnManager.spawnCreep([MOVE, MOVE, MOVE, MOVE, MOVE, ATTACK], "harasser");
    return;
  }

  // Defenders
  if (dangerousEnemies.length > 0) {
    const numEnemyAttackParts = _.sumBy(dangerousEnemies, e => e.getActiveBodyparts(ATTACK));
    const numDefenderAttackParts = _.sumBy(byRole.defender, e => e.getActiveBodyparts(ATTACK));

    if (numEnemyAttackParts >= numDefenderAttackParts) {
      spawnManager.spawnCreep(
        [TOUGH, TOUGH, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, ATTACK, ATTACK, ATTACK, ATTACK, ATTACK],
        "defender"
      );
      return;
    }
  }

  // MORE fillers
  if (byRole.filler.length < 8 && !startingContainersStillFull) {
    spawnManager.spawnCreep([CARRY, CARRY, MOVE, MOVE], "filler");
    return;
  }

  // Workers
  if (byRole.swarmer.length >= 2) {
    const container = _.minBy(
      getObjectsByPrototype(StructureContainer).filter(
        c =>
          c.x > 5 &&
          c.x < 95 &&
          !c._worker &&
          c.store.getUsedCapacity(RESOURCE_ENERGY) === 2000 &&
          c.getRangeTo(startingSpawnPos) < 50 &&
          !c.findInRange(enemyCreeps, 20).length
      ),
      c => c.getRangeTo(startingSpawnPos)
    );

    console.log("new worker container found:", container?.id);

    if (container) {
      const freeWorker = byRole.worker.find(w => isWorkerCreep(w) && w.state === "done") as WorkerCreep;

      if (freeWorker) {
        freeWorker.container = container;
        freeWorker.state = "empty_container";
        freeWorker._sites = [];
        container._worker = freeWorker.id;
      } else if (byRole.worker.length < 2) {
        console.log("want to spawn worker");

        spawnManager.spawnCreep(
          [MOVE, MOVE, MOVE, MOVE, MOVE, CARRY, CARRY, WORK],
          "worker",
          <Partial<WorkerCreep>>{
            container,
            state: "empty_container"
          },
          creep => (container._worker = creep.id)
        );

        return;
      }
    }
  }

  // Swarm
  if (getTicks() < 1800) {
    const enemyDamage = _.sumBy(enemyCreeps, e => e.maxDamage());
    const swarmDamage = _.sumBy(byRole.swarmer, c => c.maxDamage());
    if (swarmDamage <= enemyDamage) {
      spawnManager.spawnCreep(
        [MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, RANGED_ATTACK, HEAL, MOVE, MOVE],
        "swarmer"
      );
      return;
    }
  }

  // More defenders because why not
  spawnManager.spawnCreep(
    [TOUGH, TOUGH, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, MOVE, ATTACK, ATTACK, ATTACK, ATTACK, ATTACK],
    "defender"
  );
}
