import { Creep, StructureTower } from "game/prototypes";
import { getMaxHeal, getMaxTowerDamage } from "shared/combat";
import { Flag } from "arena";
import { getObjectsByPrototype } from "game";

let towers: StructureTower[] = [];

export function runTowers(myFlag: Flag, enemies: Creep[]): void {
  if (!towers.length) {
    towers = getObjectsByPrototype(StructureTower).filter(tower => tower.my);
  }

  const fullTowers = towers.filter(tower => tower.store.energy >= 10);

  const enemyWeCanDamage = enemies.find(
    enemy => enemy.getRangeTo(myFlag) <= 5 && getMaxHeal(enemies, enemy) < getMaxTowerDamage(fullTowers, enemy)
  );

  if (enemyWeCanDamage) {
    towers.forEach(tower => tower.attack(enemyWeCanDamage));
  }
}
