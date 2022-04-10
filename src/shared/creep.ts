import { BodyPartConstant } from "game/constants";
import { Creep } from "game/prototypes";

export function hasPart(creep: Creep, type: BodyPartConstant): boolean {
  return !!creep?.body?.some(part => part.type === type && part.hits);
}
