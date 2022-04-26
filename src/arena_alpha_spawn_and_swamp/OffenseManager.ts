import {
  ATTACK,
  ATTACK_POWER,
  HEAL,
  HEAL_POWER,
  MOVE,
  RANGED_ATTACK,
  RANGED_ATTACK_POWER,
  RANGED_HEAL_POWER
} from "game/constants";
import { findInRange, getObjectById, getObjectsByPrototype } from "game";
import { CostMatrix, searchPath } from "game/path-finder";
import { Creep, OwnedStructure, RoomPosition, Structure, StructureSpawn } from "game/prototypes";
import { findClosestByRange, getTicks } from "game/utils";
import { Visual } from "game/visual";
import _ from "lodash";

import { RANGED_MASS_ATTACK_POWER } from "shared/combat";
import { getEnemyCostMatrix } from "shared/costMatrix";
import { getAdjacentPositions } from "shared/position";
import { Swarm } from "../shared/Swarm";

declare module "game/prototypes" {
  interface Creep {
    target?: GameObject;
  }
}

export type InRangeRange = 1 | 2 | 3;

export interface SwarmCreepStats {
  creep: Creep;
  friendliesInRange: Record<InRangeRange, Creep[]>;
  enemiesInRange: Record<InRangeRange, Creep[]>;
  potentialDamageTaken: number;
  //   maxHealsInRange: number;
  canHeal: boolean;
  canRangedAttack: boolean;
  canAttack: boolean;
}

export class OffenseManager {
  public swarm: Swarm;
  private startingSpawnPos: RoomPosition;

  constructor(swarm: Swarm, startingSpawnPos: RoomPosition) {
    this.swarm = swarm;
    this.startingSpawnPos = startingSpawnPos;
  }

  private findTarget(enemies: Creep[]): Creep | null {
    const closestEnemyToSpawn = findClosestByRange(this.startingSpawnPos, enemies);

    // No enemies left
    if (!closestEnemyToSpawn) {
      return null;
    }

    return closestEnemyToSpawn;
  }

  private damageCm: CostMatrix = new CostMatrix();
  private creepStats: { [id: string]: SwarmCreepStats } = {};
  /** To be called at the beginning of each tick */
  private initStats(friendlies: Creep[], enemies: Creep[]): void {
    this.damageCm = new CostMatrix();
    this.creepStats = {};

    // Populate damageCm
    for (const e of enemies) {
      this.damageCm.set(e.x, e.y, 255);

      if (e.hasPart(ATTACK)) {
        const cost = ATTACK_POWER * e.getActiveBodyparts(ATTACK);
        getAdjacentPositions(e).forEach(p => this.damageCm.inc(p.x, p.y, cost));
      }

      if (e.hasPart(RANGED_ATTACK)) {
        const cost = RANGED_ATTACK_POWER * e.getActiveBodyparts(RANGED_ATTACK);
        getAdjacentPositions(e, 3).forEach(p => this.damageCm.inc(p.x, p.y, cost));
      }
    }

    for (const c1 of friendlies) {
      if (!c1.exists) {
        continue;
      }

      const creepStats: SwarmCreepStats = (this.creepStats[c1.id] = {
        creep: c1,
        enemiesInRange: { 1: [], 2: [], 3: [] },
        friendliesInRange: { 1: [], 2: [], 3: [] },
        potentialDamageTaken: this.damageCm.get(c1.x, c1.y),
        canHeal: c1.getActiveBodyparts(HEAL) > 0,
        canAttack: c1.getActiveBodyparts(ATTACK) > 0,
        canRangedAttack: c1.getActiveBodyparts(RANGED_ATTACK) > 0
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
    }
  }

  private healCreeps(): void {
    const needHeals = Object.values(this.creepStats).filter(
      ({ creep, potentialDamageTaken }) => creep.hits - potentialDamageTaken < creep.hitsMax
    );
    const byDamage = _.sortBy(needHeals, ({ creep, potentialDamageTaken }) => creep.hits - potentialDamageTaken);

    const canHeal = new Set(
      Object.values(this.creepStats)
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
          if (range > 1 && this.creepStats[healer.id].canRangedAttack) continue; // If will only deal 4 heals at range and can attack, attack instead

          if (range <= 1) {
            healer.heal(needsHeals.creep);
            hitsRemaining -= HEAL_POWER;
          } else {
            healer.rangedHeal(needsHeals.creep);
            hitsRemaining -= RANGED_HEAL_POWER;
            this.creepStats[healer.id].canRangedAttack = false;
          }

          canHeal.delete(healer.id);
          this.creepStats[healer.id].canAttack = false;
        }
      }
    }

    if (canHeal.size) {
      for (const id of [...canHeal]) {
        const healer = getObjectById(id);
        healer?.heal(healer);
      }
    }
  }

