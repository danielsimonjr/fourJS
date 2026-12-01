import { build } from "vite";

// Each example uses its own Vite config and output directory. Keep one Vite
// process alive across the sequence so it loads its build tooling only once.
const examples = [
  "examples/first-2d-scene",
  "examples/first-3d-scene",
  "examples/physics-playground",
  "examples/mechanism",
  "examples/blending",
  "examples/particles-demo",
  "examples/ui-demo",
  "examples/flagship/one-scene-everything-moves",
  "examples/flagship/motor-digital-twin",
  "examples/character-controller",
  "examples/gltf-model",
  "examples/canvas-backend",
  "examples/soft-body",
];

for (const root of examples) await build({ root });
