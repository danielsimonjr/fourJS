import { Group } from "@fourjs/scene";
import { Vector3 } from "@fourjs/math";
import { bindCapability, PluginHost } from "@fourjs/core";
import {
  SIMULATION_SYSTEMS,
  SystemRegistry,
  createTimeState,
} from "@fourjs/motion";
import { expect, it } from "vitest";
import { SpatialAudioPlugin } from "../src/scene-audio.js";

function pose() {
  const param = () => ({ value: 0 });
  return {
    positionX: param(),
    positionY: param(),
    positionZ: param(),
    orientationX: param(),
    orientationY: param(),
    orientationZ: param(),
    forwardX: param(),
    forwardY: param(),
    forwardZ: param(),
    upX: param(),
    upY: param(),
    upZ: param(),
  };
}

it("resolves parented listener and panner positions and normalized directions", () => {
  const listener = pose(),
    panner = pose();
  const camera = new Group(),
    source = new Group(),
    parent = new Group();
  parent.add(camera, source);
  parent.transform.position.set(2, 0, 3);
  parent.transform.scale.set(2, 3, 4);
  source.transform.position.set(1, 0, 0);
  camera.transform.rotation.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 4);
  const plugin = new SpatialAudioPlugin(camera, listener);
  plugin.attach(source, panner);
  plugin.update();
  expect(panner.positionX.value).toBe(4);
  expect(listener.positionZ.value).toBe(3);
  expect(panner.orientationZ.value).toBe(-1);
  expect(
    Math.hypot(listener.forwardY.value, listener.forwardZ.value),
  ).toBeCloseTo(1);
  expect(
    listener.forwardY.value * listener.upY.value +
      listener.forwardZ.value * listener.upZ.value,
  ).toBeCloseTo(0);
  expect(plugin.detach(panner)).toBe(true);
  source.transform.position.x = 5;
  plugin.update();
  expect(panner.positionX.value).toBe(4);
});

it("handles zero-scale axes and releases bindings on plugin uninstall", async () => {
  const camera = new Group(),
    listener = pose(),
    panner = pose();
  camera.transform.scale.set(0, 0, 0);
  const plugin = new SpatialAudioPlugin(camera, listener);
  const registry = new SystemRegistry();
  const host = new PluginHost([bindCapability(SIMULATION_SYSTEMS, registry)]);
  host.add(plugin);
  plugin.attach(camera, panner);
  await host.install();
  expect(listener.forwardZ.value).toBe(-1);
  expect(listener.upY.value).toBe(1);
  expect(panner.orientationZ.value).toBe(-1);
  host.uninstall(plugin.name);
  expect(plugin.detach(panner)).toBe(false);
});

it("configures, binds and releases a connected scene panner", () => {
  const camera = new Group();
  const plugin = new SpatialAudioPlugin(camera, pose());
  const targets = new Set<object>();
  const panner = {
    ...pose(),
    cone: 0,
    connect(d: object) {
      targets.add(d);
    },
    disconnect(d: object) {
      expect(targets.delete(d)).toBe(true);
    },
  };
  const destination = {
    context: {
      createPanner() {
        return panner;
      },
    },
  };
  const source = plugin.createPanner(camera, destination, (p) => {
    p.cone = 45;
  });
  expect(targets.has(destination)).toBe(true);
  expect(source.panner.cone).toBe(45);
  expect(source.panner.orientationZ.value).toBe(-1);
  source.dispose();
  source.dispose();
  expect(plugin.detach(panner)).toBe(false);
  expect(targets.size).toBe(0);
});

it("selects each attached emitter's forward axis independently", () => {
  const node = new Group();
  const positive = pose(),
    negative = pose();
  const spatial = new SpatialAudioPlugin(node, pose());
  spatial.attach(node, positive, "positive-z");
  spatial.attach(node, negative);
  node.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  spatial.update();
  expect(positive.orientationX.value).toBeCloseTo(1);
  expect(negative.orientationX.value).toBeCloseTo(-1);
  spatial.attach(node, positive, "negative-z");
  spatial.update();
  expect(positive.orientationX.value).toBeCloseTo(-1);
});

it("schedules all listener and source coordinates on the audio clock", async () => {
  const deadlines: number[] = [];
  const make = () => {
    const target = pose();
    for (const param of Object.values(target)) {
      Object.assign(param, {
        linearRampToValueAtTime(_value: number, end: number) {
          deadlines.push(end);
        },
      });
    }
    return target;
  };
  const node = new Group(),
    clock = { currentTime: 2 };
  const spatial = new SpatialAudioPlugin(node, make(), clock);
  spatial.attach(node, make());
  const registry = new SystemRegistry();
  const host = new PluginHost([bindCapability(SIMULATION_SYSTEMS, registry)]);
  host.add(spatial);
  await host.install();
  expect(deadlines.splice(0)).toEqual(Array(15).fill(2));
  clock.currentTime = 3;
  registry.runFixedStep(createTimeState({ fixedDeltaTime: 0.125 }));
  expect(deadlines.splice(0)).toEqual(Array(15).fill(3.125));
  for (const time of [-1, Infinity, NaN])
    expect(() => spatial.update(time)).toThrow(RangeError);
  expect(deadlines).toHaveLength(0);
  host.uninstall(spatial.name);
});

