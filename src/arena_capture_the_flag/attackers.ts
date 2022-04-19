import {
  ATTACK,
  HEAL,
  HEAL_POWER,
  MOVE,
  RANGED_ATTACK,
  RANGED_ATTACK_POWER,
  RANGED_HEAL_POWER,
  TERRAIN_SWAMP,
  TERRAIN_WALL
} from "game/constants";
import { BodyPart, Flag } from "arena";
import { Creep, Id, RoomPosition, StructureTower } from "game/prototypes";
import { getAdjacentPositions, getLinearRangeTo } from "shared/position";
import { getObjectById, getObjectsByPrototype, getTerrainAt, getTicks } from "game";
import { Squad } from "./Squad";
import _ from "lodash";
import { getActiveBodyparts, hasPart, moveRatio } from "shared/creep";
import { CostMatrix } from "game/path-finder";
import { Visual } from "game/visual";
import { getMaxDamage, RANGED_MASS_ATTACK_POWER } from "shared/combat";
import { findClosestByRange } from "game/utils";

let squads: Squad[] = [];
let enemyStillAtStart = true;
let baseCm: CostMatrix = null!;

const PICKUP_RANGE = 6;

function initCm(): void {
  if (!baseCm) {
    baseCm = new CostMatrix();

    for (let x = 0; x < 100; x++) {
      for (let y = 0; y < 100; y++) {
        const terr = getTerrainAt({ x, y });
        if (terr === TERRAIN_WALL) {
          baseCm.set(x, y, 255);
        } else if (terr === TERRAIN_SWAMP) {
          baseCm.set(x, y, 150);
        }
      }
    }

    for (const t of getObjectsByPrototype(StructureTower)) {
      if (!t.my) baseCm.set(t.x, t.y, 255);
    }
  }
}

function getEnemyCm(enemies: Creep[], range = 0): CostMatrix {
  const cm = baseCm.clone();

  enemies.forEach(e => {
    cm.set(e.x, e.y, 100);

    if (range) {
      getAdjacentPositions(e, range).forEach(pos => cm.set(pos.x, pos.y, 100));
    }
  });

  return cm;
}

/** Create initial squads, to be called at start of game */
export function initAttackSquads2(offenseCreeps: Creep[]): void {
  const attackers: Creep[] = [];
  const rangers: Creep[] = [];
  const healers: Creep[] = [];

  for (const creep of offenseCreeps) {
    if (hasPart(creep, RANGED_ATTACK)) {
      rangers.push(creep);
    } else if (hasPart(creep, HEAL)) {
      healers.push(creep);
    } else if (hasPart(creep, ATTACK)) {
      attackers.push(creep);
    }
  }

  /*
Old:
H R
H R
H R
H R
H R
H R

New:
A
H A
H R
H R
H R
H R
R R
*/

  squads.push(new Squad(attackers.pop()!));
  squads.push(new Squad(attackers.pop()!, healers.pop()));
  squads.push(new Squad(rangers.pop()!, rangers.pop()));

  for (let i = 0; i < rangers.length; i++) {
    squads.push(new Squad(rangers[i], healers[i]));
  }
}

/** Create initial squads, to be called at start of game */
export function initAttackSquads(offenseCreeps: Creep[]): void {
  const attackers: Creep[] = [];
  const rangers: Creep[] = [];
  const healers: Creep[] = [];

  for (const creep of offenseCreeps) {
    if (hasPart(creep, RANGED_ATTACK)) {
      rangers.push(creep);
    } else if (hasPart(creep, HEAL)) {
      healers.push(creep);
    } else if (hasPart(creep, ATTACK)) {
      attackers.push(creep);
    }
  }

  /*
Old:
H R
H R
H R
H R
H R
H R

New:
A
H A
H R
H R
H R
H R
R R
*/

  if (attackers.length === 2) {
  }

  for (let i = 0; i < rangers.length; i++) {
    const newSquad = new Squad(rangers[i], healers[i]);
    // Not effective at higher ELO with actual defenders, need to wait until we kill all other range/healers
    // if (i === 0) newSquad.state = "flag";
    squads.push(newSquad);
  }
}

