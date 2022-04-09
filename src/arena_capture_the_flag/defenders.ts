import { Creep } from "game/prototypes";
import { Flag } from "arena";

export function runDefenders(defenders: Creep[], hostiles: Creep[], myFlag: Flag): void {
  const hostilesNearby = myFlag.findInRange(hostiles, 5);

  if (!hostilesNearby.length) {
    defenders.forEach(creep => creep.moveTo(myFlag, { range: 3 }));
    return;
  }

  const target = hostilesNearby.sort((a, b) => a.getRangeTo(myFlag) - b.getRangeTo(myFlag))[0];

  defenders.forEach(creep => {
    creep.moveTo(target);

    if (creep.getRangeTo(target) === 1) {
      creep.attack(target);
    } else {
      const inRangeTarget = hostilesNearby.find(host => host.getRangeTo(creep) === 1);
      if (inRangeTarget) creep.attack(inRangeTarget);
    }
  });
}
