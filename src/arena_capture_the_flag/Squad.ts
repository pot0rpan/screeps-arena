import { Creep, Id, RoomPosition } from "game/prototypes";
import { CreepMoveReturnCode, HEAL, OK, TERRAIN_WALL } from "game/constants";
import { flee, healCreeps, moveToCreep, pursueAttack, rangedAttackHostiles } from "shared/combat";
import { BodyPart } from "arena";
import { CostMatrix, MoveToOpts, searchPath } from "game/path-finder";
import { hasPart } from "shared/creep";
import { getDirection, getTerrainAt } from "game";
import { getAdjacentPositions } from "shared/position";
import { getBaseCostMatrix } from "./movement";
import { Visual } from "game/visual";
import { getObjectsByPrototype } from "game/utils";

type SquadState = "regroup" | "attack" | "retreat" | "pickup" | "flag";

type FullSquad = PartialSquad & {
  other: Creep;
};

type PartialSquad = Squad & {
  leader: Creep;
};

const SWAMP_COST = 15;

// eslint-disable-next-line no-underscore-dangle
function* _squadIdGen() {
  let i = 1;

  while (true) {
    yield i++;
  }
}

const genSquadId = _squadIdGen();

export class Squad {
  public id: number;
  public leader?: Creep;
  public other?: Creep;
  public state: SquadState;
  public target?: BodyPart;

  public constructor(leader: Creep, other?: Creep) {
    this.leader = leader;
    this.other = other;
    this.id = genSquadId.next().value as number;
    this.state = "regroup";
  }

  private isFatigued(): boolean {
    return (this.leader?.fatigue || 0) > 0 || (this.other?.fatigue || 0) > 0;
  }

  public isFullSquad(): this is FullSquad {
    return !!this.leader?.exists && !!this.other?.exists;
  }

  public hasLeader(): this is PartialSquad {
    return !!this.leader?.exists;
  }

  public pursueAttack(enemies: Creep[]): void {
    if (this.isFatigued() || !this.isFullSquad()) return;

    pursueAttack(this.leader, enemies);
    moveToCreep(this.other, this.leader);
  }

  public flee(enemies: Creep[], range = 5): void {
    if (this.isFatigued()) return;

    if (this.other) {
      flee(this.other, enemies, range);
      if (this.leader) {
        moveToCreep(this.leader, this.other);
      }
    } else if (this.leader) {
      flee(this.leader, enemies, range);
    }
  }

  public heal(allFriendlies: Creep[]): void {
    const HEAL_SELFISHLY = 0.6;

    const leaderCanHeal = !!this.leader && hasPart(this.leader, HEAL);
    const otherCanHeal = !!this.other && hasPart(this.other, HEAL);
    const leaderIsDamaged = !!this.leader && this.leader.hits < this.leader.hitsMax;
    const otherIsDamaged = !!this.other && this.other.hits < this.other.hitsMax;

    if (!leaderCanHeal && !otherCanHeal) return;

    if (!this.isFullSquad()) {
      if (this.leader && leaderCanHeal) {
        if (leaderIsDamaged) {
          this.leader.heal(this.leader);
        } else if (this.other && otherIsDamaged) {
          this.leader.heal(this.other);
        } else {
          healCreeps(this.leader, allFriendlies);
        }
      }

      if (this.other && otherCanHeal) {
        if (otherIsDamaged) {
          this.other.heal(this.other);
        } else if (this.leader && leaderIsDamaged) {
          this.other.heal(this.leader);
        } else {
          healCreeps(this.other, allFriendlies);
        }
      }

      return;
    }

    // Selfishly heal own squad if damaged
    if (leaderIsDamaged || otherIsDamaged) {
      let mostDamaged: Creep | null = null;

      if (leaderIsDamaged && this.leader.hits < this.leader.hitsMax * HEAL_SELFISHLY) {
        mostDamaged = this.leader;
      } else if (otherIsDamaged && this.other.hits < this.other.hitsMax * HEAL_SELFISHLY) {
        mostDamaged = this.other;
      }

      if (mostDamaged) {
        if (leaderCanHeal) {
          this.leader.heal(mostDamaged);
        }

        if (otherCanHeal) {
          this.other.heal(mostDamaged);
        }

        return;
      }
    }

    healCreeps(this.leader, allFriendlies);
    healCreeps(this.other, allFriendlies);
  }

