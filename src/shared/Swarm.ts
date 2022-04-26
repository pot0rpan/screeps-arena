import { ATTACK, HEAL, RANGED_ATTACK, TERRAIN_WALL } from "game/constants";
import { FindPathResult, searchPath } from "game/path-finder";
import { Creep, Id, RoomPosition } from "game/prototypes";
import { findClosestByRange, getObjectsByPrototype, getRange, getTerrainAt } from "game/utils";
import { Visual } from "game/visual";
import _ from "lodash";

import { addEnemiesToCostMatrix, addStructuresToCostMatrix, getBaseCostMatrix, SWAMP_COST } from "shared/costMatrix";
import { getAdjacentPositions, getAveragePos, getDirectionTo, packPos, unpackPos } from "shared/position";

export class Swarm {
  private _creeps: Creep[];

  constructor(creeps: Creep[]) {
    this._creeps = creeps;
  }

  public addCreep(creep: Creep): void {
    this._creeps.push(creep);
  }

  public removeCreep(creep: Creep): void {
    this._creeps = this._creeps.filter(c => c.id !== creep.id);
  }

  public get creeps(): Creep[] {
    return this._creeps;
  }

  public set creeps(creeps: Creep[]) {
    this._creeps = creeps;
  }

  /** Returns closest RoomPosition to the swarm's avgerage pos, but avoids walls */
  public getAvgSwarmPos(): RoomPosition {
    let avgSwarmPos = getAveragePos(this.creeps);
    let range = 1;

    while (getTerrainAt(avgSwarmPos) === TERRAIN_WALL) {
      const positions = getAdjacentPositions(avgSwarmPos, range);

      const betterPositions = positions.filter(
        pos => getRange(avgSwarmPos, pos) === range && getTerrainAt(pos) !== TERRAIN_WALL
      );

      if (betterPositions.length) {
        return findClosestByRange(avgSwarmPos, betterPositions);
      }

      // None found in this range, pick a random one for a bit of an offset
      avgSwarmPos = _.sample(positions) as RoomPosition;

      range++;
    }

    return avgSwarmPos;
  }

  public move2(target: RoomPosition, range = 1): void {
    if (!this.creeps.length) return;

    const attackers = new Map<Id<Creep>, Creep>();
    const rangers = new Map<Id<Creep>, Creep>();
    const healers = new Map<Id<Creep>, Creep>();
    const avgSwarmPos = this.getAvgSwarmPos();
    const takenPositions = new Set<number>(
      ...[
        getObjectsByPrototype(Creep)
          .filter(c => !this.creeps.some(cc => cc.id === c.id))
          .map(c => packPos(c))
      ]
    );

    new Visual().circle(avgSwarmPos, { fill: "green", radius: 1, opacity: 0.4 });

    this.creeps.forEach(c => {
      const numAttack = c.getBodyparts(ATTACK);
      const numRanged = c.getBodyparts(RANGED_ATTACK);
      const numHeal = c.getBodyparts(HEAL);

      if (numAttack >= numRanged && numAttack >= numHeal) {
        attackers.set(c.id, c);
      } else if (numRanged >= numAttack && numRanged >= numHeal) {
        rangers.set(c.id, c);
      } else {
        healers.set(c.id, c);
      }
    });

    this.creeps
      .sort((a, b) => a.getRangeTo(target) - b.getRangeTo(target))
      .forEach(c => {
        const currentPackedPos = packPos(c);

        if (c.fatigue) {
          takenPositions.add(currentPackedPos);
          return;
        }

        const costMatrix = addStructuresToCostMatrix(getBaseCostMatrix());

        for (const packedPos of takenPositions.values()) {
          const pos = unpackPos(packedPos);

          if (c.getRangeTo(pos) === 1) {
            costMatrix.set(pos.x, pos.y, 11);
          } else if (costMatrix.get(pos.x, pos.y) !== 255) {
            costMatrix.set(pos.x, pos.y, 1);
          }
        }

        let ret: FindPathResult;

        if (
          this.creeps.length > 3 &&
          (c.getRangeTo(avgSwarmPos) > 3 + Math.round(Math.random() * 2) || c.findInRange(this.creeps, 1).length < 2)
        ) {
          // If all alone, retreat to swarm no matter what the target is
          // also avoid hostiles as best as we can to avoid getting killed alone
          // set cost slightly below swamp to prefer a near miss over getting stuck
          addEnemiesToCostMatrix(
            costMatrix,
            getObjectsByPrototype(Creep).filter(e => !e.my && e.getRangeTo(c) < 8),
            6
          );

          ret = searchPath(
            c,
            { pos: avgSwarmPos, range: this.creeps.length < 6 ? 1 : 2 },
            { costMatrix, plainCost: 2, swampCost: SWAMP_COST }
          );
          new Visual().line(c, avgSwarmPos, { color: "orange", opacity: 0.4 });
        } else {
          const targets: { pos: RoomPosition; range: number }[] = [];

          // Healers move to rangers -> attackers -> target
          if (healers.has(c.id)) {
            if (rangers.size) {
              targets.push(...Object.values(rangers).map(r => ({ pos: r, range: 1 })));
            } else if (attackers.size) {
              targets.push(...Object.values(attackers).map(r => ({ pos: r, range: 1 })));
            } else {
              targets.push({ pos: target, range });
            }
          }

          // Rangers move to attackers -> target
          else if (rangers.has(c.id)) {
            if (attackers.size) {
              targets.push(...Object.values(attackers).map(r => ({ pos: r, range: 1 })));
            } else {
              targets.push({ pos: target, range });
            }
          }

          // Attackers move to target
          else if (attackers.has(c.id)) {
            targets.push({ pos: target, range });
          }

          ret = searchPath(
            c,
            { pos: target, range: c.hasPart(ATTACK) ? Math.max(range - 1, 0) : range },
            { costMatrix, plainCost: 2, swampCost: 10 }
          );
          new Visual().line(c, target, { color: "blue", opacity: 0.2 });
        }

        if (ret.incomplete || !ret.path.length || takenPositions.has(packPos(ret.path[0]))) {
          takenPositions.add(currentPackedPos);
          return;
        }

        const pathStep = ret.path[0];

        takenPositions.add(packPos(pathStep));
        c.move(getDirectionTo(c, pathStep));
      });
  }

