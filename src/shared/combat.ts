import {
  ATTACK,
  ATTACK_POWER,
  CreepMoveReturnCode,
  DISMANTLE_POWER,
  HEAL,
  HEAL_POWER,
  RANGED_ATTACK,
  RANGED_ATTACK_POWER,
  RANGED_HEAL_POWER,
  TOWER_FALLOFF,
  TOWER_FALLOFF_RANGE,
  TOWER_OPTIMAL_RANGE,
  TOWER_POWER_ATTACK
} from "game/constants";
import { Creep, GameObject, RoomPosition, StructureTower } from "game/prototypes";
import { getDirection } from "game";
import { hasPart } from "./creep";
import { searchPath } from "game/path-finder";
import _ from "lodash";

export function getMaxHeal(healers: Creep[], creep?: Creep): number {
  let totalHeal = 0;

  for (const healer of healers) {
    const range = creep ? creep.getRangeTo(healer) : 1;
    if (range > 3) continue;

    const healParts = healer.body.filter(part => part.type === HEAL && part.hits).length;

    if (range <= 1) {
      totalHeal += HEAL_POWER * healParts;
    } else {
      totalHeal += RANGED_HEAL_POWER * healParts;
    }
  }

  return totalHeal;
}

const RANGED_MASS_ATTACK_POWER = { 1: 10, 2: 4, 3: 1 };

export function getMaxDamage(creeps: Creep[], target?: RoomPosition, rma = false): number {
  let totalDamage = 0;

  for (const creep of creeps) {
    const range = target ? creep.getRangeTo(target) : 1;
    if (range < 1 || range > 3) continue;

    const attackParts = creep.body.reduce((sum, part) => sum + (part.type === ATTACK && part.hits ? 1 : 0), 0);
    const rangedParts = creep.body.reduce((sum, part) => sum + (part.type === RANGED_ATTACK && part.hits ? 1 : 0), 0);
    const dismantleParts = creep.body.reduce((sum, part) => sum + (part.type === ATTACK && part.hits ? 1 : 0), 0);

    const rangedPower = rma ? RANGED_MASS_ATTACK_POWER[range as 1 | 2 | 3] : RANGED_ATTACK_POWER;

    if (range <= 1) {
      totalDamage += Math.max(ATTACK_POWER * attackParts, rangedPower * rangedParts, DISMANTLE_POWER * dismantleParts);
    } else if (range <= 3) {
      if (rangedParts) {
        totalDamage += rangedPower * rangedParts;
      }
    }
  }

  return totalDamage;
}

function towerEffectivenessAtRange(range: number, max: number): number {
  if (range <= TOWER_OPTIMAL_RANGE) {
    return max;
  }
  if (range >= TOWER_FALLOFF_RANGE) {
    return max * (1 - TOWER_FALLOFF);
  }

  const towerFalloffPerTile = TOWER_FALLOFF / (TOWER_FALLOFF_RANGE - TOWER_OPTIMAL_RANGE);

  return max * (1 - (range - TOWER_OPTIMAL_RANGE) * towerFalloffPerTile);
}

export function getMaxTowerDamage(towers: StructureTower[], pos: RoomPosition): number {
  return towers.reduce((sum, tower) => sum + towerEffectivenessAtRange(tower.getRangeTo(pos), TOWER_POWER_ATTACK), 0);
}

export function rangedAttackHostiles(creep: Creep, hostiles: Creep[]): void {
  const inRange = creep.findInRange(hostiles, 3);

  if (inRange.length === 0 || inRange.find(c => c.getRangeTo(creep) <= 1)) {
    creep.rangedMassAttack();
  } else {
    // Target most damaged instead of closest, or closest if all are roughly same hits
    const byDamage = inRange.sort((a, b) => a.hits - b.hits);
    const closest =
      inRange[inRange.length - 1].hits - inRange[0].hits > 100
        ? byDamage[0]
        : _.minBy(inRange, a => a.getRangeTo(creep) /* - (hasPart(a, HEAL) ? 5 : 0) */);
    // // Give slight boost to healers
    // const closest = inRange.sort(
    //   (a, b) => a.getRangeTo(creep) - (hasPart(a, HEAL) ? 5 : 0) - (b.getRangeTo(creep) - (hasPart(b, HEAL) ? 5 : 0))
    // )[0];
    // const closest = creep.findClosestByRange(inRange) as Creep;
    if (closest && creep.getRangeTo(closest) <= 3) {
      creep.rangedAttack(closest);
    }
  }
}

export function attackHostiles(creep: Creep, hostiles: Creep[]): void {
  if (!creep || !hostiles.length) return;

  const inRange = hostiles.filter(c => c.getRangeTo(creep) === 1);

  if (!inRange.length) return;

  const mostDamaged = inRange.sort((a, b) => a.hits - b.hits)[0];

  if (mostDamaged) {
    creep.attack(mostDamaged);
  }
}

export function flee(creep: Creep, targets: GameObject[], range: number): void {
  const result = searchPath(
    creep,
    targets.map(i => ({ pos: i, range })),
    { flee: true }
  );
  if (result.path.length > 0) {
    const direction = getDirection(result.path[0].x - creep.x, result.path[0].y - creep.y);
    creep.move(direction);
  }
}

export function pursueAttack(creep: Creep, enemies: Creep[]): void {
  const closest = creep.findClosestByRange(enemies);
  if (!closest) return;

  creep.moveTo(closest);

  const inRange = creep.findInRange(enemies, 3);

  if (inRange.length >= 2) {
    creep.rangedMassAttack();
  } else {
    creep.rangedAttack(closest);
  }
}

export function moveToCreep(c1: Creep, c2: Creep): CreepMoveReturnCode {
  return c1.move(getDirection(c2.x - c1.x, c2.y - c1.y));
}

export function healCreeps(creep: Creep, creeps: Creep[]): void {
  const HEAL_BUFF = 300;
  if (!creep) return;

  const inRangeCreeps = creeps.filter(c => c.getRangeTo(creep) <= 3);

  if (!inRangeCreeps.length) {
    creep.heal(creep);
    return;
  }

  const damagedInRangeCreeps = inRangeCreeps.filter(c => c.hits < c.hitsMax);

  if (!damagedInRangeCreeps.length) {
    creep.heal(creep);
    return;
  }

  const mostDamaged = _.minBy(damagedInRangeCreeps, a => a.hits - (hasPart(a, HEAL, true) ? HEAL_BUFF : 0)) as Creep;

  if (creep.getRangeTo(mostDamaged) <= 1) {
    creep.heal(mostDamaged);
  } else {
    creep.rangedHeal(mostDamaged);
  }
}
