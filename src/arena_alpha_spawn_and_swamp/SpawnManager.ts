import { getObjectsByPrototype } from "game";
import { BodyPartConstant, RESOURCE_ENERGY } from "game/constants";
import { Creep, Id, StructureExtension, StructureSpawn } from "game/prototypes";
import _ from "lodash";
import { bodyCost } from "shared/spawning";
import { CreepRole } from "./roles";

export class SpawnManager {
  private spawns: StructureSpawn[] = [];
  private spawning = new Set<Id<StructureSpawn>>();
  private energyCapacity = 0;
  private energyCapacityAvailable = 0;

  public preTick(): void {
    // Load spawns
    this.spawns = getObjectsByPrototype(StructureSpawn).filter(s => s.my);

    // Load energy
    const energyStructures = [...this.spawns, ...getObjectsByPrototype(StructureExtension).filter(e => e.my)];
    this.energyCapacity = _.sumBy(energyStructures, s => s.store.getCapacity(RESOURCE_ENERGY) || 0);
    this.energyCapacityAvailable = _.sumBy(energyStructures, s => s.store.energy);

    // Clear spawning
    this.spawning.clear();
  }

  public canSpawnCreep(): boolean {
    return this.energyCapacityAvailable > 50 && this.spawns.some(s => !this.spawning.has(s.id));
  }

  public getEnergyCapacity(): number {
    return this.energyCapacity;
  }

  public spawnCreep(
    body: BodyPartConstant[],
    role: CreepRole,
    otherProps?: Record<any, any>,
    cb?: (creep: Creep) => any
  ) {
    console.log("Spawning a", role);

    const freeSpawn = this.spawns.find(s => !this.spawning.has(s.id));
    if (!freeSpawn) return;

    const cost = bodyCost(body);
    if (cost > this.energyCapacityAvailable) return;

    const creep = freeSpawn.spawnCreep(body).object;

    if (creep) {
      creep.role = role;

      if (otherProps) {
        Object.assign(creep, otherProps);
      }

      this.energyCapacityAvailable -= cost;
      this.spawning.add(freeSpawn.id);

      cb?.(creep);
    }
  }
}
