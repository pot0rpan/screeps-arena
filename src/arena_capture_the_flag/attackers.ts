/* eslint-disable no-bitwise */
import { BodyPart, Flag } from "arena";
import { getObjectsByPrototype, getTicks, visual } from "game";
import { ATTACK, HEAL, MOVE, RANGED_ATTACK } from "game/constants";
import { Creep } from "game/prototypes";
import { hasPart } from "shared/creep";
import { getLinearRangeTo } from "shared/position";
import { Squad } from "./Squad";

let squads: Squad[] = [];
let enemyStillAtStart = true;
const reswarm = 0;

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

function assignPartPickups(): void {
  if (squads.filter(s => s.state === "pickup").length >= Math.floor(squads.length / 2)) {
    return;
  }

  const parts = getObjectsByPrototype(BodyPart).filter(part => part.type !== ATTACK);

  for (const part of parts) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    if (assignedParts[part.id]) continue;

    let closestSquadLeader: Creep | null = null;
    const leaders = squads.filter(s => s.state !== "pickup").map(s => s.leader as Creep);

    if (part.type === MOVE) {
      if (enemyStillAtStart) {
        closestSquadLeader = part.findClosestByRange(leaders);
      } else {
        closestSquadLeader = part.findClosestByRange(leaders.filter(l => l.fatigue && l.getRangeTo(part) < 8));
      }
    } else {
      if (enemyStillAtStart) {
        closestSquadLeader = part.findClosestByRange(leaders);
      } else {
        closestSquadLeader = part.findClosestByRange(leaders.filter(l => l.getRangeTo(part) < 6));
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

// function assignFlagRunners(enemyFlag: Flag): void {
//   if (squads.some(s => s.state === "flag")) return;

//   const flagSquad = squads.filter(
//     s => s.leader && s.leader.hits === s.leader.hitsMax && s.other && s.other.hits === s.other.hitsMax
//   );
// }

let reswarmCount = 0;

export function runAttackSquads(friendlies: Creep[], enemies: Creep[], myFlag: Flag, enemyFlag: Flag): void {
  if (!myFlag || !enemyFlag) return;

  cleanSquads();

  assignPartPickups();

  // Start by only picking up, until enemy actually leaves start
  if (getTicks() > 1500) {
    if (enemyStillAtStart) {
      enemyStillAtStart = false;
    }
  } else {
    enemyStillAtStart = enemies.every(c => c.getRangeTo(enemyFlag) <= 12);
  }

  if (!enemies.length) {
    console.log("No enemies left, capturing flag");
    squads.forEach(squad => squad.moveTo(enemyFlag));
    return;
  }

  let reswarming = false;
  if (enemies.find(c => c.getRangeTo(myFlag) <= 15)) {
    reswarmCount = 0;
  } else {
    reswarming = reswarmSquads(reswarmCount);
    if (reswarming) {
      reswarmCount++;
    } else {
      reswarmCount = Math.max(0, reswarmCount >> 1);
    }
  }

  console.log({ reswarm: reswarmCount });

  let targetCreep = myFlag.findClosestByRange(enemies);
  if (targetCreep && getLinearRangeTo(targetCreep, myFlag) > 60) targetCreep = null;

  for (const squad of squads) {
    console.log("squad", squad.id, squad.state);

    const inRangeEnemies = enemies.filter(c => c.getRangeTo(squad.leader as Creep) <= 3);

    // Always range attack nearby hostiles
    squad.rangedAttack(inRangeEnemies);

    // Always heal
    squad.heal(friendlies);

    // Already moving if regrouping, some squads get skipped
    if (reswarming && squad.state !== "pickup" && squad.state !== "retreat") {
      continue;
    }

    if (squad.state === "flag") {
      if (squad.isGrouped()) {
        squad.moveTo(enemyFlag);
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
    } else if (squad.state !== "retreat" && [squad.leader, squad.other].some(c => c && c.hits < c.hitsMax * 0.9)) {
      squad.state = "retreat";
    } else if (squad.state === "pickup" && !squad.target?.exists) {
      squad.state = "attack";
    } else if (squad.state === "retreat" && [squad.leader, squad.other].every(c => !c || c.hits === c.hitsMax)) {
      squad.state = "attack";
    }

    if (squad.state === "regroup") {
      squad.regroup();
      continue;
    }

    if (squad.state === "retreat") {
      if ([squad.leader, squad.other].some(c => c && hasPart(c, HEAL))) {
        squad.flee(enemies);
      } else {
        squad.moveTo(myFlag, { range: 6 });
      }
      continue;
    }

    if (squad.state === "pickup" && squad.target) {
      squad.moveTo(squad.target);
      continue;
    }

    if (squad.state === "attack") {
      if (!squad.hasLeader()) {
        continue;
      }

      if (enemyStillAtStart) {
        squad.flee(enemies, 8);
        continue;
      }

      // If we may beat them to their flag, rush it
      if (squad.leader.getRangeTo(enemyFlag) <= 20 && !enemies.some(e => e.getRangeTo(enemyFlag) <= 20)) {
        squad.moveTo(enemyFlag);
      }

      if (targetCreep) {
        // Pursue closest hostile to our flag, we already attack nearby hostiles no matter what above
        squad.moveTo(targetCreep);
      } else if (enemies.length) {
        squad.moveTo(squad.leader.findClosestByRange(enemies) as Creep);
      }
    }
  }
}

/** Returns true if we still aren't in position yet */
function reswarmSquads(separatedCount: number): boolean {
  const RANGE = 4 + Math.floor(separatedCount >> 2);
  let sumX = 0;
  let sumY = 0;

  const swarmSquads = squads.filter(s => s.state !== "pickup" && s.state !== "retreat");
  if (!swarmSquads.length) return false;

  for (const squad of swarmSquads) {
    sumX += squad.leader?.x || 0;
    sumY += squad.leader?.y || 0;
  }

  const avgPos = { x: Math.round(sumX / swarmSquads.length), y: Math.round(sumY / swarmSquads.length) };
  visual.rect({ x: avgPos.x - RANGE - 0.5, y: avgPos.y - RANGE - 0.5 }, RANGE * 2 - 1, RANGE * 2 - 1, {
    opacity: 0.2,
    fill: "blue"
  });

  let ret = false;

  swarmSquads.forEach(squad => {
    if (squad.leader && squad.leader.getRangeTo(avgPos) > RANGE) {
      squad.moveTo(avgPos, { range: RANGE });
      ret = true;
    }
  });

  return ret;
}