function cleanSquads(): void {
  const partialSquads: Squad[] = [];

  squads = squads.filter(squad => squad.leader?.exists || squad.other?.exists);

  for (const squad of squads) {
    if (!squad.leader?.exists) {
      squad.leader = squad.other;
      delete squad.other;
      partialSquads.push(squad);
    } else if (!squad.other?.exists) {
      partialSquads.push(squad);
    } else {
      if (
        !squad.leader.body.find(part => part.type === RANGED_ATTACK) &&
        squad.other.body.find(part => part.type === RANGED_ATTACK)
      ) {
        const newLeader = squad.other;
        squad.other = squad.leader;
        squad.leader = newLeader;
      }
    }
  }

  // Can't do anything if only one partial squad
  if (partialSquads.length < 2) {
    return;
  }

  for (let i = 0; i < partialSquads.length; i += 2) {
    const s1 = partialSquads[i];
    const s2 = partialSquads[i + 1];
    if (!s2) break;

    const c1 = s1.leader;
    const c2 = s2.leader;

    // Need to typeguard instead
    if (!c1 || !c2) continue;

    const c1Size = c1.body.reduce((sum, part) => sum + (part.type === RANGED_ATTACK ? 1 : 0), 0);
    const c2Size = c2.body.reduce((sum, part) => sum + (part.type === RANGED_ATTACK ? 1 : 0), 0);

    if (c1Size >= c2Size) {
      // Move second creep to first squad
      s1.other = c2;

      // Delete empty second squad
      squads = squads.filter(squad => squad.leader?.id !== c2.id);
    } else {
      // Move first creep to second squad
      s2.other = c1;

      // Delete empty first squad
      squads = squads.filter(squad => squad.leader?.id !== c1.id);
    }
  }
}

const assignedParts: Record<string, number> = {};

function assignPartPickups2(enemies: Creep[]): void {
  // Don't assign too many pickup squads
  if (squads.filter(s => s.state === "pickup").length >= Math.floor(squads.length / 3)) {
    return;
  }

  const parts = getObjectsByPrototype(BodyPart);
  let leaders = squads
    .filter(s => s.state !== "pickup" && s.state !== "retreat" && !s.findInRange(enemies, 8).length)
    .map(s => s.leader as Creep);

  for (const part of parts) {
    if (assignedParts[part.id]) continue;

    let validLeaders = leaders;
    let closestSquadLeader: Creep | null = null;

    // Assign MOVE to balanced creeps, non-MOVE to creeps already with extra MOVE
    if (part.type === MOVE) {
      validLeaders = leaders.filter(l => moveRatio(l) <= 1);
    } else {
      validLeaders = leaders.filter(l => moveRatio(l) > 1);
    }

    console.log(part.type, validLeaders.length, "valid leaders");

    switch (part.type) {
      case ATTACK:
        validLeaders = validLeaders.filter(l => hasPart(l, ATTACK));
        break;
      case RANGED_ATTACK:
      case HEAL:
        validLeaders = validLeaders.filter(l => !hasPart(l, ATTACK));
        break;
    }

    if (enemyStillAtStart) {
      closestSquadLeader = part.findClosestByRange(validLeaders);
    } else {
      closestSquadLeader = part.findClosestByRange(validLeaders.filter(l => l.getRangeTo(part) < PICKUP_RANGE));
    }

    if (closestSquadLeader && closestSquadLeader.findPathTo(part).length < part.ticksToDecay * 0.8) {
      const closestSquad = squads.find(s => s.leader?.id === closestSquadLeader?.id);

      if (closestSquad) {
        // Assign to squad
        closestSquad.state = "pickup";
        closestSquad.target = part;
        assignedParts[part.id] = closestSquad.id;
        leaders = leaders.filter(l => l.id !== closestSquadLeader?.id);
      }
    }
  }
}

