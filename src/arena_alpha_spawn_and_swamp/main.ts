import { ATTACK, MOVE } from "game/constants";
import { Creep, StructureSpawn } from "game/prototypes";
import { getObjectsByPrototype } from "game/utils";

declare module "game/prototypes" {
  interface Creep {
    initialPos: RoomPosition;
  }

  interface StructureSpawn {
    spawning?: { creep: Creep; tick: number };
  }
}

const attackers: Creep[] = [];
const fillers: Creep[] = [];
const mySpawn = getObjectsByPrototype(StructureSpawn).find(i => i.my);

// Spawn starts with 500/1000 energy
// 3 containers each have 2500 energy

export function loop(): void {
  if (!attacker) {
    if (mySpawn) {
      attacker = mySpawn.spawnCreep([MOVE, ATTACK]).object;
    }
  } else {
    const enemySpawn = getObjectsByPrototype(StructureSpawn).find(i => !i.my);
    if (enemySpawn) {
      attacker.moveTo(enemySpawn);
      attacker.attack(enemySpawn);
    }
  }
}
