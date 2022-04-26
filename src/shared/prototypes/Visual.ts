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

    versus(
      left: number,
      right: number,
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

Visual.prototype.versus = function (left, right, topLeftPos, width, type = "percent", label) {
  const height = 1.5;

  // Border
  this.rect(topLeftPos, width, height, { fill: "#ffffff66", stroke: "white" });

  const percentLeft = left / (left + right);

  // Bars
  this.rect(topLeftPos, width * percentLeft, height, { fill: "#aaaaffaa" });
  this.rect({ x: topLeftPos.x + width * percentLeft, y: topLeftPos.y }, width - width * percentLeft, height, {
    fill: "#ffaaaaaa"
  });

  // Numeric representation
  this.text(
    type === "percent" ? `${Math.round(percentLeft * 100)} %` : `${left}`,
    {
      x: topLeftPos.x + width / 2 - 0.5,
      y: topLeftPos.y + 0.25 + height / 2
    },
    { color: "black", font: 0.7, strokeWidth: 0.3, align: "right" }
  );
  this.text(
    type === "percent" ? `${Math.round((1 - percentLeft) * 100)} %` : `${right}`,
    {
      x: topLeftPos.x + width / 2 + 0.5,
      y: topLeftPos.y + 0.25 + height / 2
    },
    { color: "black", font: 0.7, strokeWidth: 0.3, align: "left" }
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