function assignPartPickups(enemies: Creep[]): void {
  // Don't assign too many pickup squads
  if (squads.filter(s => s.state === "pickup").length >= Math.floor(squads.length / 3)) {
    return;
  }

  const parts = getObjectsByPrototype(BodyPart).filter(part => part.type !== ATTACK);

  for (const part of parts) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    if (assignedParts[part.id]) continue;

    let closestSquadLeader: Creep | null = null;
    const leaders = squads
      .filter(s => s.state !== "pickup" && !s.findInRange(enemies, 8).length)
      .map(s => s.leader as Creep);

    if (part.type === MOVE) {
      if (enemyStillAtStart) {
        closestSquadLeader = part.findClosestByRange(leaders);
      } else {
        closestSquadLeader = part.findClosestByRange(
          leaders.filter(l => l.fatigue && l.getRangeTo(part) < PICKUP_RANGE)
        );
      }
    } else {
      if (enemyStillAtStart) {
        closestSquadLeader = part.findClosestByRange(leaders);
      } else {
        closestSquadLeader = part.findClosestByRange(leaders.filter(l => l.getRangeTo(part) < PICKUP_RANGE));
      }
    }

    if (closestSquadLeader && closestSquadLeader.findPathTo(part).length < part.ticksToDecay * 0.8) {
      const closestSquad = squads.find(s => s.leader?.id === closestSquadLeader?.id);

      if (closestSquad) {
        // Assign to squad
        closestSquad.state = "pickup";
        closestSquad.target = part;
        assignedParts[part.id] = closestSquad.id;
      }
    }
  }
}

const FLAG_ATTEMPT_TICKS = 700;
const MAX_FLAG_ATTEMPTS = 2;
let lastFlagAttempt = -600;
let numFlagAttempts = 0;

function assignFlagRunners(enemyFlag: Flag, enemies: Creep[]): void {
  console.log("Last flag rush:", getTicks() - lastFlagAttempt, " Attempts:", numFlagAttempts, "of", MAX_FLAG_ATTEMPTS);

  if (numFlagAttempts >= MAX_FLAG_ATTEMPTS) return;

  // Don't let all creeps get killed due to failed flag runs unless very late game
  if (getTicks() < 1850 && getTicks() - lastFlagAttempt < FLAG_ATTEMPT_TICKS) return;

  // Only 1 flag runner squad at a time
  if (squads.some(s => s.state === "flag")) return;

  // Don't rush too early, but try to rush if we find an opening
  if ((getTicks() < 1850 || enemies.length > 2) && enemies.some(e => e.getRangeTo(enemyFlag) <= 20)) {
    return;
  }

  const potentialSquads = squads.filter(
    s =>
      (!s.leader || !s.leader.fatigue) &&
      (!s.other || !s.other.fatigue) &&
      (hasPart(s.leader, HEAL) || _.sumBy(s.other?.body, part => (part.type === HEAL && part.hits ? 1 : 0)) >= 3)
  );

  const closestSquad = potentialSquads.sort((a, b) => a.getRangeTo(enemyFlag) - b.getRangeTo(enemyFlag))[0];

  if (closestSquad) {
    closestSquad.state = "flag";
    lastFlagAttempt = getTicks();
    numFlagAttempts++;
  }
}

type InRangeRange = 1 | 2 | 3;

interface SwarmCreepStats {
  creep: Creep;
  friendliesInRange: Record<InRangeRange, Creep[]>;
  enemiesInRange: Record<InRangeRange, Creep[]>;
  potentialDamageTaken: number;
  maxHealsInRange: number;
  canHeal: boolean;
  canRangedAttack: boolean;
  canAttack: boolean;
}

let stats: { [id: string]: SwarmCreepStats } = {};
/** To be called at the beginning of each tick */
function initStats(friendlies: Creep[], enemies: Creep[]): void {
  stats = {};

  for (const c1 of friendlies) {
    if (!c1.exists) {
      continue;
    }

    const creepStats: SwarmCreepStats = (stats[c1.id] = {
      creep: c1,
      enemiesInRange: { 1: [], 2: [], 3: [] },
      friendliesInRange: { 1: [], 2: [], 3: [] },
      potentialDamageTaken: 0,
      maxHealsInRange: 0,
      canHeal: getActiveBodyparts(c1, HEAL) > 0,
      canAttack: getActiveBodyparts(c1, ATTACK) > 0,
      canRangedAttack: getActiveBodyparts(c1, RANGED_ATTACK) > 0
    });

    // Populate enemiesInRange
    for (const e of enemies) {
      const range = c1.getRangeTo(e);

      if (range > 3) continue;
      creepStats.enemiesInRange[3].push(e);

      if (range > 2) continue;
      creepStats.enemiesInRange[2].push(e);

      if (range > 1) continue;
      creepStats.enemiesInRange[1].push(e);
    }

    // Populate friendliesInRange
    for (const c2 of friendlies) {
      if (c1.id === c2.id) continue;

      const range = c1.getRangeTo(c2);

      if (range > 3) continue;
      creepStats.friendliesInRange[3].push(c2);

      if (range > 2) continue;
      creepStats.friendliesInRange[2].push(c2);

      if (range > 1) continue;
      creepStats.friendliesInRange[1].push(c2);
    }

    creepStats.potentialDamageTaken = getMaxDamage(creepStats.enemiesInRange[3], c1);
  }
}

