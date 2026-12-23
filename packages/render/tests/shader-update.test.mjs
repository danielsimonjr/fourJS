import { expect, it, vi } from "vitest";
import { ShaderEventNode } from "@fourjs/materials";
import {
  beginShaderDrawUpdates,
  scheduleShaderUpdate,
  setShaderDrawHooks,
  withShaderFrame,
  shaderFrameNumber,
} from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const view = { camera: { projectionDepthRange: "zero-to-one" } };
const phases = [
  ["beforeObject", "updateBefore"],
  ["object", "update"],
  ["afterObject", "updateAfter"],
];
function draw(scope, material, id = "one") {
  scope.beforeDraw({ material, id, worldMatrix: {} }, view, 0)?.();
}

it("matches recorded r187 NodeFrame time, delta and all NodeUpdateType phases across two materials", () => {
  let now = 1000;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    for (const frequency of ["none", "frame", "render", "object"]) {
      const renderer = {},
        scene = {},
        materials = [{}, {}];
      const actual = [],
        hooks = {};
      // Update method, object, time and delta of every r187 NodeFrame callback.
      const expected = reference(`${frequency} callbacks`);
      let n = 0;
      for (const [key, method] of phases) {
        hooks[key] = scheduleShaderUpdate(frequency, (draw, t) => {
          expect(draw.renderer).toBe(renderer);
          expect(draw.scene).toBe(scene);
          expect(t.renderId).toBe(draw.frameId);
          actual.push([method, draw.objectId, t.time, t.deltaTime]);
        });
      }
      for (const material of materials) setShaderDrawHooks(material, hooks);
      for (const step of [0, 125, 250]) {
        now += step;
        withShaderFrame(renderer, () => {
          for (let pass = 0; pass < 2; pass++) {
            const render = beginShaderDrawUpdates(renderer, scene);
            for (const i of [0, 1, 0]) draw(render, materials[i], String(++n));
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

it("runs r187 EventNode callbacks in the same draw phase and at the same frequency", () => {
  for (const event of [
    "frame",
    "material",
    "object",
    "beforeFrame",
    "beforeMaterial",
    "beforeObject",
    "afterObject",
  ]) {
    const actual = [];
    // Update types and called objects of an r187 EventNode for this event.
    const { types, objects } = reference(`${event} event`);
    const native = new ShaderEventNode(event, (draw) =>
      actual.push(draw.objectId),
    );
    const renderer = {},
      scene = {},
      material = {};
    expect([
      native.updateBeforeType,
      native.updateType,
      native.updateAfterType,
    ]).toEqual(types);
    setShaderDrawHooks(material, {
      beforeObject: scheduleShaderUpdate(native.updateBeforeType, (ctx) =>
        native.updateBefore(ctx),
      ),
      object: scheduleShaderUpdate(native.updateType, (ctx) =>
        native.update(ctx),
      ),
      afterObject: scheduleShaderUpdate(native.updateAfterType, (ctx) =>
        native.updateAfter(ctx),
      ),
    });
    let id = 0;
    for (let i = 0; i < 2; i++) {
      withShaderFrame(renderer, () => {
        for (let pass = 0; pass < 2; pass++) {
          const scope = beginShaderDrawUpdates(renderer, scene);
          for (let drawIndex = 0; drawIndex < 3; drawIndex++)
            draw(scope, material, String(++id));
        }
      });
    }
    expect(actual, event).toEqual(objects);
    expect(objects.length).toBeGreaterThan(0);
    setShaderDrawHooks(material, null);
  }
});

it("shares dynamic references across callbacks and keeps update phases independent", () => {
  const renderer = {},
    scene = {},
    materials = [{}, {}];
  // Node index, phase and object of every r187 callback whose onReference
  // returns the drawn material.
  const expected = reference("callbacks shared by material");
  const actual = [];
  const drawnMaterial = (ctx) => ctx.item.material;
  const callbacks = ["before", "update", "after"].map((phase) =>
    [0, 1].map((index) =>
      scheduleShaderUpdate(
        phase === "before" ? "render" : "frame",
        (draw) => actual.push([index, phase, draw.objectId]),
        { phase, reference: drawnMaterial },
      ),
    ),
  );
  for (const material of materials)
    setShaderDrawHooks(
      material,
      Object.fromEntries(
        phases.map(([name], i) => [
          name,
          (draw) => callbacks[i].forEach((run) => run(draw)),
        ]),
      ),
    );
  let id = 0;
  for (let i = 0; i < 2; i++) {
    withShaderFrame(renderer, () => {
      for (let pass = 0; pass < 2; pass++) {
        const scope = beginShaderDrawUpdates(renderer, scene);
        for (const index of [0, 1, 0])
          draw(scope, materials[index], String(++id));
      }
    });
  }
  expect(expected).toHaveLength(16);
  expect(actual).toEqual(expected);
  expect(() =>
    scheduleShaderUpdate("frame", () => {}, {
      phase: "invalid",
      reference: drawnMaterial,
    }),
  ).toThrow(/phase/);
  for (const material of materials) setShaderDrawHooks(material, null);
});

it("passes the active frame through each concrete event callback unchanged", () => {
  // r187 EventNode hands its callback the frame of all three phases as well.
  const actual = [];
  const native = new ShaderEventNode("object", (frame) => actual.push(frame));
  const before = {},
    drawFrame = {},
    after = {};
  native.updateBefore(before);
  native.update(drawFrame);
  native.updateAfter(after);
  expect(actual).toHaveLength(3);
  [before, drawFrame, after].forEach((frame, index) =>
    expect(actual[index]).toBe(frame),
  );
});
