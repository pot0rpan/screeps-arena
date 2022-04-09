import {
  ATTACK,
  ATTACK_POWER,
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
import { Creep, RoomPosition, StructureTower } from "game/prototypes";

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
