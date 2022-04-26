import { BodyPartConstant, BODYPART_COST } from "game/constants";
import _ from "lodash";

export function bodyCost(body: (BodyPartConstant | { type: BodyPartConstant })[]): number {
  return _.sumBy(body, part => BODYPART_COST[typeof part === "string" ? part : part.type]);
}
