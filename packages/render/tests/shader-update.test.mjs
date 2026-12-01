import { expect, it, vi } from "vitest";
import { NodeFrame, Node, NodeUpdateType } from "three/webgpu";
import {
  beginShaderDrawUpdates,
  scheduleShaderUpdate,
  setShaderDrawHooks,
  withShaderFrame,
  shaderFrameNumber,
} from "../src/index.js";

const view = { camera: { projectionDepthRange: "zero-to-one" } };
const phases = [
  ["beforeObject", "updateBeforeNode", "updateBefore"],
  ["object", "updateNode", "update"],
  ["afterObject", "updateAfterNode", "updateAfter"],
];
function draw(scope, material, id = "one") {
  scope.beforeDraw({ material, id, worldMatrix: {} }, view, 0)?.();
}

it("matches r187 NodeFrame time, delta and all NodeUpdateType phases across two materials", () => {
  let now = 1000;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    for (const frequency of Object.values(NodeUpdateType)) {
      const renderer = {},
        scene = {},
        materials = [{}, {}],
        frame = new NodeFrame(),
        node = new Node();
      const actual = [],
        expected = [],
        hooks = {};
      let n = 0;
      for (const [key, , method] of phases) {
        hooks[key] = scheduleShaderUpdate(frequency, (draw, t) => {
          expect(draw.renderer).toBe(renderer);
          expect(draw.scene).toBe(scene);
          expect(t.renderId).toBe(draw.frameId);
          actual.push([method, draw.objectId, t.time, t.deltaTime]);
        });
        node[method + "Type"] = frequency;
        node[method] = (frame) =>
          expected.push([method, frame.object, frame.time, frame.deltaTime]);
      }
      for (const material of materials) setShaderDrawHooks(material, hooks);
      for (const step of [0, 125, 250]) {
        now += step;
        frame.update();
        withShaderFrame(renderer, () => {
          for (let pass = 0; pass < 2; pass++) {
            frame.renderId++;
            const render = beginShaderDrawUpdates(renderer, scene);
            for (const i of [0, 1, 0]) {
              frame.object = String(++n);
              draw(render, materials[i], frame.object);
              for (const [, method] of phases) frame[method](node);
            }
          }
        });
      }
      expect(actual).toEqual(expected);
      expect(actual).toHaveLength(
        { none: 0, frame: 9, render: 18, object: 54 }[frequency],
      );
    }
  } finally {
    clock.mockRestore();
  }
});

it("keeps reservations across recursive draws and releases a skipped, failed or unsubmitted update", () => {
  const renderer = {},
    scene = {},
    material = {},
    log = [];
  let outer,
    inner,
    retry = true;
  const render = scheduleShaderUpdate("render", ({ objectId }) => {
    log.push("before " + objectId);
    if (objectId === "outer") {
      inner = beginShaderDrawUpdates(renderer, scene);
      draw(inner, material, "inner");
      draw(outer, material, "reentered");
    }
  });
  const after = scheduleShaderUpdate("frame", ({ objectId }) => {
    log.push("after " + objectId);
    if (objectId === "inner") return false;
    if (retry) {
      retry = false;
      throw new Error("interrupted");
    }
  });
  setShaderDrawHooks(material, { beforeObject: render, afterObject: after });
  expect(() =>
    withShaderFrame(renderer, () => {
      outer = beginShaderDrawUpdates(renderer, scene);
      draw(outer, material, "outer");
    }),
  ).toThrow("interrupted");
  expect(log).toEqual([
    "before outer",
    "before inner",
    "after inner",
    "after reentered",
  ]);
  withShaderFrame(renderer, () => {
    const fresh = beginShaderDrawUpdates(renderer, scene);
    // The backend may skip a draw after its bindings have been prepared.
    fresh.beforeDraw({ material, id: "unsubmitted", worldMatrix: {} }, view, 0);
    draw(fresh, material, "retry");
    draw(fresh, material, "deduplicated");
  });
  expect(log.slice(4)).toEqual(["before unsubmitted", "after retry"]);
  expect(() => scheduleShaderUpdate("bad", () => {})).toThrow(RangeError);
  expect(() => render({ renderer })).toThrow(/active renderer draw/);
});

it("restores the outer unscoped timing and render reservation after nested rendering", () => {
  const renderer = {},
    scene = {},
    m = {},
    seen = [];
  const update = scheduleShaderUpdate("render", (context, t) => {
    seen.push([context.objectId, t]);
    if (context.objectId === "outer")
      draw(beginShaderDrawUpdates(renderer, scene), m, "inner");
  });
  const observe = scheduleShaderUpdate("object", (ctx, t) => {
    seen.push([ctx.objectId, t]);
  });
  setShaderDrawHooks(m, { beforeObject: update, afterObject: observe });
  const scope = beginShaderDrawUpdates(renderer, scene);
  draw(scope, m, "outer");
  draw(scope, m, "resumed");
  expect(seen.map((row) => row[0])).toEqual([
    "outer",
    "inner",
    "inner",
    "outer",
    "resumed",
  ]);
  expect(seen[0][1]).toBe(seen[3][1]);
  expect(seen[0][1]).toBe(seen[4][1]);
  expect(seen[1][1].frameId).not.toBe(seen[0][1].frameId);
  expect(seen[0][1].frameId).toBe(seen[0][1].renderId);
});

it("retries declined and throwing callbacks inside the same render and animation frame", () => {
  for (const frequency of ["render", "frame"]) {
    const renderer = {},
      material = {};
    let attempts = 0;
    setShaderDrawHooks(material, {
      beforeObject: scheduleShaderUpdate(frequency, () => {
        attempts++;
        if (attempts === 1) return false;
        if (attempts === 2) throw new Error("retry this draw");
      }),
    });
    withShaderFrame(renderer, () => {
      const render = beginShaderDrawUpdates(renderer, {});
      draw(render, material);
      expect(() => draw(render, material)).toThrow("retry this draw");
      draw(render, material);
      draw(render, material);
      expect(attempts).toBe(3);
    });
  }
});

it("retains the renderer-local frame ordinal across passes, skipped draws and nested renders", () => {
  const a = {},
    b = {},
    m = {},
    observed = [];
  expect(shaderFrameNumber(a)).toBe(0);
  const submit = (renderer, id) =>
    draw(beginShaderDrawUpdates(renderer, {}), m, id);
  setShaderDrawHooks(m, {
    object(context) {
      if (context.objectId === "outer") submit(a, "nested");
      observed.push([context.objectId, context.frameNumber]);
    },
  });
  withShaderFrame(a, () => {});
  withShaderFrame(a, () => {
    submit(a, "pass 1");
    withShaderFrame(a, () => submit(a, "pass 2"));
    submit(b, "other");
  });
  submit(a, "outer");
  expect(observed).toEqual([
    ["pass 1", 2],
    ["pass 2", 2],
    ["other", 1],
    ["nested", 4],
    ["outer", 3],
  ]);
  expect(shaderFrameNumber(a)).toBe(4);
  expect(shaderFrameNumber(b)).toBe(1);
});