function healSwarm(): void {
  const needHeals = Object.values(stats).filter(
    ({ creep, potentialDamageTaken }) => creep.hits - potentialDamageTaken < creep.hitsMax
  );
  const byDamage = _.sortBy(needHeals, ({ creep, potentialDamageTaken }) => creep.hits - potentialDamageTaken);

  const canHeal = new Set(
    Object.values(stats)
      .filter(c => c.canHeal)
      .map(c => c.creep.id)
  );

  nextInjuredCreep: for (const needsHeals of byDamage) {
    let hitsRemaining = needsHeals.creep.hits - needsHeals.potentialDamageTaken;

    for (let range = 1; range <= 3; range++) {
      for (const healer of needsHeals.friendliesInRange[range as InRangeRange]) {
        if (canHeal.size === 0) break nextInjuredCreep;
        if (hitsRemaining <= 0) continue nextInjuredCreep;
        if (!canHeal.has(healer.id)) continue;
        if (range > 1 && stats[healer.id].canRangedAttack) continue; // If will only deal 4 heals at range and can attack, attack instead

        if (range <= 1) {
          healer.heal(needsHeals.creep);
          hitsRemaining -= HEAL_POWER;
        } else {
          healer.rangedHeal(needsHeals.creep);
          hitsRemaining -= RANGED_HEAL_POWER;
          stats[healer.id].canRangedAttack = false;
        }

        canHeal.delete(healer.id);
        stats[healer.id].canAttack = false;
      }
    }
  }

  if (canHeal.size) {
    console.log(canHeal.size, "healers healing themselves");
    for (const id of [...canHeal]) {
      const healer = getObjectById(id);
      healer?.heal(healer);
    }
  }
}

function attackEnemies(enemies: Creep[]): void {
  const canRangedAttack = Object.values(stats).filter(c => c.canRangedAttack);
  const canAttack = Object.values(stats).filter(c => c.canAttack);

  const byHits = enemies.sort((a, b) => a.hits - b.hits);

  nextCreep: for (const { creep, enemiesInRange } of canRangedAttack) {
    const rmaDamage = _.sumBy(enemiesInRange[3], e => RANGED_MASS_ATTACK_POWER[e.getRangeTo(creep) as InRangeRange]);

    if (rmaDamage > RANGED_ATTACK_POWER) {
      creep.rangedMassAttack();
      continue nextCreep;
    }

    const inRangeIds = new Set(enemiesInRange[3].map(e => e.id));

    for (const enemy of byHits) {
      if (inRangeIds.has(enemy.id)) {
        creep.rangedAttack(enemy);
        continue nextCreep;
      }
    }
  }

  nextCreep: for (const { creep, enemiesInRange } of canAttack) {
    const inRangeIds = new Set(enemiesInRange[1].map(e => e.id));

    for (const enemy of byHits) {
      if (inRangeIds.has(enemy.id)) {
        creep.attack(enemy);
        continue nextCreep;
      }
    }

    const mostDamaged = _.minBy(enemiesInRange[1], e => e.hits);

    if (mostDamaged) {
      creep.attack(mostDamaged);
    }
  }
}

let reswarmCount = 0;

