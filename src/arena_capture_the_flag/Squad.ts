import { BodyPart } from "arena";
import { HEAL, CreepMoveReturnCode } from "game/constants";
import { MoveToOpts } from "game/path-finder";
import { Creep, RoomPosition } from "game/prototypes";
import { pursueAttack, moveToCreep, flee, rangedAttackHostiles, healCreeps } from "shared/combat";
import { hasPart } from "shared/creep";

type SquadState = "regroup" | "attack" | "retreat" | "pickup" | "flag";

type FullSquad = PartialSquad & {
  other: Creep;
};

type PartialSquad = Squad & {
  leader: Creep;
};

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

  public constructor(leader: Creep, other: Creep) {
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

  public flee(enemies: Creep[], range = 5) {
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

  public heal(allFriendlies: Creep[]) {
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
      } else if (this.other && otherCanHeal) {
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

      if (leaderIsDamaged) {
        mostDamaged = this.leader;
      } else if (otherIsDamaged) {
        mostDamaged = this.other;
      }

      if (!mostDamaged) return;

      if (leaderCanHeal) {
        this.leader.heal(mostDamaged);
      }

      if (otherCanHeal) {
        this.other.heal(mostDamaged);
      }

      return;
    }

    healCreeps(this.leader, allFriendlies);
    healCreeps(this.other, allFriendlies);
  }

  public moveTo(target: RoomPosition, opts?: MoveToOpts | undefined): CreepMoveReturnCode | -2 | -7 | undefined {
    if (!this.leader) return;
    if (this.isFatigued()) return;

    if (this.other) {
      moveToCreep(this.other, this.leader);
    }

    return this.leader.moveTo(target, opts);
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

  public rangedAttack(hostiles: Creep[]) {
    if (this.leader) {
      rangedAttackHostiles(this.leader, hostiles);
    }

    if (this.other) {
      rangedAttackHostiles(this.other, hostiles);
    }
  }
}
