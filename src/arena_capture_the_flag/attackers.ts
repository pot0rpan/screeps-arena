import { ATTACK, HEAL, MOVE, RANGED_ATTACK, TERRAIN_SWAMP, TERRAIN_WALL } from "game/constants";
import { BodyPart, Flag } from "arena";
import { Creep, RoomPosition, StructureTower } from "game/prototypes";
import { getAdjacentPositions, getLinearRangeTo } from "shared/position";
import { getObjectsByPrototype, getTerrainAt, getTicks, visual } from "game";
import { Squad } from "./Squad";
import _ from "lodash";
import { hasPart } from "shared/creep";
import { CostMatrix } from "game/path-finder";

let squads: Squad[] = [];
let enemyStillAtStart = true;
let baseCm: CostMatrix = null!;

const PICKUP_RANGE = 6;

function initCm(): void {
  if (!baseCm) {
    baseCm = new CostMatrix();

    for (const t of getObjectsByPrototype(StructureTower)) {
      if (!t.my) baseCm.set(t.x, t.y, 0x255);
    }

    for (let x = 0; x < 100; x++) {
      for (let y = 0; y < 100; y++) {
        const terr = getTerrainAt({ x, y });
        if (terr === TERRAIN_WALL) {
          baseCm.set(x, y, 0x255);
        } else if (terr === TERRAIN_SWAMP) {
          baseCm.set(x, y, 50);
        }
      }
    }
  }
}