export function runAttackSquads(
  attackers: Creep[],
  defenders: Creep[],
  enemies: Creep[],
  myFlag: Flag,
  enemyFlag: Flag
): void {
  if (!myFlag || !enemyFlag) return;

  const friendlies = [...attackers, ...defenders];

  initStats(friendlies, enemies);
  healSwarm();
  attackEnemies(enemies);

  initCm();

  const costMatrix = getEnemyCm(enemies);

  // Squad ID visual
  squads.forEach(
    s =>
      s.leader?.x &&
      s.leader.y &&
      new Visual().text(s.id.toString(), s.leader, {
        font: 0.5,
        color: s.state === "retreat" ? "orange" : undefined
      }) &&
      s.other?.x &&
      s.leader.y &&
      new Visual().text(s.id.toString(), s.other, { font: 0.5, color: s.state === "retreat" ? "orange" : undefined })
  );

  cleanSquads();
  if (getTicks() < 1500) {
    assignPartPickups2(enemies);
  }
  assignFlagRunners(enemyFlag, enemies);

  // Start by only picking up, until enemy actually leaves start
  if (getTicks() > 1500) {
    enemyStillAtStart = false;
  } else {
    enemyStillAtStart = enemies.filter(c => c.getRangeTo(enemyFlag) > 12).length <= 1;
  }

  if (!enemies.length) {
    console.log("No enemies left, capturing flag");
    squads
      .sort((a, b) => a.getRangeTo(enemyFlag) - b.getRangeTo(enemyFlag))
      .forEach(squad => (squad.isGrouped() ? squad.moveTo(enemyFlag, { costMatrix }) : squad.regroup()));
    return;
  }

  // Filter out lone decoy creeps if we still have a defender. 12 self HEAL per tick can take on 1 healer or ranger, not attacker though
  // but haven't seen lone attacker decoys yet, they're too important to lose like that
  let targetCreep = myFlag.findClosestByRange(
    defenders.length && enemies.length > 3 ? enemies.filter(e => e.findInRange(enemies, 5).length > 2) : enemies
  );

  let reswarming = false;
  const closestFriendlyToFlag = _.minBy(attackers, f => f.getRangeTo(myFlag))?.getRangeTo(myFlag) || Infinity;
  const closestEnemyToFlag = _.minBy(enemies, e => e.getRangeTo(myFlag))?.getRangeTo(myFlag) || Infinity;
  const minDistanceFriendlyToEnemy = attackers.reduce(
    (min1, f) =>
      Math.min(
        min1,
        enemies.reduce((min2, e) => Math.min(min2, e.getRangeTo(f)), Infinity)
      ),
    Infinity
  );

  if (
    closestEnemyToFlag &&
    closestFriendlyToFlag &&
    closestEnemyToFlag < 50 &&
    minDistanceFriendlyToEnemy > 5 &&
    (closestEnemyToFlag < closestFriendlyToFlag + 5 || closestEnemyToFlag < 10 || closestFriendlyToFlag > 15)
  ) {
    console.log("RETREAT!!!");
    reswarmCount = 0;
  } else if (squadsAreSwarmed()) {
    console.log("Squads grouped");
    reswarmCount = 0;
  } else {
    reswarming = reswarmSquads(reswarmCount, myFlag, enemyStillAtStart ? null : targetCreep);
    if (reswarming) {
      reswarmCount++;
    } else {
      reswarmCount = Math.max(0, reswarmCount >> 1);
    }
  }

  if (targetCreep && getLinearRangeTo(targetCreep, myFlag) > 60) {
    targetCreep = null;
  }
  if (!targetCreep) {
    targetCreep = squads.find(s => s.leader && s.state !== "retreat")?.leader?.findClosestByRange(enemies) || null;
  }

  console.log({ reswarm: reswarmCount });

  const shouldRetreat = squads.filter(s => s.state === "retreat").length >= 1;

  for (const squad of squads) {
    console.log("squad", squad.id, squad.state);

    if (squad.state === "flag") {
      if (squad.leader) new Visual().line(squad.leader, enemyFlag, { color: "purple", opacity: 0.5 });

      // Abort if too dangerous
      const enemiesInRange = squad.leader?.findInRange(enemies, 20).length || 0;
      const rangeToFlag = squad.getRangeTo(enemyFlag);

      if (enemiesInRange >= 2 && rangeToFlag > 5) {
        squad.state = "attack";
      } else {
        if (squad.isGrouped()) {
          squad.moveTo(enemyFlag, { costMatrix: getEnemyCm(enemies, 8) });
        } else {
          squad.regroup();
        }
        continue;
      }
    }

    // Switch state
    if (squad.state === "regroup" && (!squad.isFullSquad() || squad.leader.getRangeTo(squad.other) === 1)) {
      squad.state = "attack";
    } else if (squad.state !== "regroup" && squad.isFullSquad() && squad.leader.getRangeTo(squad.other) > 1) {
      squad.state = "regroup";
    } else if (
      squad.state !== "retreat" &&
      [squad.leader, squad.other].some(c => c?.exists && c.hits < c.hitsMax * 0.65)
    ) {
      squad.state = "retreat";
    } else if (
      squad.state === "pickup" &&
      (!squad.target?.exists || (!enemyStillAtStart && squad.getRangeTo(squad.target) > PICKUP_RANGE))
    ) {
      squad.state = "attack";
    } else if (
      squad.state === "retreat" &&
      [squad.leader, squad.other].every(c => !c?.exists || c.hits >= c.hitsMax * 0.85)
    ) {
      squad.state = "attack";
    }

    // Already moving if regrouping and attacking, otherwise let state-specific moves happen
    if (reswarming && squad.state === "attack") {
      continue;
    }

    if (squad.state === "regroup") {
      squad.regroup();
      continue;
    }

    if (shouldRetreat || squad.state === "retreat") {
      // If friendlies have HEAL parts, stay near them, otherwise retreat for flag for tower healing
      // if (squads.some(s => hasPart(s.leader, HEAL) || hasPart(s.other, HEAL))) {
      //   if (squad.findInRange(enemies, 3).length) {
      //     squad.flee(enemies, 4);
      // } else if (targetCreep) {
      //   squad.moveTo(targetCreep, { costMatrix, range: 1 });
      // } else {
      squad.moveTo(
        myFlag,
        { range: 5, costMatrix },
        squad.other && squad.leader && squad.leader.hits < squad.other.hits
      );
      // }
      // } else {
      //   squad.moveTo(myFlag, { range: 6, costMatrix });
      // }

      continue;
    }

    if (squad.state === "pickup" && squad.target) {
      if (squad.leader) new Visual().line(squad.leader, squad.target, { color: "white", opacity: 0.5 });
      squad.moveTo(squad.target /* { costMatrix } */); // If swarm isn't moving they don't mark their positions, so don't use shared cm
      continue;
    }

    if (squad.state === "attack") {
      if (!squad.hasLeader()) {
        continue;
      }

      if (enemyStillAtStart) {
        squad.flee(enemies, 20);
        continue;
      }

      // const costMatrix = baseCm.clone();

      // // Try to stay near friendlies
      // friendlies.forEach(f =>
      //   getAdjacentPositions(f).forEach(pos => costMatrix.set(pos.x, pos.y, Math.max(1, costMatrix.get(pos.x, pos.y))))
      // );

      // If we may beat them to their flag, rush it
      if (squad.getRangeTo(enemyFlag) <= 20 && !enemies.some(e => e.getRangeTo(enemyFlag) <= 30)) {
        squad.moveTo(enemyFlag, { costMatrix });
        new Visual().line(squad.leader, enemyFlag, { color: "red", opacity: 0.5 });
      }

      // Wait a bit to defend against rushes
      if (
        getTicks() < 100 &&
        ((targetCreep && targetCreep.getRangeTo(myFlag) > 20) ||
          (enemies.length && (squad.leader.findClosestByRange(enemies) as Creep).getRangeTo(myFlag) > 20))
      ) {
        continue;
      }

      if (targetCreep) {
        // Pursue closest hostile to our flag, we already attack nearby hostiles no matter what above
        squad.moveTo(targetCreep, { costMatrix, range: 1 });
        new Visual().line(squad.leader, targetCreep, { color: "red", opacity: 0.5 });
      } else if (enemies.length) {
        const closeTarget = squad.leader.findClosestByRange(enemies) as Creep;
        squad.moveTo(closeTarget, { costMatrix, range: 1 });
        new Visual().line(squad.leader, closeTarget, { color: "red", opacity: 0.5 });
      }
    }
  }
}

