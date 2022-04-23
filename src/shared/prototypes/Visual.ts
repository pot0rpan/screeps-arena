import { RoomPosition } from "game/prototypes";
import { Visual } from "game/visual";

declare module "game/visual" {
  interface Visual {
    progress(
      numerator: number,
      denominator: number,
      topLeftPos: RoomPosition,
      width: number,
      type?: "percent" | "fraction",
      label?: string
    ): Visual;
  }
}

Visual.prototype.progress = function (numerator, denominator, topLeftPos, width, type = "percent", label) {
  const height = 1.5;

  // Border
  this.rect(topLeftPos, width, height, { fill: "#ffffff66", stroke: "white" });

  // Bar
  this.rect(topLeftPos, width * (numerator / denominator), height, { fill: "#ffffffaa" });

  // Numeric representation
  this.text(
    type === "percent" ? `${Math.round((numerator / denominator) * 100)} %` : `${numerator} / ${denominator}`,
    {
      x: topLeftPos.x + width / 2,
      y: topLeftPos.y + 0.25 + height / 2
    },
    { color: "black", font: 0.7, strokeWidth: 0.3 }
  );

  if (label) {
    this.text(
      label,
      { x: topLeftPos.x + 0.25, y: topLeftPos.y + 0.75 },
      { color: "black", font: 0.6, align: "left", strokeWidth: 0.3 }
    );
  }

  return this;
};
