import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderColorAttachmentIndex,
  type ShaderGraph,
} from "@fourjs/materials";
import {
  RenderGraph,
  RenderTarget,
  effectColorAttachments,
  effectAttachmentFeedback,
  validateEffectRenderPass,
  COPY_EFFECT,
  type EffectRenderPass,
} from "../src/index.js";

it("checks graph attachment names, source types, counts, access reachability and target bindings", () => {
  const b = new ShaderGraphBuilder("screen"),
    other = new ShaderGraphBuilder("screen");
  b.output.color = b.vec4(0, 0, 0, 1);
  const color = b.vec4(b.uniform("onlyInExtra", "float"), 0, 0, 1);
  expect(() => {
    b.output.attachments = { bad: other.vec4(0, 0, 0, 0) };
  }).toThrow(/builder/);
  for (const fields of [
    { bad: b.constant(0) },
    { output: color },
    { "a-b": color },
    { a: color, b: color, c: color, d: color },
    {},
  ]) {
    b.output.attachments = fields as Record<string, typeof color>;
    expect(() => b.graph()).toThrow();
  }
  b.output.attachments = undefined;
  expect(b.graph().attachments).toBeUndefined();
  b.output.attachments = { tag: color, normal: color };
  const graph = b.graph();
  const surface = new ShaderGraphBuilder("surface");
  surface.output.color = surface.vec4(0, 1, 0, 1);
  surface.output.attachments = { color: surface.output.color };
  expect(() => surface.graph()).toThrow(/screen graph/);
  const serialized: unknown = JSON.parse(JSON.stringify(graph));
  expect(serialized).toMatchObject({ attachments: graph.attachments });
  expect(shaderColorAttachmentIndex(graph, "normal")).toBe(2);
  expect(shaderColorAttachmentIndex(graph, "output")).toBe(0);
  expect(shaderColorAttachmentIndex(graph, "other")).toBe(-1);
  const a = new RenderTarget({ width: 2, height: 1 }),
    bTarget = new RenderTarget({ width: 2, height: 1 }),
    c = new RenderTarget({ width: 2, height: 1 }),
    source = new RenderTarget({ width: 2, height: 1 });
  const pass: EffectRenderPass = {
    kind: "effect",
    source: source.colorTexture,
    target: a,
    attachments: { normal: c, tag: bTarget },
    effect: { kind: "graph", graph, uniforms: { onlyInExtra: [0.5] } },
  };
  expect(effectColorAttachments(pass)).toEqual([bTarget, c]);
  expect(effectAttachmentFeedback(pass, [bTarget, c])).toBe(false);
  expect(effectAttachmentFeedback(pass, [source])).toBe(true);
  expect(
    effectAttachmentFeedback(
      {
        ...pass,
        effect: {
          kind: "graph",
          graph,
          textures: { external: c.colorTexture },
        },
      },
      [c],
    ),
  ).toBe(true);
  expect(() => validateEffectRenderPass(pass)).not.toThrow();
  for (const changes of [
    { attachments: { tag: bTarget } },
    { attachments: { wrong: c, tag: bTarget } },
    { target: null },
    { attachments: { tag: c, normal: c } },
    { effect: COPY_EFFECT },
    { attachments: undefined },
  ])
    expect(() =>
      validateEffectRenderPass({ ...pass, ...changes } as EffectRenderPass),
    ).toThrow();
  // A hand-authored graph can only declare vec4 outputs from its own node table.
  const malformed = { ...graph, attachments: { invalid: 999 } } as ShaderGraph;
  expect(() =>
    validateEffectRenderPass({
      ...pass,
      effect: { kind: "graph", graph: malformed },
      attachments: { invalid: bTarget },
    }),
  ).toThrow();
  const schedule = new RenderGraph();
  schedule.addPass("writer", pass);
  schedule.addPass("consumer", {
    kind: "effect",
    source: c.colorTexture,
    target: source,
    effect: COPY_EFFECT,
  });
  expect(schedule.validate().filter((row) => row.target === c)).toEqual([]);
  expect(schedule.usagePlan()[0].additionalWrites).toEqual([c.id, bTarget.id]);
  expect(schedule.usageTransitions()).toContainEqual({
    pass: "consumer",
    target: c.id,
    from: "attachment",
    to: "texture",
  });
  const inverted = new RenderGraph();
  inverted
    .addPass("consumer", {
      kind: "effect",
      source: c.colorTexture,
      target: source,
      effect: COPY_EFFECT,
    })
    .addPass("writer", pass);
  expect(inverted.validate()).toContainEqual(
    expect.objectContaining({ code: "order", target: c }),
  );
  const feedback = new RenderGraph().addPass("loop", {
    ...pass,
    source: c.colorTexture,
  });
  expect(feedback.validate()).toContainEqual(
    expect.objectContaining({ code: "feedback", target: c }),
  );
});
