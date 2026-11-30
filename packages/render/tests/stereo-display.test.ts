import { expect, it } from "vitest";
import { Scene } from "@fourjs/scene";
import {
  RenderGraph,
  RenderTarget,
  createAnaglyphPass,
  createParallaxBarrierPass,
  validateEffectRenderPass,
} from "../src/index.js";
const eye = () => new RenderTarget({ width: 4, height: 4 });

it("declares both producers for graph order and feedback validation", () => {
  const left = eye(),
    right = eye(),
    root = new Scene();
  const graph = new RenderGraph();
  graph.addPass("left", { root, views: [], target: left });
  graph.addPass("stereo", createAnaglyphPass({ left, right }));
  graph.addPass("right", { root, views: [], target: right });
  expect(graph.validate().map((i) => i.code)).toContain("order");
  const feedback = new RenderGraph();
  feedback.addPass("left", { root, views: [], target: left });
  feedback.addPass("right", { root, views: [], target: right });
  feedback.addPass(
    "stereo",
    createParallaxBarrierPass({ left, right, target: right }),
    { inputs: ["left", "right"] },
  );
  expect(feedback.validate().map((i) => i.code)).toEqual(["feedback"]);
});

it("validates custom correction matrices and follows drawing buffer resizes", () => {
  const left = eye(),
    right = eye(),
    drawingBuffer = { height: 8 };
  const pass = createParallaxBarrierPass({ left, right, drawingBuffer });
  validateEffectRenderPass(pass);
  if (pass.effect.kind !== "graph")
    throw new Error("Missing stereo screen graph");
  expect(pass.effect.uniforms?.outputHeight).toBe(8);
  drawingBuffer.height = 5;
  expect(pass.effect.uniforms?.outputHeight).toBe(5);
  expect(() =>
    validateEffectRenderPass(
      createAnaglyphPass({ left, right, colorMatrixLeft: [1] }),
    ),
  ).toThrow(/9 components/);
  validateEffectRenderPass(
    createAnaglyphPass({
      left,
      right,
      colorMatrixRight: Array<number>(9).fill(1),
    }),
  );
});