  public getCreeps(): Creep[] {
    const creeps: Creep[] = [];

    if (this.leader) creeps.push(this.leader);
    if (this.other) creeps.push(this.other);

    return creeps;
  }

  public getRangeTo(target: RoomPosition): number {
    const creeps = this.getCreeps();

    if (!creeps.length) return Infinity;

    return Math.min(...creeps.map(c => c.getRangeTo(target)));
  }

  public findInRange<T extends RoomPosition>(targets: T[], range: number): T[] {
    const creeps = this.getCreeps();
    const inRangeSet = new Set<number>();
    const inRange: T[] = [];

    const encodePos = (pos: RoomPosition): number => pos.x * 100 + pos.y;

    for (const creep of creeps) {
      creep.findInRange(targets, range).forEach(t => {
        if (!inRangeSet.has(encodePos(t))) {
          inRangeSet.add(encodePos(t));
          inRange.push(t);
        }
      });
    }

    return inRange;
  }

  public moveTo(
    target: RoomPosition,
    opts?: MoveToOpts | undefined,
    reverse = false
  ): CreepMoveReturnCode | -2 | -7 | undefined {
    const CREEP_COST = 5;

    if (!this.leader) {
      console.log("Can't move squad", this.id, "no leader");
      return;
    }

    opts = Object.assign<MoveToOpts, MoveToOpts | undefined>({ swampCost: SWAMP_COST }, opts);
    let costMatrix = opts?.costMatrix;

    // If no cost matrix provided, fill in all friendlies except this squad
    if (!costMatrix) {
      costMatrix = getBaseCostMatrix();
      getObjectsByPrototype(Creep).forEach(
        c => c.id !== this.leader?.id && c.id !== this.other?.id && costMatrix?.set(c.x, c.y, 200)
      );
      opts.costMatrix = costMatrix;
    }

    if (this.isFatigued()) {
      if (this.leader) costMatrix.set(this.leader.x, this.leader.y, CREEP_COST);
      if (this.other) costMatrix.set(this.other.x, this.other.y, CREEP_COST);
      return;
    }

    let leader = this.leader;
    let follower = this.other;

    if (reverse && this.other) {
      leader = this.other;
      follower = this.leader;
    }

    const ret = searchPath(leader, target, opts);

    if (follower) {
      moveToCreep(follower, leader);
      costMatrix.set(leader.x, leader.y, CREEP_COST);
    }

    if (ret.incomplete) {
      console.log("incomplete path for squad", this.id);
      if (follower) {
        costMatrix.set(follower.x, follower.y, CREEP_COST);
      }
      return;
    }

    if (!ret.path.length) {
      costMatrix.set(this.leader.x, this.leader.y, CREEP_COST);
      if (follower) costMatrix.set(follower.x, follower.y, CREEP_COST);

      return 0;
    }

    const leaderTargetPos = ret.path[0];
    leader && new Visual().line(leader, leaderTargetPos, { color: "blue", opacity: 0.6 });
    const leaderMoveDir = getDirection(leaderTargetPos.x - leader.x, leaderTargetPos.y - leader.y);
    leader.move(leaderMoveDir);
    costMatrix.set(leaderTargetPos.x, leaderTargetPos.y, CREEP_COST);
    return 0;

    // return pathFrom.moveTo(target, opts);
  }

  public isGrouped(): boolean {
    if (!this.isFullSquad()) return true;
    return this.leader.getRangeTo(this.other) === 1;
  }

  public regroup(): void {
    if (!this.isFullSquad()) return;
    this.leader.moveTo(this.other);
    this.other.moveTo(this.leader);
  }

  public rangedAttack(hostiles: Creep[]): void {
    if (this.leader) {
      rangedAttackHostiles(this.leader, hostiles);
    }

    if (this.other) {
      rangedAttackHostiles(this.other, hostiles);
    }
  }
}
