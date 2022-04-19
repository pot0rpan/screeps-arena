import { Creep, StructureTower } from "game/prototypes";
import { getMaxHeal, getMaxTowerDamage } from "shared/combat";
import { Flag } from "arena";
import { getObjectsByPrototype } from "game";
import { Squad } from "./Squad";
import { HEAL, TOWER_RANGE } from "game/constants";
import { hasPart } from "shared/creep";

let towers: StructureTower[] = [];

export function runTowers(myFlag: Flag, enemies: Creep[], friendlies: Creep[]): void {
  if (towers.length) {
    towers = towers.filter(t => t.exists);
  } else {
    towers = getObjectsByPrototype(StructureTower).filter(tower => tower.my);
  }

  const fullTowers = towers.filter(tower => tower.store.energy >= 10);

  if (!fullTowers.length) return;

  const enemyWeCanDamage = enemies.find(
    enemy => enemy.getRangeTo(myFlag) <= 5 && getMaxHeal(enemies, enemy) < getMaxTowerDamage(fullTowers, enemy)
  );

  if (enemyWeCanDamage) {
    towers.forEach(tower => tower.attack(enemyWeCanDamage));
  } else {
    const fullerTowers = towers.filter(t => t.store.energy >= 30);
    if (!fullTowers.length) return;

    const needsHelp = friendlies.find(c => {
      return (
        c.hits < c.hitsMax &&
        towers.some(t => t.getRangeTo(c) <= TOWER_RANGE) &&
        !c.findInRange(
          friendlies.filter(f => hasPart(f, HEAL)),
          1
        ).length
      );
    });

    if (needsHelp) {
      fullerTowers.forEach(t => t.heal(needsHelp));
    }
  }
}
