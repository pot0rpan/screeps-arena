import { Creep } from "game/prototypes";
import { Flag } from "arena";
import { attackHostiles } from "shared/combat";
import { getTicks } from "game";

export function runHealDefender(defenders: Creep[], myFlag: Flag): void {
  defenders.forEach(c => {
    c.heal(c);
    c.moveTo(myFlag);
  });
}

export function runDefenders(defenders: Creep[], hostiles: Creep[], myFlag: Flag, enemyFlag: Flag): void {
  const hostilesNearby = myFlag.findInRange(hostiles, 4);

  // Target flag if no hostiles or only stationary defenders left and is late game
  if (
    hostiles.length === 0 ||
    (getTicks() > 1800 && hostiles.length <= 4 && hostiles.every(c => c.getRangeTo(enemyFlag) <= 10))
  ) {
    defenders.forEach(c => {
      c.moveTo(enemyFlag);
      attackHostiles(c, hostiles);
    });
    return;
  }

  if (!hostilesNearby.length) {
    defenders.forEach(creep => creep.moveTo(myFlag, { range: 2 }));
    return;
  }

  const target = hostilesNearby.sort((a, b) => a.getRangeTo(myFlag) - b.getRangeTo(myFlag))[0];

  defenders.forEach(creep => {
    creep.moveTo(target);
    attackHostiles(creep, hostilesNearby);
  });
}
