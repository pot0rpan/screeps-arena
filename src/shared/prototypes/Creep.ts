import { BodyPartConstant } from "game/constants";
import { Creep } from "game/prototypes";
import { getActiveBodyparts, getBodyparts, hasPart } from "shared/creep";

declare module "game/prototypes" {
  interface Creep {
    hasPart(type: BodyPartConstant, ignoreHits?: boolean): boolean;
    getBodyparts(type: BodyPartConstant): number;
    getActiveBodyparts(type: BodyPartConstant): number;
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
