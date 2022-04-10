import { ATTACK, HEAL, RANGED_ATTACK } from "game/constants";
import { initAttackSquads, runAttackSquads } from "./attackers";
import { Creep } from "game/prototypes";
import { getObjectsByPrototype } from "game/utils";
import { runTowers } from "./towers";
import { Flag } from "arena";
import { runDefenders } from "./defenders";

declare module "game/prototypes" {
  interface Creep {
    initialPos: RoomPosition;
  }
}

// You can also import your files like this:
// import {roleAttacker} from './roles/attacker.mjs';

// We can define global objects that will be valid for the entire match.
// The game guarantees there will be no global reset during the match.
// Note that you cannot assign any game objects here, since they are populated on the first tick, not when the script is initialized.
let isFirstTick = true;
let attackers: Creep[];
let defenders: Creep[];
let enemyCreeps: Creep[];
let myFlag: Flag;
let enemyFlag: Flag;

// This is the only exported function from the main module. It is called every tick.
export function loop(): void {
  // Load or clean globals
  if (isFirstTick) {
    const myCreeps = getObjectsByPrototype(Creep).filter(i => i.my);

    attackers = myCreeps.filter(creep => creep.body.some(part => part.type === RANGED_ATTACK || part.type === HEAL));
    defenders = myCreeps.filter(creep => creep.body.some(part => part.type === ATTACK));
    enemyCreeps = getObjectsByPrototype(Creep).filter(i => !i.my);
    myFlag = getObjectsByPrototype(Flag).find(i => i.my) as Flag;
    enemyFlag = getObjectsByPrototype(Flag).find(i => !i.my) as Flag;

    initAttackSquads(attackers);
  } else {
    attackers = attackers.filter(creep => creep.exists);
    defenders = defenders.filter(creep => creep.exists);
    enemyCreeps = enemyCreeps.filter(creep => creep.exists);
  }

  console.log("Creeps:", attackers.length + defenders.length, "vs", enemyCreeps.length);
  console.log(
    "Parts:",
    [...attackers, ...defenders].reduce((sum, c) => sum + c.body.length, 0),
    "vs",
    enemyCreeps.reduce((sum, c) => sum + c.body.length, 0)
  );
  console.log(
    "Hits:",
    [...attackers, ...defenders].reduce((sum, c) => sum + c.hits, 0),
    "vs",
    enemyCreeps.reduce((sum, c) => sum + c.hits, 0)
  );

  runTowers(myFlag, enemyCreeps, [...attackers, ...defenders]);
  runDefenders(defenders, enemyCreeps, myFlag, enemyFlag);
  runAttackSquads([...attackers, ...defenders], enemyCreeps, myFlag, enemyFlag);

  isFirstTick = false;
}

// function meleeAttacker(creep: Creep) {
//   // Here is the alternative to the creep "memory" from Screeps World. All game objects are persistent. You can assign any property to it once, and it will be available during the entire match.
//   if (!creep.initialPos) {
//     creep.initialPos = { x: creep.x, y: creep.y };
//   }

//   const targets = enemyCreeps
//     .filter(i => getRange(i, creep.initialPos) < 10)
//     .sort((a, b) => getRange(a, creep) - getRange(b, creep));

//   if (targets.length > 0) {
//     creep.moveTo(targets[0]);
//     creep.attack(targets[0]);
//   } else {
//     creep.moveTo(creep.initialPos);
//   }
// }

// function rangedAttacker(creep: Creep) {
//   const targets = enemyCreeps.sort((a, b) => getRange(a, creep) - getRange(b, creep));

//   if (targets.length > 0) {
//     creep.rangedAttack(targets[0]);
//   }

//   if (enemyFlag) {
//     creep.moveTo(enemyFlag);
//   }

//   const range = 3;
//   const enemiesInRange = enemyCreeps.filter(i => getRange(i, creep) < range);
//   if (enemiesInRange.length > 0) {
//     flee(creep, enemiesInRange, range);
//   }
// }

// function healer(creep: Creep) {
//   const targets = myCreeps.filter(i => i !== creep && i.hits < i.hitsMax).sort((a, b) => a.hits - b.hits);

//   if (targets.length) {
//     creep.moveTo(targets[0]);
//   } else {
//     if (enemyFlag) {
//       creep.moveTo(enemyFlag);
//     }
//   }

//   const healTargets = myCreeps.filter(i => getRange(i, creep) <= 3).sort((a, b) => a.hits - b.hits);

//   if (healTargets.length > 0) {
//     if (getRange(healTargets[0], creep) === 1) {
//       creep.heal(healTargets[0]);
//     } else {
//       creep.rangedHeal(healTargets[0]);
//     }
//   }

//   const range = 7;
//   const enemiesInRange = enemyCreeps.filter(i => getRange(i, creep) < range);
//   if (enemiesInRange.length > 0) {
//     flee(creep, enemiesInRange, range);
//   }

//   if (enemyFlag) {
//     creep.moveTo(enemyFlag);
//   }
// }

// function flee(creep: Creep, targets: GameObject[], range: number) {
//   const result = searchPath(
//     creep,
//     targets.map(i => ({ pos: i, range })),
//     { flee: true }
//   );
//   if (result.path.length > 0) {
//     const direction = getDirection(result.path[0].x - creep.x, result.path[0].y - creep.y);
//     creep.move(direction);
//   }
// }