it("waits for host resume and skips frozen or closed audio clocks", async () => {
  const clock = { state: "suspended", currentTime: 2 };
  const node = new Group();
  const listener = pose();
  const deadlines: number[] = [];
  Object.assign(listener.positionX, {
    linearRampToValueAtTime(value: number, end: number) {
      deadlines.push(value, end);
    },
  });
  const spatial = new SpatialAudioPlugin(node, listener, clock);
  const registry = new SystemRegistry();
  const host = new PluginHost([bindCapability(SIMULATION_SYSTEMS, registry)]);
  host.add(spatial);
  await host.install();
  const tick = () =>
    registry.runFixedStep(createTimeState({ fixedDeltaTime: 0.125 }));
  tick();
  expect(deadlines).toEqual([]);
  clock.state = "running";
  node.position.x = 3;
  tick();
  clock.state = "interrupted";
  tick();
  clock.state = "closed";
  tick();
  expect(deadlines).toEqual([3, 2.125]);
  host.uninstall(spatial.name);
});

it("disconnects a failed initial panner write without retaining the binding", () => {
  const node = new Group(),
    spatial = new SpatialAudioPlugin(node, pose());
  let connected = false;
  const panner = {
    ...pose(),
    connect() {
      connected = true;
    },
    disconnect() {
      connected = false;
    },
  };
  Object.defineProperty(panner.positionX, "value", {
    set() {
      throw new Error("detached context");
    },
  });
  expect(() =>
    spatial.createPanner(node, { context: { createPanner: () => panner } }),
  ).toThrow("detached context");
  expect(connected).toBe(false);
  expect(spatial.detach(panner)).toBe(false);
  spatial.update();
});

it("predicts distance-only gain with clamped ranges and rejects invalid input", () => {
  const options = {
    distanceModel: "linear" as const,
    refDistance: 1,
    maxDistance: 5,
    rolloffFactor: 1,
  };
  expect(
    [0, 1, 3, 5, 6].map((d) => SpatialAudioPlugin.distanceGain(d, options)),
  ).toEqual([1, 1, 0.5, 0, 0]);
  expect(
    SpatialAudioPlugin.distanceGain(2, { ...options, maxDistance: 1 }),
  ).toBe(0);
  expect(
    SpatialAudioPlugin.distanceGain(4, {
      ...options,
      distanceModel: "inverse",
    }),
  ).toBe(0.25);
  expect(
    SpatialAudioPlugin.distanceGain(4, {
      ...options,
      distanceModel: "exponential",
      rolloffFactor: 2,
    }),
  ).toBe(1 / 16);
  expect(
    SpatialAudioPlugin.distanceGain(0, {
      ...options,
      distanceModel: "inverse",
      refDistance: 0,
    }),
  ).toBe(0);
  for (const d of [NaN, Infinity, -1])
    expect(() => SpatialAudioPlugin.distanceGain(d, options)).toThrow(
      RangeError,
    );
  expect(() =>
    SpatialAudioPlugin.distanceGain(2, {
      ...options,
      distanceModel: "invalid" as "linear",
    }),
  ).toThrow(RangeError);
});

it("retains offline scheduling before rendering starts", async () => {
  const clock = { currentTime: 0, state: "suspended", startRendering() {} };
  const node = new Group(),
    listener = pose();
  node.position.x = 4;
  const spatial = new SpatialAudioPlugin(node, listener, clock);
  const registry = new SystemRegistry();
  const host = new PluginHost([bindCapability(SIMULATION_SYSTEMS, registry)]);
  host.add(spatial);
  await host.install();
  expect(listener.positionX.value).toBe(4);
  host.uninstall(spatial.name);
});

it("keeps the last pose when a world transform overflows instead of stopping the frame", () => {
  // Web Audio parameters refuse non-finite values with a TypeError.
  const strict = () => {
    let stored = 0;
    return {
      get value() {
        return stored;
      },
      set value(next: number) {
        if (!Number.isFinite(next))
          throw new TypeError("The provided float value is non-finite.");
        stored = next;
      },
    };
  };
  const params = () =>
    Object.fromEntries(
      Object.keys(pose()).map((key) => [key, strict()]),
    ) as ReturnType<typeof pose>;
  const listener = params(),
    panner = params();
  const camera = new Group(),
    outer = new Group(),
    source = new Group();
  outer.add(source);
  source.transform.position.set(1, 2, 3);
  const audio = new SpatialAudioPlugin(camera, listener);
  audio.attach(source, panner);
  expect(panner.positionX.value).toBe(1);
  // Two finite scales whose product leaves the double range.
  outer.transform.scale.set(1e200, 1e200, 1e200);
  source.transform.scale.set(1e200, 1e200, 1e200);
  source.transform.position.set(1e200, 0, 0);
  expect(() => audio.update()).not.toThrow();
  expect(panner.positionX.value).toBe(1);
  expect(panner.positionY.value).toBe(0);
});
