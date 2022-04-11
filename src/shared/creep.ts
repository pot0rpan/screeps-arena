import { BodyPartConstant } from "game/constants";
import { Creep } from "game/prototypes";

export function hasPart(creep: Creep | null | undefined, type: BodyPartConstant, ignoreHits = false): boolean {
  return !!creep?.body?.some(part => part.type === type && (ignoreHits || part.hits));
}
