import { SeededRandom } from "fourJS/core";
import { cylinderGeometry } from "fourJS/geometry";
import {
  LitMaterial,
  NodeMaterialBuilder,
  UnlitMaterial,
} from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { Group } from "fourJS/scene";
import { lights } from "./lights.js";
import { crown, crystalStar, generateSpruce } from "./spruce.js";
import { paint } from "./texture.js";

function sprays() {
  const rng = new SeededRandom(3125);
  const rand = (a: number, b: number) => rng.nextRange(a, b);
  return paint(1024, 480, (ctx) => {
    ctx.lineCap = "round";
    const line = (
      x: number,
      y: number,
      dx: number,
      dy: number,
      w: number,
      color: string,
    ) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx, y + dy);
      ctx.stroke();
    };
    for (let i = 0; i < 4; i++) {
      const cx = i * 256 + 128;
      line(cx, 0, 0, 438, 6, "#382d21");
      for (let j = 0; j < 46; j++) {
        const side = j % 2 ? 1 : -1;
        const y = 8 + j * 9;
        const dx = side * rand(52, 103) * (1 - 0.83 * (j / 46) ** 2);
        const dy = rand(39, 91) * (1 - j * 0.009);
        line(cx, y, dx, dy, 3, "#27332c");
        const shade = rand(0.76, 1.18);
        for (let n = 0; n < 130; n++) {
          const k = rand(0, 1);
          const brightness = shade * rand(0.42, 1.17) * (1 + 0.3 * k);
          const blue = rand(0.8, 1.24);
          const color =
            "rgb(" +
            Math.round(39 * brightness) +
            "," +
            Math.round(93 * brightness) +
            "," +
            Math.round(77 * brightness * blue) +
            ")";
          const a = rand(-0.78, 1.05);
          line(
            cx + k * dx,
            y + k * dy,
            side * rand(-6, 10) + side * 19 * Math.sin(a),
            rand(10, 24) * Math.cos(a),
            rand(1.3, 3.5),
            color,
          );
        }
      }
    }
  });
}

/** Keep the diffuse needles visible when the tree lights go out. */
export function evergreen(parent: Group) {
  const { branches, bulbs } = generateSpruce();
  const b = new NodeMaterialBuilder();
  const needles = sprays();
  const sample = b.texture(needles);
  b.output.coverage = sample.swizzle("w").subtract(0.35);
  const tint = sample
    .swizzle("xyz")
    .multiply(b.attribute("color").swizzle("xyz"));
  b.output.color = b.vec4(tint, 1);
  const leaves = new Renderable(branches, b.build({ side: "double" }));
  const wood = new Renderable(
    cylinderGeometry({ radiusBottom: 0.58, radiusTop: 0.08, height: 22.9 }),
    new LitMaterial({ color: [0.23, 0.125, 0.07, 1] }),
  );
  wood.position.y = 16.48;
  const star = new Renderable(
    crystalStar(),
    new UnlitMaterial({ vertexColors: true, side: "double" }),
  );
  star.position.y = crown;
  const group = new Group();
  const up = new Vector3(0, 1, 0);
  parent.add(wood, leaves, star, group);
  const gems = lights(group, bulbs, "tree");
  const flare = lights(group, new Float32Array([0, crown, 0]), "star");
  return {
    update(time: number, on: boolean) {
      group.visible = on;
      const power = on ? 1.09 : 0.38;
      star.material.setColor(power, power, power);
      star.rotation.setFromAxisAngle(up, time * 0.06);
      gems.update(time);
      flare.update(time);
    },
    needles,
  };
}