  private attackHostiles(enemies: Creep[]): void {
    const canRangedAttack = Object.values(this.creepStats).filter(c => c.canRangedAttack);
    const canAttack = Object.values(this.creepStats).filter(c => c.canAttack);

    const byHits = enemies.sort((a, b) => a.hits - b.hits);

    nextCreep: for (const { creep, enemiesInRange } of canRangedAttack) {
      const rmaDamage = _.sumBy(enemiesInRange[3], e => RANGED_MASS_ATTACK_POWER[e.getRangeTo(creep) as InRangeRange]);

      if (rmaDamage > RANGED_ATTACK_POWER) {
        creep.rangedMassAttack();
        continue nextCreep;
      }

      const inRangeIds = new Set(enemiesInRange[3].map(e => e.id));
      let attacked = false;

      for (const enemy of byHits) {
        if (inRangeIds.has(enemy.id)) {
          creep.rangedAttack(enemy);
          attacked = true;
          continue nextCreep;
        }
      }

      if (!attacked) {
        creep.rangedMassAttack();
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

  public run(): void {
    if (!this.swarm.creeps.length) return;

    const friendlies = getObjectsByPrototype(Creep).filter(c => c.my && c.hits);
    const enemies = getObjectsByPrototype(Creep).filter(c => !c.my && c.hits);

    let closestEnemyToSpawn: Creep | undefined;

    const closestEnemyPathRet = searchPath(
      this.startingSpawnPos,
      enemies.map(e => ({ pos: e, range: 1 })),
      { swampCost: 1, plainCost: 1 }
    );

    if (!closestEnemyPathRet.incomplete && closestEnemyPathRet.path.length) {
      const lastPos = closestEnemyPathRet.path.pop();

      if (lastPos) {
        new Visual().circle(lastPos, { fill: "blue", radius: 0.7 });
        closestEnemyToSpawn = findClosestByRange(lastPos, enemies);
      }
    }

    if (!closestEnemyToSpawn) {
      closestEnemyToSpawn = findClosestByRange(this.startingSpawnPos, enemies);
    }

    const enemyRangeToSpawn = closestEnemyToSpawn?.getRangeTo(this.startingSpawnPos) || Infinity;
    const friendlyRangeToSpawn =
      _.minBy(this.swarm.creeps, c => c.getRangeTo(this.startingSpawnPos))?.getRangeTo(this.startingSpawnPos) ||
      -Infinity;

    this.swarm.creeps = this.swarm.creeps.filter(c => c.exists);

    console.log("Swarm size:", this.swarm.creeps.length);
    if (!this.swarm.creeps.length) return;

    this.initStats(friendlies, enemies);

    this.healCreeps();
    this.attackHostiles(enemies);

    let target: RoomPosition | undefined = closestEnemyToSpawn;

    if (this.swarm.creeps.length < 3) {
      target = this.startingSpawnPos;
    }

    // If no dangerous enemies, target spawn instead of their workers
    if (!enemies.some(e => e.maxDamage() > 0)) {
      console.log("No dangerous enemies left, swarm targeting enemy spawn");
      target = getObjectsByPrototype(StructureSpawn).find(s => !s.my);
    }

    if (target) new Visual().circle(target, { fill: "red", opacity: 0.4, radius: 0.6 });

    // If we're far away from target, path to intercept, not directly at it
    if (target instanceof Creep) {
      const closestFriendlyToEnemy = target.findClosestByRange(this.swarm.creeps) as Creep;

      if (enemyRangeToSpawn < 4 && friendlyRangeToSpawn > 10) {
        console.log("Emergency!!! Targeting own home");
        this.swarm.move2(this.startingSpawnPos, 1);
        return;
      }

      if (
        enemyRangeToSpawn > 10 &&
        (this.swarm.creeps.find(c => c.hits < c.hitsMax * 0.6) ||
          this.swarm.creeps.filter(c => c.hits < c.hitsMax * 0.7).length >= 2 ||
          this.swarm.creeps.filter(c => c.hits < c.hitsMax * 0.8).length >= 3)
      ) {
        this.swarm.move2(this.startingSpawnPos, 4);
        console.log("Retreating!!!");
        return;
      }

      if (
        getTicks() < 1800 &&
        target.hasPart(MOVE) &&
        (target.hasPart(ATTACK) || target.hasPart(RANGED_ATTACK)) &&
        enemies.length > 1 &&
        (this.swarm.creeps.length < 2 ||
          (this.swarm.creeps.length < target.findInRange(enemies, 3).length &&
            closestFriendlyToEnemy.getRangeTo(target) > 5) ||
          enemyRangeToSpawn < friendlyRangeToSpawn)
      ) {
        const enemyPath = target.findPathTo(this.startingSpawnPos, { range: 1, ignore: friendlies });
        target = enemyPath[Math.floor(enemyPath.length * 0.4)];
        console.log("Moving to intercept target creep");
        new Visual().poly(enemyPath, { fill: "transparent", stroke: "red", opacity: 0.4 });
      }
    }

    if (!target) {
      // Find safest position (defensively) to idle at
      if (closestEnemyToSpawn) {
        const enemyPath = closestEnemyToSpawn.findPathTo(this.startingSpawnPos, {
          range: 1,
          ignore: friendlies.concat(enemies)
        });
        target = enemyPath[Math.floor(enemyPath.length * 0.3)];
        console.log("Moving to best defensive position");
        new Visual().poly(enemyPath, { fill: "transparent", stroke: "red", opacity: 0.4 });
      }
    }

    // Finally, target their spawn
    if (!target) {
      target = getObjectsByPrototype(StructureSpawn).find(s => !s.my);
    }

    if (!target) {
      target = this.startingSpawnPos;
      console.log("No target, moving to home");
    }

    new Visual().rect({ x: target.x - 0.5, y: target.y - 0.5 }, 1, 1, { fill: "red", opacity: 0.8 });

    this.swarm.move2(target, 2);
  }
}
