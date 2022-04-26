import { arenaInfo, getCpuTime } from "game";
import { HEAL } from "game/constants";
import { Creep } from "game/prototypes";
import { getObjectsByPrototype } from "game/utils";
import { Visual } from "game/visual";
import { Flag } from "arena";
import _ from "lodash";

import "shared/prototypes/Visual";
import "shared/prototypes/Creep";
import "shared/prototypes/CostMatrix";

import { printComparison } from "utils/logging";
import { hasPart } from "shared/creep";
import { OffenseManager } from "./OffenseManager";
import { runTowers } from "./towers";
import { getBaseCostMatrix } from "shared/costMatrix";

let isFirstTick = true;
let attackers: Creep[];
let defenders: Creep[];
let enemyCreeps: Creep[];
let myFlag: Flag;
let enemyFlag: Flag;
let offenseManager: OffenseManager;

let STARTING_HITS = 12800;

function displayVisuals(friendlies: Creep[], enemies: Creep[]): void {
  const visual = new Visual();

  // Friendly creep count
  visual.progress(friendlies.length, 14, { x: 20, y: 2 }, 15, "fraction", "Friendly Creeps");

  // Friendly creep count
  visual.progress(enemies.length, 14, { x: 40, y: 2 }, 15, "fraction", "Friendly Creeps");

  // Friendly hits
  visual.progress(
    friendlies.reduce((sumHits, c) => sumHits + c.hits, 0),
    STARTING_HITS,
    { x: 20, y: 4 },
    15,
    "fraction",
    "Friendly Hits"
  );

  // Enemy hits
  visual.progress(
    enemies.reduce((sumHits, c) => sumHits + c.hits, 0),
    STARTING_HITS,
    { x: 40, y: 4 },
    15,
    "fraction",
    "Enemy Hits"
  );

  // CPU
  visual.progress(
    getCpuTime(),
    isFirstTick ? arenaInfo.cpuTimeLimitFirstTick : arenaInfo.cpuTimeLimit,
    { x: 75, y: 2 },
    15,
    "percent",
    "CPU"
  );
}

// This is the only exported function from the main module. It is called every tick.
export function loop(): void {
  // Load or clean globals
  if (isFirstTick) {
    const myCreeps = getObjectsByPrototype(Creep).filter(i => i.my);

    const defender = myCreeps.find(creep => hasPart(creep, HEAL)) as Creep;

    attackers = myCreeps.filter(creep => creep.id !== defender.id);
    defenders = [defender];

    enemyCreeps = getObjectsByPrototype(Creep).filter(i => !i.my);
    myFlag = getObjectsByPrototype(Flag).find(i => i.my) as Flag;
    enemyFlag = getObjectsByPrototype(Flag).find(i => !i.my) as Flag;

    offenseManager = new OffenseManager(myFlag, enemyFlag, attackers, enemyCreeps);

    // Call this so it gets cached with flag data, then we don't need to pass it the rest of the game
    getBaseCostMatrix(myFlag, enemyFlag);
  } else {
    attackers = attackers.filter(creep => creep.exists);
    defenders = defenders.filter(creep => creep.exists);
    enemyCreeps = enemyCreeps.filter(creep => creep.exists);
  }

  printComparison(
    "Heal Parts",
    _.sumBy([...attackers, ...defenders], c => _.sumBy(c.body, p => (p.type === HEAL && p.hits ? 1 : 0))),
    _.sumBy(enemyCreeps, c => _.sumBy(c.body, p => (p.type === HEAL && p.hits ? 1 : 0)))
  );

  defenders.forEach(c => {
    c.moveTo(myFlag);
    c.heal(c);
  });

  offenseManager.run(attackers, enemyCreeps);
  runTowers(myFlag, enemyCreeps, attackers);

  displayVisuals([...attackers, ...defenders], enemyCreeps);

  isFirstTick = false;
}
