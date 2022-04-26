declare module "game/prototypes" {
  interface Creep {
    role: CreepRole;
  }
}

export type CreepRole = "filler" | "harasser" | "defender" | "swarmer" | "worker" | "defender_medic";

export * as roleFiller from "./filler";
export * as roleHarasser from "./harasser";
export * as roleDefender from "./defender";
export * as roleWorker from "./worker";
export * as roleDefenderMedic from "./defenderMedic";
