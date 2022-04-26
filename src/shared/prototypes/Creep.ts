import { ATTACK, ATTACK_POWER, BodyPartConstant, RANGED_ATTACK, RANGED_ATTACK_POWER } from "game/constants";
import { Creep, StructureSpawn } from "game/prototypes";
import { getObjectsByPrototype } from "game/utils";
import { getActiveBodyparts, getBodyparts, hasPart } from "shared/creep";
import { isPosEqualTo } from "shared/position";

declare module "game/prototypes" {
  interface Creep {
    hasPart(type: BodyPartConstant, ignoreHits?: boolean): boolean;
    getBodyparts(type: BodyPartConstant): number;
    getActiveBodyparts(type: BodyPartConstant): number;
    isSpawning(): boolean;
    maxDamage(): number;
  }
}

Creep.prototype.hasPart = function (type, ignoreHits) {
  return hasPart(this, type, ignoreHits);
};

Creep.prototype.getBodyparts = function (type) {
  return getBodyparts(this, type);
};

Creep.prototype.getActiveBodyparts = function (type) {
  return getActiveBodyparts(this, type);
};

Creep.prototype.isSpawning = function () {
  return getObjectsByPrototype(StructureSpawn).some(s => s.my && isPosEqualTo(s, this));
};

Creep.prototype.maxDamage = function () {
  return Math.max(
    this.getActiveBodyparts(ATTACK) * ATTACK_POWER,
    this.getActiveBodyparts(RANGED_ATTACK) * RANGED_ATTACK_POWER
  );
};
