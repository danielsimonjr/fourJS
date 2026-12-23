import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderColorAttachmentIndex,
} from "@fourjs/materials";
import {
  RenderTarget,
  effectColorAttachments,
  validateEffectRenderPass,
} from "@fourjs/render";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const colors = {
  output: [1, 0, 0.25, 1],
  normal: [0, 0.5, 0.125, 1],
  tag: [0.125, 0.75, 1, 1],
  velocity: [0.5, 0.25, 0.125, 0.25],
};

// r187 resolves member positions by texture name. Both the node declaration
// order and the native binding object below differ from the shader layout.
// The recorded fragment shaders come from MRTNode.merge when named and from
// OutputStructNode otherwise.
function native(labels) {
  const b = new ShaderGraphBuilder("screen");
  // Allocate in reverse order so expression IDs cannot act as locations.
  const values = Object.fromEntries(
    labels.toReversed().map((name) => [name, b.constant(colors[name])]),
  );
  b.output.color = values.output;
  b.output.attachments = { normal: b.constant([0, 0, 0, 0]) };
  const original = b.output.attachments;
  b.output.attachments = {
    ...original,
    ...Object.fromEntries(labels.slice(1).map((name) => [name, values[name]])),
  };
  expect(original.normal).not.toBe(b.output.attachments.normal);
  const graph = b.graph();
  const source = new RenderTarget({ width: 8, height: 8 });
  const targets = labels.map(
    (_, i) =>
      new RenderTarget({
        width: 8,
        height: 8,
        format: i % 2 ? "rgba16float" : "rgba8",
      }),
  );
  const pass = {
    kind: "effect",
    source: source.colorTexture,
    target: targets[0],
    attachments: Object.fromEntries(
      labels
        .slice(1)
        .map((name, i) => [name, targets[i + 1]])
        .reverse(),
    ),
    effect: { kind: "graph", graph },
  };
  validateEffectRenderPass(pass);
  return { graph, pass, targets, source };
}

// Resolve each location through its emitted variable assignment. Comparing
// declarations alone would miss a shader that swaps two attachment values.
function compareStages(gpu, ref, graph, labels) {
  const native = gpu
    ? emitShaderGraphWgsl(graph).code
    : emitShaderGraphGlsl(graph).fragment;
  const compact = (source) =>
    source
      .replaceAll(/\bvec4f\b/g, "vec4")
      .replaceAll("vec4<f32>", "vec4")
      .replaceAll(/\s/g, "");
  const left = compact(ref),
    right = compact(native);
  const ids = [graph.color, ...Object.values(graph.attachments)];
  if (gpu)
    expect(right).toContain(
      "returnFragmentOutputs(" + ids.map((id) => "n" + id).join(",") + ");",
    );
  for (const [i, id] of ids.entries()) {
    const out = i === 0 ? "fragColor" : "fragExtra" + (i - 1);
    expect(left).toContain(
      gpu
        ? "@location(" + i + ")m" + i + ":vec4"
        : "layout(location=" + i + ")outvec4m" + i + ";",
    );
    expect(right).toContain(
      gpu
        ? "@location(" + i + ")color" + i + ":vec4"
        : "layout(location=" + i + ")outvec4" + out + ";",
    );
    if (!gpu) expect(right).toContain(out + "=n" + id + ";");
    const read = (shader, name) =>
      shader
        .split(name + "=vec4(")[1]
        .split(")")[0]
        .split(",")
        .map(Number);
    const expected = read(left, "m" + i);
    expect(expected).toEqual(colors[labels[i]]);
    expect(read(right, "n" + id + (gpu ? ":vec4" : ""))).toEqual(expected);
  }
}

it.each([true, false])(
  "matches r187 positional and merged named outputs from two to four attachments (WGSL %s)",
  (gpu) => {
    for (const labels of [
      ["output", "normal"],
      ["output", "normal", "velocity"],
      ["output", "normal", "tag", "velocity"],
    ]) {
      for (const named of [false, true]) {
        const shader = reference(
          [
            gpu ? "WGSL" : "GLSL",
            named ? "named" : "positional",
            ...labels,
          ].join(" "),
        );
        const { graph, pass, targets, source } = native(labels);
        try {
          const bound = [pass.target, ...effectColorAttachments(pass)];
          for (const [i, label] of labels.entries()) {
            const index = shaderColorAttachmentIndex(graph, label);
            expect(index).toBe(i);
            expect(bound[index]).toBe(targets[i]);
            expect(bound[index].format).toBe(i % 2 ? "rgba16float" : "rgba8");
          }
          // r187 getTextureIndex also reports -1.
          expect(shaderColorAttachmentIndex(graph, "missing")).toBe(-1);
          compareStages(gpu, shader, graph, labels);
        } finally {
          for (const t of [...targets, source]) t.dispose();
        }
      }
    }
  },
);
