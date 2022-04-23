import { CostMatrix } from "game/path-finder";

declare module "game/path-finder" {
  interface CostMatrix {
    /** Add to the current cost at the position */
    inc(x: number, y: number, cost: number): void;

    /** Only update cost if the provided cost is lower than the current cost */
    setIfLower(x: number, y: number, cost: number): void;

    /** Only update cost if the provided cost is higher than the current cost */
    setIfHigher(x: number, y: number, cost: number): void;
  }
}

CostMatrix.prototype.inc = function (x, y, cost) {
  this.set(x, y, Math.min(255, this.get(x, y) + cost));
};

CostMatrix.prototype.setIfLower = function (x, y, cost) {
  this.set(x, y, Math.min(this.get(x, y), cost));
};

CostMatrix.prototype.setIfHigher = function (x, y, cost) {
  this.set(x, y, Math.max(this.get(x, y), cost));
};