const SWARM_RANGE = 2;

/** Returns true if we still aren't in position yet */
function reswarmSquads(separatedCount: number, myFlag: Flag, targetPos?: RoomPosition | null): boolean {
  const TARGET_WEIGHT = 1;
  const RANGE = SWARM_RANGE + Math.floor(separatedCount >> 2);
  let sumX = 0;
  let sumY = 0;

  let swarmSquads = squads.filter(s => s.state !== "pickup" && s.state !== "flag");
  if (!swarmSquads.length) return false;
  let denominator = 0;

  for (const squad of swarmSquads) {
    if (!squad.leader) continue;

    sumX += squad.leader.x;
    sumY += squad.leader.y;
    denominator++;

    // Extra weight to retreating squads
    if (squad.state === "retreat") {
      sumX += squad.leader.x * 2;
      sumY += squad.leader.y * 2;
      denominator += 2;
    }
  }

  // if (targetPos) {
  //   for (let i = 0; i < TARGET_WEIGHT; i++) {
  //     sumX += targetPos.x;
  //     sumY += targetPos.y;
  //     denominator++;
  //   }
  // }

  let avgPos = { x: Math.round(sumX / denominator), y: Math.round(sumY / denominator) };

  // Find closest non-swamp/wall pos to target pos
  let iterations = 0;
  while (getTerrainAt(avgPos) > 0) {
    iterations++;
    const adjacentPositions = getAdjacentPositions(avgPos, 1 + iterations);

    const openPos = adjacentPositions.find(pos => getTerrainAt(pos) === 0);
    if (openPos) {
      avgPos = openPos;
      break;
    }

    // Pick closest adjacent pos to our flag
    avgPos = myFlag.findClosestByRange(adjacentPositions) || avgPos;
  }

  swarmSquads = swarmSquads.sort((a, b) => a.getRangeTo(avgPos) - b.getRangeTo(avgPos));

  new Visual().rect({ x: avgPos.x - RANGE - 0.5, y: avgPos.y - RANGE - 0.5 }, RANGE * 2 + 1, RANGE * 2 + 1, {
    opacity: 0.25,
    fill: "green"
  });
  new Visual().text(iterations.toString(), avgPos, { font: 0.6, opacity: 0.5 });

  let ret = false;

  swarmSquads.forEach(squad => {
    if (
      squad.leader &&
      squad.getRangeTo(avgPos) > RANGE /* && squad.state !== "retreat" */ &&
      squad.state !== "regroup"
    ) {
      ret = true;
    }
  });

  const costMatrix = baseCm.clone();

  if (ret) {
    swarmSquads.forEach(squad => {
      if (squad.state === "regroup" || squad.state === "retreat") return;

      squad.leader && new Visual().line(squad.leader, avgPos, { color: "blue", opacity: 0.5 });

      squad.moveTo(
        avgPos,
        {
          range: Math.max(0, squad.getRangeTo(avgPos) > 4 ? 3 : squad.getRangeTo(avgPos) - 1),
          costMatrix
        },
        squad.getRangeTo(avgPos) <= 5 && findClosestByRange(avgPos, squad.getCreeps()).id === squad.other?.id
      );
    });
  }

  return ret;
}

