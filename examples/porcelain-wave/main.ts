import { latheGeometry } from "fourJS/geometry";
import { LitMaterial } from "fourJS/materials";
import { Renderable } from "fourJS/render";
import { show } from "../study.js";

show(
  "Porcelain wave",
  "Revolve one rounded profile and stack copies along a moving wave.",
  "Wave amplitude",
  (scene) => {
    const points = Array.from({ length: 33 }, (_, i) => {
      const angle = (Math.PI * i) / 32;
      return { x: Math.sin(angle), y: -0.095 * Math.cos(angle) };
    });
    const geometry = latheGeometry({ points, segments: 80 });
    const stack = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      const material = new LitMaterial({
        color: [0.4 + 0.6 * t, 0.26 + 0.61 * t, 1, 1],
      });
      const disc = new Renderable(geometry, material);
      disc.position.y = (i - 7) * 0.22;
      scene.add(disc);
      return disc;
    });
    return (seconds, value) => {
      for (let i = 0; i < stack.length; i++) {
        const phase = seconds * 1.6 - i * 0.42;
        const radius = 0.91 + value * 0.38 * Math.cos(phase);
        stack[i].position.x = value * 0.54 * Math.sin(phase);
        stack[i].scale.set(radius, 1, radius);
      }
    };
  },
);
