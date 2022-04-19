import { ATTACK, HEAL, RANGED_ATTACK } from "game/constants";
import { initAttackSquads, initAttackSquads2, runAttackSquads } from "./attackers";
import { Creep, RoomPosition } from "game/prototypes";
import { getObjectsByPrototype } from "game/utils";
import { runTowers } from "./towers";
import { Flag } from "arena";
import { runDefenders, runHealDefender } from "./defenders";
import { printComparison } from "utils/logging";
import _ from "lodash";
import { AttackManager } from "./Attack";
import { hasPart } from "shared/creep";

// declare module "game/prototypes" {
//   interface Creep {
//     initialPos: RoomPosition;
//   }
// }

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
let attackManager: AttackManager;

// This is the only exported function from the main module. It is called every tick.
export function loop(): void {
  // Load or clean globals
  if (isFirstTick) {
    const myCreeps = getObjectsByPrototype(Creep).filter(i => i.my);

    const defender = myCreeps.find(creep => hasPart(creep, HEAL)) as Creep;

    attackers = myCreeps.filter(creep => creep.id !== defender.id);
    defenders = [defender];

    // attackers = myCreeps.filter(creep => hasPart(creep, RANGED_ATTACK) || hasPart(creep, HEAL));
    // defenders = myCreeps.filter(creep => hasPart(creep, ATTACK));
    enemyCreeps = getObjectsByPrototype(Creep).filter(i => !i.my);
    myFlag = getObjectsByPrototype(Flag).find(i => i.my) as Flag;
    enemyFlag = getObjectsByPrototype(Flag).find(i => !i.my) as Flag;

    // attackManager = new AttackManager(myFlag, enemyFlag, attackers);
    initAttackSquads2(attackers);
  } else {
    attackers = attackers.filter(creep => creep.exists);
    defenders = defenders.filter(creep => creep.exists);
    enemyCreeps = enemyCreeps.filter(creep => creep.exists);
  }

  printComparison("Creeps", attackers.length + defenders.length, enemyCreeps.length);
  printComparison(
    "Parts",
    [...attackers, ...defenders].reduce((sum, c) => sum + c.body.length, 0),
    enemyCreeps.reduce((sum, c) => sum + c.body.length, 0)
  );
  printComparison(
    "Heal Parts",
    _.sumBy([...attackers, ...defenders], c => _.sumBy(c.body, p => (p.type === HEAL && p.hits ? 1 : 0))),
    _.sumBy(enemyCreeps, c => _.sumBy(c.body, p => (p.type === HEAL && p.hits ? 1 : 0)))
  );
  printComparison(
    "Hits",
    [...attackers, ...defenders].reduce((sum, c) => sum + c.hits, 0),
    enemyCreeps.reduce((sum, c) => sum + c.hits, 0)
  );

  runTowers(myFlag, enemyCreeps, [...attackers, ...defenders]);
  // runDefenders(defenders, enemyCreeps, myFlag, enemyFlag);
  runHealDefender(defenders, myFlag);
  runAttackSquads(attackers, defenders, enemyCreeps, myFlag, enemyFlag);
  // attackManager.run([...attackers, ...defenders], enemyCreeps);

  isFirstTick = false;
}