function squadsAreSwarmed(): boolean {
  // const BUFFER = 2.2;

  // for (const s1 of squads) {
  //   if (s1.state === "pickup" || s1.state === "flag") continue;
  //   for (const s2 of squads) {
  //     if (s2.state === "pickup" || s2.state === "flag") continue;
  //     if (!s1.leader || !s2.leader || s1.leader.id === s2.leader.id) continue;
  //     if (s1.getRangeTo(s2.leader) > SWARM_RANGE * BUFFER) {
  //       new Visual().line(s1.leader, s2.leader, { color: "orange", opacity: 0.5 });
  //       return false;
  //     }
  //   }
  // }

  // return true;

  let numStrays = 0;

  const creeps = squads.flatMap(s => s.getCreeps());

  for (const c1 of creeps) {
    let numAdjacent = 0;
    let minRange = Infinity;
    const c1Squad = squads.find(s => s.leader?.id === c1.id || s.other?.id === c1.id);
    if (c1Squad?.state === "pickup" || c1Squad?.state === "flag") continue;

    for (const c2 of creeps) {
      if (c1.id === c2.id) continue;
      if ((c1Squad && c2.id === c1Squad.leader?.id) || c2.id === c1Squad?.other?.id) continue;

      const range = c1.getRangeTo(c2);

      minRange = Math.min(minRange, range);

      if (range === 1) {
        numAdjacent++;
        if (numAdjacent >= 3) break;
      }
    }

    if (minRange > 1) {
      console.log(c1.id, "too far from friendlies");
      return false;
    }

    if (numAdjacent <= 1) {
      numStrays++;
    }

    if (numStrays >= 2) {
      console.log("Squads too far apart!");
      return false;
    }
  }

  return true;
}