  public moveTo(target: RoomPosition, range = 1): void {
    const takenPositions = new Set<number>();
    const avgSwarmPos = this.getAvgSwarmPos();

    new Visual().circle(avgSwarmPos, { fill: "green", radius: 1, opacity: 0.4 });

    this.creeps
      .sort((a, b) => a.getRangeTo(target) - b.getRangeTo(target))
      .forEach(c => {
        const currentPackedPos = packPos(c);

        if (c.fatigue) {
          takenPositions.add(currentPackedPos);
          return;
        }

        const costMatrix = getBaseCostMatrix();

        for (const packedPos of takenPositions.values()) {
          const pos = unpackPos(packedPos);

          if (c.getRangeTo(pos) === 1) {
            costMatrix.set(pos.x, pos.y, 11);
          } else {
            costMatrix.set(pos.x, pos.y, Math.max(costMatrix.get(pos.x, pos.y), 1));
          }
        }

        let ret: FindPathResult;

        if (c.getRangeTo(avgSwarmPos) > 3 + Math.round(Math.random() * 2) || c.findInRange(this.creeps, 1).length < 2) {
          // If all alone, retreat to swarm no matter what the target is
          // also avoid hostiles as best as we can to avoid getting killed alone
          // set cost slightly below swamp to prefer a near miss over getting stuck
          addEnemiesToCostMatrix(
            costMatrix,
            getObjectsByPrototype(Creep).filter(e => !e.my && e.getRangeTo(c) < 8),
            6
          );

          ret = searchPath(c, { pos: avgSwarmPos, range: 2 }, { costMatrix, plainCost: 2, swampCost: 10 });
          new Visual().line(c, avgSwarmPos, { color: "orange", opacity: 0.4 });
        } else {
          ret = searchPath(
            c,
            { pos: target, range: c.hasPart(ATTACK) ? Math.max(range - 1, 0) : range },
            { costMatrix, plainCost: 2, swampCost: 10 }
          );
          new Visual().line(c, target, { color: "blue", opacity: 0.4 });
        }

        if (ret.incomplete || !ret.path.length || takenPositions.has(packPos(ret.path[0]))) {
          takenPositions.add(currentPackedPos);
          return;
        }

        const pathStep = ret.path[0];

        takenPositions.add(packPos(pathStep));
        c.move(getDirectionTo(c, pathStep));
      });
  }

  private isGrouped(): boolean {
    return true;
  }

  private regroup(): void {}
}