/** Create initial squads, to be called at start of game */
export function initAttackSquads(attackers: Creep[]): void {
  const rangers: Creep[] = [];
  const healers: Creep[] = [];

  for (const creep of attackers) {
    if (hasPart(creep, RANGED_ATTACK)) {
      rangers.push(creep);
    } else {
      healers.push(creep);
    }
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

function assignPartPickups(enemies: Creep[]): void {
  // Don't assign too many pickup squads
  if (squads.filter(s => s.state === "pickup").length >= Math.floor(squads.length / 2)) {
    return;
  }

  const parts = getObjectsByPrototype(BodyPart).filter(part => part.type !== ATTACK);

  for (const part of parts) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    if (assignedParts[part.id]) continue;

    let closestSquadLeader: Creep | null = null;
    const leaders = squads
      .filter(s => s.state !== "pickup" && !s.findInRange(enemies, 5).length)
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
let lastFlagAttempt = -550;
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

// function assignFlagRunners(enemyFlag: Flag): void {
//   if (squads.some(s => s.state === "flag")) return;

//   const flagSquad = squads.filter(
//     s => s.leader && s.leader.hits === s.leader.hitsMax && s.other && s.other.hits === s.other.hitsMax
//   );
// }

let reswarmCount = 0;

export function runAttackSquads(friendlies: Creep[], enemies: Creep[], myFlag: Flag, enemyFlag: Flag): void {
  if (!myFlag || !enemyFlag) return;

  initCm();

  // Squad ID visual
  squads.forEach(
    s =>
      s.leader?.x &&
      s.leader.y &&
      visual.text(s.id.toString(), s.leader, { font: 0.5, color: s.state === "retreat" ? "orange" : undefined })
  );

  cleanSquads();
  if (getTicks() < 1500) {
    assignPartPickups(enemies);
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
    squads.forEach(squad => squad.moveTo(enemyFlag));
    return;
  }

  let targetCreep = myFlag.findClosestByRange(enemies);

  let reswarming = false;
  const closestFriendlyToFlag = _.minBy(
    friendlies.filter(f => hasPart(f, RANGED_ATTACK) || hasPart(f, HEAL)),
    f => f.getRangeTo(myFlag)
  )?.getRangeTo(myFlag);
  const closestEnemyToFlag = _.minBy(enemies, e => e.getRangeTo(myFlag))?.getRangeTo(myFlag);
  const minDistance = friendlies.reduce(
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
    (minDistance > 5 || closestEnemyToFlag < closestFriendlyToFlag + 5)
  ) {
    console.log("RETREAT!!!");
    reswarmCount = 0;
  } else if (squadsAreSwarmed()) {
    reswarmCount = 0;
  } else if (minDistance > 15) {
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

  for (const squad of squads) {
    console.log("squad", squad.id, squad.state);

    const inRangeEnemies = enemies.filter(c => c.getRangeTo(squad.leader as Creep) <= 3);

    // Always range attack nearby hostiles
    squad.rangedAttack(inRangeEnemies);

    // Always heal
    squad.heal(friendlies);

    // Already moving if regrouping and attacking, otherwise let state-specific moves happen
    if (reswarming && squad.state === "attack") {
      continue;
    }

    if (squad.state === "flag") {
      if (squad.leader) visual.line(squad.leader, enemyFlag, { color: "purple", opacity: 0.5 });

      if (enemyFlag.findInRange(enemies, 20).length > 2 && squad.getRangeTo(enemyFlag) > 5) {
        squad.state = "attack";
      }

      const cm = baseCm.clone();

      // Avoid hostiles
      enemies.forEach(e => getAdjacentPositions(e, 5).forEach(pos => cm.set(pos.x, pos.y, 0x200)));

      if (squad.isGrouped()) {
        squad.moveTo(enemyFlag, { costMatrix: baseCm });
      } else {
        squad.regroup();
      }
      continue;
    }

    // Switch state
    if (squad.state === "regroup" && squad.isFullSquad() && squad.leader.getRangeTo(squad.other) === 1) {
      squad.state = "attack";
    } else if (squad.state !== "regroup" && squad.isFullSquad() && squad.leader.getRangeTo(squad.other) > 1) {
      squad.state = "regroup";
    } else if (squad.state !== "retreat" && [squad.leader, squad.other].some(c => c && c.hits < c.hitsMax * 0.8)) {
      squad.state = "retreat";
    } else if (
      squad.state === "pickup" &&
      (!squad.target?.exists || (!enemyStillAtStart && squad.getRangeTo(squad.target) > PICKUP_RANGE))
    ) {
      squad.state = "attack";
    } else if (squad.state === "retreat" && [squad.leader, squad.other].every(c => !c || c.hits === c.hitsMax)) {
      squad.state = "attack";
    }

    if (squad.state === "regroup") {
      squad.regroup();
      continue;
    }

    if (squad.state === "retreat") {
      // If friendlies have HEAL parts, stay near them, otherwise retreat for flag for tower healing
      // if (squads.some(s => (s.leader && hasPart(s.leader, HEAL)) || (s.other && hasPart(s.other, HEAL)))) {
      //   if (squad.findInRange(enemies, 3).length) {
      //     squad.flee(enemies, 4);
      //   } else if (targetCreep) {
      //     squad.moveTo(targetCreep);
      //   }
      // } else {
      //   squad.moveTo(myFlag, { range: 6 });
      // }

      if (
        squad.findInRange(enemies, 3).length ||
        !squads.some(s => (s.leader && hasPart(s.leader, HEAL)) || (s.other && hasPart(s.other, HEAL)))
      ) {
        squad.moveTo(myFlag, { range: 5 }, true);
      } else if (targetCreep) {
        squad.moveTo(targetCreep, undefined, true);
      }
      continue;
    }

    if (squad.state === "pickup" && squad.target) {
      if (squad.leader) visual.line(squad.leader, squad.target, { color: "white", opacity: 0.5 });
      squad.moveTo(squad.target);
      continue;
    }

    if (squad.state === "attack") {
      if (!squad.hasLeader()) {
        continue;
      }

      if (enemyStillAtStart) {
        squad.flee(enemies, 12);
        continue;
      }

      // If we may beat them to their flag, rush it
      if (squad.getRangeTo(enemyFlag) <= 20 && !enemies.some(e => e.getRangeTo(enemyFlag) <= 30)) {
        squad.moveTo(enemyFlag);
        visual.line(squad.leader, enemyFlag, { color: "red", opacity: 0.5 });
      }

      // Wait a bit to defend against rushes
      if (
        getTicks() < 60 &&
        ((targetCreep && targetCreep.getRangeTo(myFlag) > 20) ||
          (enemies.length && (squad.leader.findClosestByRange(enemies) as Creep).getRangeTo(myFlag) > 20))
      ) {
        continue;
      }

      if (targetCreep) {
        // Pursue closest hostile to our flag, we already attack nearby hostiles no matter what above
        squad.moveTo(targetCreep, { swampCost: 0xff });
        visual.line(squad.leader, targetCreep, { color: "red", opacity: 0.5 });
      } else if (enemies.length) {
        const closeTarget = squad.leader.findClosestByRange(enemies) as Creep;
        squad.moveTo(closeTarget, { swampCost: 0xff });
        visual.line(squad.leader, closeTarget, { color: "red", opacity: 0.5 });
      }
    }
  }
}

const SWARM_RANGE = 2;

/** Returns true if we still aren't in position yet */
function reswarmSquads(separatedCount: number, myFlag: Flag, targetPos?: RoomPosition | null): boolean {
  const TARGET_WEIGHT = 1;
  const RANGE = SWARM_RANGE + Math.floor(separatedCount >> 3);
  let sumX = 0;
  let sumY = 0;

  const swarmSquads = squads.filter(s => s.state !== "pickup" && s.state !== "flag");
  if (!swarmSquads.length) return false;

  for (const squad of swarmSquads) {
    sumX += squad.leader?.x || 0;
    sumY += squad.leader?.y || 0;
  }

  let denominator = swarmSquads.length;

  if (targetPos) {
    for (let i = 0; i < TARGET_WEIGHT; i++) {
      sumX += targetPos.x;
      sumY += targetPos.y;
      denominator++;
    }
  }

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

  visual.rect({ x: avgPos.x - RANGE - 0.5, y: avgPos.y - RANGE - 0.5 }, RANGE * 2 + 1, RANGE * 2 + 1, {
    opacity: 0.25,
    fill: "green"
  });
  visual.text(iterations.toString(), avgPos, { font: 0.6, opacity: 0.5 });

  let ret = false;

  swarmSquads.forEach(squad => {
    if (
      squad.leader &&
      squad.getRangeTo(avgPos) > RANGE &&
      // squad.state !== "retreat" &&
      squad.state !== "regroup"
    ) {
      ret = true;
    }
  });

  if (ret) {
    swarmSquads.forEach(
      squad => squad.state !== "regroup" && squad.moveTo(avgPos, { range: squad.getRangeTo(avgPos) > 4 ? 3 : 1 })
    );
  }

  return ret;
}

function squadsAreSwarmed(): boolean {
  const BUFFER = 2.2;

  for (const s1 of squads) {
    if (s1.state === "pickup" || s1.state === "flag") continue;
    for (const s2 of squads) {
      if (s2.state === "pickup" || s2.state === "flag") continue;
      if (!s1.leader || !s2.leader || s1.leader.id === s2.leader.id) continue;
      if (s1.getRangeTo(s2.leader) > SWARM_RANGE * BUFFER) {
        visual.line(s1.leader, s2.leader, { color: "orange", opacity: 0.5 });
        return false;
      }
    }
  }

  return true;
}
