import { BodyPartConstant, MOVE } from "game/constants";
import { Creep } from "game/prototypes";
import _ from "lodash";

export function hasPart(creep: Creep | null | undefined, type: BodyPartConstant, ignoreHits = false): boolean {
  return !!creep?.body?.some(part => part.type === type && (ignoreHits || part.hits));
}

export function getActiveBodyparts(creep: Creep, type: BodyPartConstant): number {
  return _.sumBy(creep.body, part => (part.type === type && part.hits > 0 ? 1 : 0));
}

/** Get number of parts a creep has, even if no hits */
export function getBodyparts(creep: Creep, type: BodyPartConstant): number {
  return _.sumBy(creep.body, part => (part.type === type ? 1 : 0));
}

export function moveRatio(creep: Creep): number {
  let numMove = 0;
  let numOther = 0;

  for (const p of creep.body) {
    if (p.type === MOVE) {
      numMove++;
    } else {
      numOther++;
    }
  }

  if (numOther === 0) {
    return Infinity;
  }

  return numMove / numOther;
}
