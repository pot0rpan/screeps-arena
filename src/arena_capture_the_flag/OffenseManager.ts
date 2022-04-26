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
import { BodyPart, Flag } from "arena";
import { getObjectById, getObjectsByPrototype } from "game";
import { CostMatrix } from "game/path-finder";
import { Creep, Id, RoomPosition } from "game/prototypes";
import { getTicks } from "game/utils";
import { Visual } from "game/visual";
import _ from "lodash";

import { RANGED_MASS_ATTACK_POWER } from "shared/combat";
import { getEnemyCostMatrix } from "shared/costMatrix";
import { moveRatio, hasPart } from "shared/creep";
import { getAdjacentPositions } from "shared/position";
import { Swarm } from "../shared/Swarm";
import { Squad } from "./Squad";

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
  private myFlag: Flag;
  private enemyFlag: Flag;
  private flagSquads: Squad[] = [];
  private pickupCreeps: Creep[] = [];
  private swarm: Swarm;

  constructor(myFlag: Flag, enemyFlag: Flag, attackers: Creep[], enemies: Creep[]) {
    this.myFlag = myFlag;
    this.enemyFlag = enemyFlag;

    this.swarm = new Swarm(attackers);
  }

  private cleanSquads(): void {
    // let numFlagSquads = this.flagSquads.length;
    this.flagSquads = this.flagSquads.filter(s => s.leader?.exists || s.other?.exists);
    // this.numFailedFlagRuns += numFlagSquads - this.flagSquads.length;

    this.pickupCreeps = this.pickupCreeps.filter(c => c.exists);
  }

  private findTarget(enemies: Creep[]): Creep | null {
    const closestEnemyToFlag = this.myFlag.findClosestByRange(enemies);

    // No enemies left
    if (!closestEnemyToFlag) {
      return null;
    }

    // Enemies not on our side
    if (
      getTicks() < 1750 &&
      closestEnemyToFlag.getRangeTo(this.myFlag) > closestEnemyToFlag.getRangeTo(this.enemyFlag)
    ) {
      return null;
    }

    return closestEnemyToFlag;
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

  private assignedParts: Record<string, Id<Creep>> = {};
  private assignPickupCreeps(enemies: Creep[]): void {
    if (this.pickupCreeps.length > 0 || getTicks() > 1700) return;

    const parts = getObjectsByPrototype(BodyPart);
    let availableCreeps = this.swarm.creeps.filter(c => c.hits === c.hitsMax && !c.findInRange(enemies, 8).length);

    for (const part of parts) {
      if (this.assignedParts[part.id]) continue;

      let validCreeps = availableCreeps;
      let closestCreep: Creep | null = null;

      // Assign MOVE to balanced creeps, non-MOVE to creeps already with extra MOVE
      if (part.type === MOVE) {
        validCreeps = availableCreeps.filter(c => moveRatio(c) <= 1);
      } else {
        validCreeps = availableCreeps.filter(c => moveRatio(c) > 1);
      }

      switch (part.type) {
        case ATTACK:
          validCreeps = validCreeps.filter(l => hasPart(l, ATTACK));
          break;
        case RANGED_ATTACK:
        case HEAL:
          validCreeps = validCreeps.filter(l => !hasPart(l, ATTACK));
          break;
      }

      closestCreep = part.findClosestByRange(validCreeps);

      if (closestCreep && closestCreep.findPathTo(part).length < part.ticksToDecay * 0.8) {
        this.swarm.removeCreep(closestCreep);
        closestCreep.target = part;
        this.assignedParts[part.id] = closestCreep.id;
        this.pickupCreeps.push(closestCreep);
      }
    }
  }

  private runPickupCreeps(enemies: Creep[]): void {
    this.pickupCreeps.forEach(c => {
      if (
        !c.target?.exists ||
        (c.getRangeTo(c.target) > 1 &&
          (c.findInRange(enemies, 5).filter(e => e.hasPart(ATTACK) || e.hasPart(RANGED_ATTACK)).length ||
            c.target.findInRange(enemies, 4).filter(e => e.hasPart(ATTACK) || e.hasPart(RANGED_ATTACK)).length))
      ) {
        this.swarm.addCreep(c);
        this.pickupCreeps = this.pickupCreeps.filter(pc => pc.id !== c.id);
        return;
      }

      c.moveTo(c.target, {
        costMatrix: getEnemyCostMatrix(enemies, 6)
      });
      new Visual().line(c, c.target, { color: "white", opacity: 0.4 });
    });
  }

  private lastFlagRun = -200;
  private MAX_FLAG_RUNS = 2;
  private FLAG_RUN_DELAY = 600;
  private numFlagRuns = 0;
  // private numFailedFlagRuns = 0;
  private assignFlagSquads(enemies: Creep[]): void {
    if (
      this.numFlagRuns >= this.MAX_FLAG_RUNS ||
      getTicks() - this.lastFlagRun < this.FLAG_RUN_DELAY ||
      this.flagSquads.length
    ) {
      return;
    }

    const candidateCreeps = this.swarm.creeps.filter(c => c.hits === c.hitsMax && !c.fatigue && moveRatio(c) >= 1);

    if (enemies.every(e => e.getRangeTo(this.enemyFlag) > 30)) {
      // No enemies in range, send a healer
      const healer = _.maxBy(candidateCreeps, c => c.getActiveBodyparts(HEAL));

      if (healer) {
        const newSquad = new Squad(healer);

        newSquad.state = "flag";
        this.lastFlagRun = getTicks();
        this.flagSquads.push(newSquad);
        this.numFlagRuns++;

        this.swarm.removeCreep(healer);
      }
    }
  }

  private runFlagSquads(enemies: Creep[]): void {
    for (const squad of this.flagSquads) {
      if (squad.leader) new Visual().line(squad.leader, this.enemyFlag, { color: "purple", opacity: 0.5 });

      // Abort if too dangerous
      const enemiesInRange = squad.leader?.findInRange(enemies, 15).length || 0;
      const rangeToFlag = squad.getRangeTo(this.enemyFlag);

      if (enemiesInRange >= 2 && rangeToFlag > 5) {
        for (const c of squad.getCreeps()) {
          this.swarm.addCreep(c);
        }
        this.flagSquads = this.flagSquads.filter(s => s.id !== squad.id);
      } else {
        if (squad.isGrouped()) {
          squad.moveTo(this.enemyFlag, { costMatrix: getEnemyCostMatrix(enemies, 8) });
        } else {
          squad.regroup();
        }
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

  public attackHostiles(enemies: Creep[]): void {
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

  public run(attackers: Creep[], enemies: Creep[]): void {
    const closestEnemyToFlag = this.myFlag.findClosestByRange(enemies);
    const enemyRangeToFlag = closestEnemyToFlag?.getRangeTo(this.myFlag) || Infinity;
    const friendlyRangeToFlag =
      _.minBy(this.swarm.creeps, c => c.getRangeTo(this.myFlag))?.getRangeTo(this.myFlag) || -Infinity;

    this.cleanSquads();
    this.swarm.creeps = this.swarm.creeps.filter(c => c.exists);

    console.log("Flag runs:", this.numFlagRuns);

    if (
      !enemies.length ||
      (closestEnemyToFlag &&
        closestEnemyToFlag.getRangeTo(this.myFlag) + 3 < closestEnemyToFlag.getRangeTo(this.enemyFlag))
    ) {
      // Abort pickups and reswarm
      this.pickupCreeps.forEach(c => c.exists && this.swarm.addCreep(c));
      this.pickupCreeps = [];
    } else {
      this.assignPickupCreeps(enemies);
    }

    this.assignFlagSquads(enemies);

    this.runPickupCreeps(enemies);
    this.runFlagSquads(enemies);

    console.log("Swarm size:", this.swarm.creeps.length);
    console.log("Pickup creeps:", this.pickupCreeps.length);
    console.log("Flag squads:", this.flagSquads.length);

    if (!this.swarm.creeps.length) return;

    this.initStats(attackers, enemies);

    this.healCreeps();
    this.attackHostiles(enemies);

    let target: RoomPosition | null = enemies.length ? this.findTarget(enemies) : this.enemyFlag;

    // If we're far away from target, path to intercept, not directly at it
    if (target instanceof Creep) {
      const closestFriendlyToEnemy = target.findClosestByRange(this.swarm.creeps) as Creep;

      if (enemyRangeToFlag < 4) {
        console.log("Emergency!!! Targeting own flag");
        this.swarm.move2(this.myFlag, 1);
        return;
      }

      if (
        enemyRangeToFlag > 10 &&
        (this.swarm.creeps.find(c => c.hits < c.hitsMax * 0.6) ||
          this.swarm.creeps.filter(c => c.hits < c.hitsMax * 0.7).length >= 2 ||
          this.swarm.creeps.filter(c => c.hits < c.hitsMax * 0.8).length >= 3)
      ) {
        this.swarm.move2(this.myFlag, 6);
        console.log("Retreating!!!");
        return;
      }

      if (
        getTicks() < 1750 &&
        (closestFriendlyToEnemy.getRangeTo(target) > 5 || enemyRangeToFlag < friendlyRangeToFlag)
      ) {
        const enemyPath = target.findPathTo(this.myFlag, { range: 1, ignore: attackers });
        target = enemyPath[Math.floor(enemyPath.length * 0.5)];
        console.log("Moving to intercept target creep");
        new Visual().poly(enemyPath, { fill: "transparent", stroke: "red", opacity: 0.4 });
      }
    }

    if (!target) {
      // Find safest position (defensively) to idle at
      if (closestEnemyToFlag) {
        const enemyPath = closestEnemyToFlag.findPathTo(this.myFlag, { range: 1, ignore: attackers.concat(enemies) });
        target = enemyPath[Math.floor(enemyPath.length * 0.3)];
        console.log("Moving to best defensive position");
        new Visual().poly(enemyPath, { fill: "transparent", stroke: "red", opacity: 0.4 });
      }
    }

    if (!target) {
      target = this.myFlag;
      console.log("No target, moving to flag");
    }

    new Visual().rect({ x: target.x - 0.5, y: target.y - 0.5 }, 1, 1, { fill: "red", opacity: 0.8 });

    this.swarm.move2(target, target instanceof Flag ? 0 : 2);
  }
}
