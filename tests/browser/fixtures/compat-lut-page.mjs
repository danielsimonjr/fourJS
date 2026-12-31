import { Lut } from "fourJS/compat/addons/math/Lut.js";

const lut = new Lut()
  .addColorMap("spectrum", [
    [0, 0x000000],
    [1, 0x00ff00],
  ])
  .setColorMap("spectrum", 4);
const canvas = lut.createCanvas();
document.body.append(canvas);
canvas.id = "legend";
