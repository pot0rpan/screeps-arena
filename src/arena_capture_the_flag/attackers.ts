import { ATTACK, CreepMoveReturnCode, HEAL, MOVE, RANGED_ATTACK } from "game/constants";
import { BodyPart, Flag } from "arena";
import { Creep, GameObject, RoomPosition } from "game/prototypes";
import { MoveToOpts, searchPath } from "game/path-finder";
import { getDirection, getObjectsByPrototype, getTicks } from "game";

type SquadState = "regroup" | "attack" | "retreat" | "pickup" | "flag";

type FullSquad = Squad & {
  leader: Creep;
  other: Creep;
};

let squads: Squad[] = [];
let enemyStillAtStart = true;

// eslint-disable-next-line no-underscore-dangle
function* _squadIdGen() {
  let i = 1;

  while (true) {
    yield i++;
  }
}

const genSquadId = _squadIdGen();

class Squad {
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

  public pursueAttack(enemies: Creep[]): void {
    if (this.isFatigued() || !this.isFullSquad()) return;

    pursueAttack(this.leader, enemies);
    moveToCreep(this.other, this.leader);
  }

  public flee(enemies: Creep[]) {
    if (this.isFatigued() || !this.isFullSquad()) return;
    flee(this.other, enemies, 10);
    moveToCreep(this.leader, this.other);
  }

  public heal() {
    if (!this.isFullSquad()) return;

    if (this.leader.body.some(part => part.type === HEAL && part.hits > 0)) {
      this.leader.heal(this.leader);
    }
    if (this.other.body.some(part => part.type === HEAL && part.hits > 0)) {
      const range = this.other.getRangeTo(this.leader);

      if (range === 1) {
        this.other.heal(this.leader);
      } else if (range <= 3) {
        this.other.heal(this.leader);
      } else {
        this.other.heal(this.other);
      }
    }
  }

  public moveTo(target: RoomPosition, opts?: MoveToOpts | undefined): CreepMoveReturnCode | -2 | -7 | undefined {
    if (!this.leader) return;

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

/** Create initial squads, to be called at start of game */
export function initAttackSquads(attackers: Creep[]): void {
  const rangers: Creep[] = [];
  const healers: Creep[] = [];

  for (const creep of attackers) {
    if (creep.body.some(part => part.type === RANGED_ATTACK)) {
      rangers.push(creep);
    } else {
      healers.push(creep);
    }
  }

  for (let i = 0; i < rangers.length; i++) {
    const newSquad = new Squad(rangers[i], healers[i]);
    if (i === 0) newSquad.state = "flag";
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
  const parts = getObjectsByPrototype(BodyPart).filter(part => part.type !== ATTACK);

  for (const part of parts) {
    // eslint-disable-next-line @typescript-eslint/ban-ts-comment
    // @ts-ignore
    if (assignedParts[part.id]) continue;

    const closestSquadLeader = part.findClosestByRange(
      (part.type === MOVE ? squads.map(s => s.leader?.fatigue) : squads.map(s => s.leader)) as Creep[]
    );

    if (closestSquadLeader && (enemyStillAtStart || closestSquadLeader.getRangeTo(part) < 10)) {
      const closestSquad = squads.find(s => s.leader?.id === closestSquadLeader.id);
      if (closestSquad) {
        // Assign to squad
        closestSquad.state = "pickup";
        closestSquad.target = part;
        assignedParts[part.id] = closestSquad.id;
      }
    }
  }
}

export function runAttackSquads(enemies: Creep[]): void {
  const myFlag = getObjectsByPrototype(Flag).find(flag => flag.my);
  const enemyFlag = getObjectsByPrototype(Flag).find(flag => !flag.my);
  if (!myFlag || !enemyFlag) return;

  cleanSquads();

  assignPartPickups();

  // Start by only picking up, until enemy actually leaves
  if (enemyStillAtStart) {
    if (getTicks() > 420) {
      enemyStillAtStart = false;
    } else {
      enemyStillAtStart = enemies.every(c => c.getRangeTo(enemyFlag) < 10);
    }
  }

  for (const squad of squads) {
    console.log("squad", squad.id, squad.state);

    if (squad.state === "flag") {
      if (squad.isGrouped()) {
        squad.moveTo(enemyFlag);
      } else {
        squad.regroup();
      }
      squad.heal();
      continue;
    }

    if (!squad.isFullSquad()) {
      if (squad.leader) {
        squad.leader.moveTo(myFlag, { range: 2 });
        squad.leader.rangedMassAttack();
      } else if (squad.other) {
        squad.other.moveTo(myFlag, { range: 2 });
        squad.other.rangedMassAttack();
      }
      continue;
    }

    // Always heal?
    squad.heal();

    // Switch state
    if (squad.state === "regroup" && squad.leader.getRangeTo(squad.other) === 1) {
      squad.state = "attack";
    } else if (squad.state !== "regroup" && squad.leader.getRangeTo(squad.other) > 1) {
      squad.state = "regroup";
    } else if (squad.state !== "retreat" && [squad.leader, squad.other].some(c => c.hits < c.hitsMax * 0.6)) {
      squad.state = "retreat";
    } else if (squad.state === "pickup" && !squad.target?.exists) {
      squad.state = "attack";
    }

    if (squad.state === "regroup") {
      squad.regroup();
      continue;
    }

    if (squad.state === "retreat") {
      squad.flee(enemies);
      continue;
    }

    if (squad.state === "pickup" && squad.target) {
      squad.moveTo(squad.target);
    }

    if (squad.state === "attack") {
      if (enemyStillAtStart) continue;

      const squadRangeToFlag = squad.leader.getRangeTo(enemyFlag);

      if (squadRangeToFlag > 10) {
        // Far from flag, attack nearby hostiles or pursue flag
        const enemiesNearby = squad.leader.findInRange(enemies, 8);

        if (enemiesNearby.length) {
          // Break off flag pursuit and attack hostiles
          squad.pursueAttack(enemiesNearby);
        } else {
          // Pursue flag
          squad.rangedAttack(enemiesNearby);
          squad.moveTo(enemyFlag);
        }
      } else {
        // Near flag, pursue it
        squad.rangedAttack(enemies);
        squad.moveTo(enemyFlag);
      }
    }
  }
}

function rangedAttackHostiles(creep: Creep, hostiles: Creep[]): void {
  const inRange = creep.findInRange(hostiles, 3);

  if (inRange.length === 0) return;

  if (inRange.length >= 2) {
    creep.rangedMassAttack();
  } else {
    const closest = creep.findClosestByRange(inRange) as Creep;
    if (creep.getRangeTo(closest) <= 3) {
      creep.rangedAttack(closest);
    }
  }
}

function flee(creep: Creep, targets: GameObject[], range: number): void {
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

function pursueAttack(creep: Creep, enemies: Creep[]): void {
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

function moveToCreep(c1: Creep, c2: Creep): CreepMoveReturnCode {
  return c1.move(getDirection(c2.x - c1.x, c2.y - c1.y));
}
