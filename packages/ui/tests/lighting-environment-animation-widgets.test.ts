import { describe, expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import {
  AnimationClipPlayerWidget,
  EnvironmentMapWidget,
  LIGHT_RIG_PRESETS,
  LightRigWidget,
  kelvinToLinearRgb,
} from "../src/index.js";

describe("@fourjs/ui LightRigWidget", () => {
  it("converts Kelvin to linear RGB, manages lights/solo/presets, and validates JSON", () => {
    const warm = kelvinToLinearRgb(2700);
    const neutral = kelvinToLinearRgb(6500);
    const cool = kelvinToLinearRgb(10000);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(cool[2]).toBeGreaterThan(cool[0]);
    expect(neutral[0]).toBeGreaterThan(0.8);
    expect(neutral[1]).toBeGreaterThan(0.8);
    expect(neutral[2]).toBeGreaterThan(0.8);
    expect(kelvinToLinearRgb(1500)[2]).toBe(0);

    const reasons: string[] = [];
    const widget = new LightRigWidget({
      lights: LIGHT_RIG_PRESETS.threePoint,
      onChange: (e) => reasons.push(e.reason),
    });

    expect(widget.lights.length).toBe(3);
    expect(widget.soloLightId).toBeNull();
    expect(widget.effectiveLights().length).toBe(3);

    widget.setSolo("key");
    expect(widget.soloLightId).toBe("key");
    expect(widget.effectiveLights().map((l) => l.id)).toEqual(["key"]);
    widget.setSolo("key"); // no-op
    widget.setSolo(null);
    expect(widget.effectiveLights().length).toBe(3);

    widget.updateLight("fill", {
      intensity: 1.8,
      castShadow: true,
      enabled: false,
      kelvin: 4000,
    });
    const fill = widget.getLight("fill");
    expect(fill?.intensity).toBe(1.8);
    expect(fill?.castShadow).toBe(true);
    expect(fill?.enabled).toBe(false);
    expect(widget.effectiveLights().length).toBe(2);
    expect(widget.updateLight("missing", { intensity: 1 })).toBe(false);

    widget.addLight({
      id: "accent",
      name: "Accent Spot",
      kind: "spot",
      intensity: 2.5,
      color: [0.2, 0.7, 1],
      position: [0, 3, 2],
    });
    expect(widget.lights.length).toBe(4);
    expect(() =>
      widget.addLight({ id: "  ", name: "Bad", kind: "point" }),
    ).toThrow();

    const json = widget.toJson();
    widget.applyPreset("outdoorSun");
    expect(widget.lights.length).toBe(LIGHT_RIG_PRESETS.outdoorSun.length);

    const imported = widget.fromJson(json);
    expect(imported).toBe(4);
    expect(widget.getLight("accent")?.kind).toBe("spot");

    widget.setSolo("accent");
    expect(widget.removeLight("accent")).toBe(true);
    expect(widget.soloLightId).toBeNull();
    expect(widget.removeLight("accent")).toBe(false);

    expect(() => widget.fromJson("{bad")).toThrow();
    expect(() => widget.fromJson("{}")).toThrow();
    expect(() => widget.fromJson("[null]")).toThrow();
    expect(() =>
      widget.fromJson(JSON.stringify([{ id: "", kind: "point" }])),
    ).toThrow();

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
    expect(reasons).toContain("preset");
    expect(reasons).toContain("solo");
  });
});

describe("@fourjs/ui LightRigWidget import validation", () => {
  const good = { id: "a", kind: "point" };
  it.each([
    ["name", [{ ...good, name: 3 }]],
    ["enabled", [{ ...good, enabled: "no" }]],
    ["intensity", [{ ...good, intensity: "5" }]],
    ["color", [{ ...good, color: [1, 0] }]],
    ["castShadow", [{ ...good, castShadow: 1 }]],
    ["position", [{ ...good, position: [0, null, 0] }]],
    ["Duplicate", [good, { ...good, id: " a " }]],
  ])("rejects a bad %s and keeps the current rig", (message, payload) => {
    const widget = new LightRigWidget({
      lights: [{ id: "key", name: "Key", kind: "spot" }],
    });
    const before = widget.toJson();
    expect(() => widget.fromJson(JSON.stringify(payload))).toThrow(message);
    expect(widget.toJson()).toBe(before);
  });

  it("applies defaults to absent fields", () => {
    const widget = new LightRigWidget();
    expect(widget.fromJson(JSON.stringify([good]))).toBe(1);
    expect(widget.getLight("a")).toEqual({
      id: "a",
      name: "a",
      kind: "point",
      enabled: true,
      intensity: 1,
      color: [1, 1, 1],
      castShadow: false,
      position: [0, 4, 0],
    });
  });
});

describe("@fourjs/ui AnimationClipPlayerWidget edge cases", () => {
  const player = (
    duration: number,
    loopMode: "once" | "repeat" | "pingpong",
    speed = 1,
  ) => {
    const widget = new AnimationClipPlayerWidget({
      clips: [{ id: "clip", name: "Clip", duration }],
      loopMode,
      speed,
    });
    widget.play();
    return widget;
  };

  it("reflects a ping-pong step much longer than the clip", () => {
    const widget = player(1, "pingpong");
    widget.step(1000.25);
    expect(widget.time).toBeCloseTo(0.25, 6);
    widget.step(1); // forward to 1.25, which reflects to 0.75
    expect(widget.time).toBeCloseTo(0.75, 6);
    widget.step(0.5); // still moving backward
    expect(widget.time).toBeCloseTo(0.25, 6);
  });

  it("reflects reverse ping-pong playback at zero", () => {
    const widget = player(1, "pingpong", -1);
    widget.seek(0.25);
    widget.step(0.5);
    expect(widget.time).toBeCloseTo(0.25, 6);
    widget.step(0.5);
    expect(widget.time).toBeCloseTo(0.75, 6);
  });

  it("does not complete a one-shot clip while the speed is zero", () => {
    const widget = player(2, "once", 0);
    widget.step(0.5);
    expect(widget.playing).toBe(true);
    expect(widget.time).toBe(0);
  });

  it("keeps the playhead inside a clip that is replaced by a shorter one", () => {
    const widget = player(4, "once");
    widget.seek(3);
    widget.addClip({ id: "clip", name: "Clip", duration: 1 });
    expect(widget.time).toBe(1);
  });

  it("finishes a ping-pong step when rounding hides the clip length", () => {
    const widget = player(1e-9, "pingpong");
    widget.step(1e9);
    expect(widget.time).toBeGreaterThanOrEqual(0);
    expect(widget.time).toBeLessThanOrEqual(1e-9);
  });
});

describe("@fourjs/ui EnvironmentMapWidget", () => {
  it("controls IBL source, exposure, 3-axis rotation, fog, and reset", () => {
    const reasons: string[] = [];
    const widget = new EnvironmentMapWidget({
      onChange: (e) => reasons.push(e.reason),
    });

    expect(widget.source).toBe("room");
    expect(widget.exposureEv).toBe(0);
    expect(widget.exposureGain).toBe(1);
    expect(widget.intensity).toBe(1);
    expect(widget.backgroundBlurriness).toBe(0);
    expect(widget.rotationRad).toEqual([0, 0, 0]);
    expect(widget.fog.mode).toBe("none");

    widget.setSource("equirect", "studio.hdr");
    expect(widget.source).toBe("equirect");
    expect(widget.assetUrl).toBe("studio.hdr");

    widget.setExposureEv(2);
    widget.setExposureEv(2); // no-op
    expect(widget.exposureGain).toBeCloseTo(4, 6);

    widget.setIntensity(1.5);
    widget.setIntensity(1.5); // no-op
    expect(widget.intensity).toBe(1.5);

    widget.setBackgroundBlurriness(0.4);
    widget.setBackgroundBlurriness(0.4); // no-op
    expect(widget.backgroundBlurriness).toBeCloseTo(0.4, 5);

    widget.setBackgroundColor(0.1, 0.2, 0.3);
    expect(widget.backgroundColor).toEqual([0.1, 0.2, 0.3]);

    widget.setRotationRad(0.25, 1.5, -0.5);
    expect(widget.rotationRad).toEqual([0.25, 1.5, -0.5]);

    widget.setFog({
      mode: "linear",
      color: [0.6, 0.7, 0.8],
      near: 5,
      far: 80,
    });
    expect(widget.fog.mode).toBe("linear");
    expect(widget.fog.near).toBe(5);
    expect(widget.fog.far).toBe(80);

    widget.setFog({ mode: "exp2", density: 0.04 });
    expect(widget.fog.mode).toBe("exp2");
    expect(widget.fog.density).toBeCloseTo(0.04, 6);

    widget.reset();
    expect(widget.source).toBe("room");
    expect(widget.fog.mode).toBe("none");
    expect(widget.rotationRad).toEqual([0, 0, 0]);

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
    expect(reasons).toContain("fog");
    expect(reasons).toContain("rotation");
    expect(reasons).toContain("reset");
  });
});

describe("@fourjs/ui AnimationClipPlayerWidget", () => {
  it("plays, pauses, seeks, loops, ping-pongs, and clamps clips deterministically", () => {
    const reasons: string[] = [];
    const widget = new AnimationClipPlayerWidget({
      clips: [
        { id: "idle", name: "Idle", duration: 2 },
        { id: "walk", name: "Walk", duration: 1 },
      ],
      onChange: (e) => reasons.push(e.reason),
    });

    expect(widget.clips.length).toBe(2);
    expect(widget.activeClip?.id).toBe("idle");
    expect(widget.playing).toBe(false);
    expect(widget.time).toBe(0);
    expect(widget.normalizedTime).toBe(0);

    // Repeat mode
    widget.play();
    expect(widget.playing).toBe(true);
    widget.step(1.5);
    expect(widget.time).toBeCloseTo(1.5, 6);
    expect(widget.normalizedTime).toBeCloseTo(0.75, 6);
    widget.step(1.0); // wraps 2.5 -> 0.5
    expect(widget.time).toBeCloseTo(0.5, 6);

    // Reverse playback wrap
    widget.setSpeed(-1);
    widget.step(1.0); // 0.5 - 1.0 -> wraps to 1.5
    expect(widget.time).toBeCloseTo(1.5, 6);

    // Ping-pong mode
    widget.setSpeed(1);
    widget.setLoopMode("pingpong");
    widget.seek(1.5);
    widget.step(1.0); // hits 2.0 and bounces back to 1.5
    expect(widget.time).toBeCloseTo(1.5, 6);
    widget.step(2.0); // bounces at 0 back to 0.5
    expect(widget.time).toBeCloseTo(0.5, 6);

    // Once mode finishes and pauses
    widget.setLoopMode("once");
    widget.setSpeed(1);
    widget.seek(1.8);
    widget.step(0.5);
    expect(widget.time).toBeCloseTo(2, 6);
    expect(widget.playing).toBe(false);
    expect(reasons).toContain("complete");

    // Step when paused or non-positive dt is no-op
    widget.step(0.5);
    widget.play();
    widget.step(0);
    widget.pause();
    expect(widget.playing).toBe(false);

    // Switch clip, weight, stop, add/remove clip
    expect(widget.selectClip("walk")).toBe(true);
    expect(widget.selectClip("missing")).toBe(false);
    expect(widget.activeClip?.id).toBe("walk");
    widget.setWeight(0.6);
    widget.setWeight(0.6); // no-op
    expect(widget.weight).toBeCloseTo(0.6, 5);

    widget.play();
    widget.step(0.4);
    widget.stop();
    expect(widget.playing).toBe(false);
    expect(widget.time).toBe(0);

    widget.addClip({ id: "jump", name: "Jump", duration: 0.8 });
    expect(widget.clips.length).toBe(3);
    expect(() =>
      widget.addClip({ id: "  ", name: "Bad", duration: 1 }),
    ).toThrow();
    expect(widget.removeClip("walk")).toBe(true);
    expect(widget.removeClip("walk")).toBe(false);
    expect(widget.activeClip?.id).toBe("idle");

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
  });
});

describe("studio widget lifecycle and limits", () => {
  it("stops playback and releases listeners on dispose", () => {
    let calls = 0;
    const onChange = (): void => {
      calls++;
    };
    const player = new AnimationClipPlayerWidget({
      clips: [{ id: "a", name: "A", duration: 1 }],
      onChange,
    });
    const environment = new EnvironmentMapWidget({ onChange });
    const rig = new LightRigWidget({ onChange });
    player.play();
    calls = 0;
    for (const widget of [player, environment, rig]) widget.dispose();
    player.step(0.5);
    environment.setExposureEv(1);
    rig.applyPreset("threePoint");
    expect(calls).toBe(0);
    expect([player.playing, player.time]).toEqual([false, 0]);
  });

  it("plays a replaced ping-pong clip forward again", () => {
    const player = new AnimationClipPlayerWidget({
      clips: [{ id: "a", name: "A", duration: 1 }],
      loopMode: "pingpong",
    });
    player.play();
    player.step(1.5);
    expect(player.time).toBeCloseTo(0.5);
    player.addClip({ id: "a", name: "A", duration: 2 });
    player.step(0.25);
    expect(player.time).toBeCloseTo(0.75);
  });

  it("keeps the playhead finite when the step overflows", () => {
    for (const loopMode of ["once", "repeat", "pingpong"] as const) {
      for (const speed of [Number.MAX_VALUE, -Number.MAX_VALUE]) {
        const player = new AnimationClipPlayerWidget({
          clips: [{ id: "a", name: "A", duration: 2 }],
          loopMode,
          speed,
        });
        player.play();
        player.step(1e10);
        expect(player.time).toBeGreaterThanOrEqual(0);
        expect(player.time).toBeLessThanOrEqual(2);
      }
    }
  });

  it("rejects light positions that JSON cannot hold", () => {
    const light = { id: "k", name: "K", kind: "point" } as const;
    const position = [Number.NaN, 4, 0] as const;
    expect(
      () => new LightRigWidget({ lights: [{ ...light, position }] }),
    ).toThrow(RangeError);
    const rig = new LightRigWidget({ lights: [light] });
    expect(() => rig.addLight({ ...light, position })).toThrow(RangeError);
    expect(() => rig.updateLight("k", { position })).toThrow(RangeError);
    expect(rig.fromJson(rig.toJson())).toBe(1);
  });

  it("rejects a light rig document that is nested too deep", () => {
    const rig = new LightRigWidget();
    const deep = "[".repeat(5000) + "]".repeat(5000);
    expect(() => rig.fromJson(deep)).toThrow(/Invalid light rig JSON/);
  });

  it("lays out again when the number of lights changes", () => {
    const rig = new LightRigWidget();
    rig.layout();
    const before = rig.measuredHeight;
    for (let i = 0; i < 6; i++) {
      rig.addLight({ id: `l${i}`, name: "L", kind: "point" });
    }
    rig.layout();
    expect(rig.measuredHeight).toBeGreaterThan(before);
  });
});

describe("studio transport, lighting and disposal regressions", () => {
  const clip = { id: "take", name: "Take", duration: 1 };
  const light = {
    id: "a",
    name: "A",
    kind: "point" as const,
    position: [1, 2, 3] as const,
  };

  it("wraps repeat clips with large finite durations without losing the playhead", () => {
    const player = new AnimationClipPlayerWidget({
      clips: [{ ...clip, duration: 1.5e308 }],
      loopMode: "repeat",
    });
    player.seek(1e308);
    player.play();
    player.step(1);
    expect(player.time).toBe(1e308);
    player.step(1e308);
    expect(player.time / 1e307).toBeCloseTo(5);
    player.setSpeed(-1);
    player.step(6e307);
    expect(player.time / 1e307).toBeCloseTo(14);
    player.dispose();
  });

  it("reflects a ping-pong clip even when twice its duration would overflow", () => {
    const player = new AnimationClipPlayerWidget({
      clips: [{ ...clip, duration: 1e308 }],
      loopMode: "pingpong",
    });
    player.play();
    player.step(1);
    expect(player.time).toBe(1);
    player.seek(9e307);
    player.step(3e307);
    expect(player.time / 1e307).toBeCloseTo(8);
    player.step(1e307);
    expect(player.time / 1e307).toBeCloseTo(7);
    player.dispose();
  });

  it("starts a fresh reverse one-shot from the end", () => {
    const player = new AnimationClipPlayerWidget({
      clips: [clip],
      loopMode: "once",
      speed: -1,
    });
    player.play();
    player.step(0.25);
    expect(player.time).toBe(0.75);
    expect(player.playing).toBe(true);
    player.pause();
    player.play();
    player.step(0.25);
    expect(player.time).toBe(0.5);
    player.dispose();
  });

  it("replays a completed one-shot and respects a subsequent scrub", () => {
    const player = new AnimationClipPlayerWidget({
      clips: [clip],
      loopMode: "once",
    });
    player.play();
    player.step(2);
    expect(player.playing).toBe(false);
    expect(player.time).toBe(1);
    player.play();
    player.step(0.25);
    expect(player.time).toBe(0.25);
    player.stop();
    player.seek(0.5);
    player.setSpeed(-1);
    player.play();
    player.step(0.25);
    expect(player.time).toBe(0.25);
    player.dispose();
  });

  it("keeps clip descriptors consistent with their registry keys", () => {
    const player = new AnimationClipPlayerWidget({ clips: [clip] });
    const added = player.addClip({ ...clip, id: "extra" });
    for (const record of [player.activeClip, player.clips[0], added]) {
      if (!record) throw new Error("Expected a clip descriptor.");
      Reflect.set(record, "id", "changed");
      Reflect.set(record, "duration", Infinity);
    }
    expect(player.activeClip).toEqual(clip);
    expect(player.selectClip("extra")).toBe(true);
    expect(player.activeClip).toEqual({ ...clip, id: "extra" });
    player.dispose();
  });

  it("keeps exposed light records from corrupting a serialized rig", () => {
    const rig = new LightRigWidget();
    const added = rig.addLight(light);
    for (const record of [
      added,
      rig.lights[0],
      rig.effectiveLights()[0],
      rig.getLight("a"),
    ]) {
      if (!record) throw new Error("Expected a light record.");
      Reflect.set(record, "id", "changed");
      Reflect.set(record.position, "0", Number.NaN);
      Reflect.set(record.color, "0", Number.NaN);
    }
    const copy = new LightRigWidget();
    expect(copy.fromJson(rig.toJson())).toBe(1);
    expect(copy.getLight("a")?.position).toEqual([1, 2, 3]);
    expect(copy.getLight("a")?.color).toEqual([1, 1, 1]);
    copy.dispose();
    rig.dispose();
  });

  it("makes light presets immutable through each nested record", () => {
    for (const preset of Object.values(LIGHT_RIG_PRESETS)) {
      expect(Object.isFrozen(preset)).toBe(true);
      for (const init of preset) {
        expect(Object.isFrozen(init)).toBe(true);
        if (init.position) expect(Object.isFrozen(init.position)).toBe(true);
        if (init.color) expect(Object.isFrozen(init.color)).toBe(true);
      }
    }
    const position = LIGHT_RIG_PRESETS.threePoint[1].position;
    if (!position) throw new Error("Expected a preset position.");
    expect(Reflect.set(position, "0", Infinity)).toBe(false);
  });

  it("keeps the old rig and solo state if a preset cannot be loaded", () => {
    const rig = new LightRigWidget({ lights: [light] });
    rig.setSolo("a");
    const before = rig.toJson();
    const reasons: string[] = [];
    rig.onChange(({ reason }) => reasons.push(reason));
    expect(() =>
      rig.applyPreset("missing" as keyof typeof LIGHT_RIG_PRESETS),
    ).toThrow();
    expect(rig.toJson()).toBe(before);
    expect(rig.soloLightId).toBe("a");
    expect(reasons).toEqual([]);
    rig.applyPreset("threePoint");
    expect(rig.lights).toHaveLength(3);
    expect(rig.soloLightId).toBeNull();
    expect(reasons).toEqual(["preset"]);
    rig.dispose();
  });

  it("keeps a minimum linear fog range within its upper bound", () => {
    const widget = new EnvironmentMapWidget();
    widget.setFog({ mode: "linear", near: 1_000_000, far: 1_000_000 });
    expect(widget.fog.far).toBe(1_000_000);
    expect(widget.fog.far - widget.fog.near).toBeCloseTo(0.01, 8);
    widget.dispose();
  });

  it.each([
    ["clip player", () => new AnimationClipPlayerWidget({ clips: [clip] })],
    ["environment map", () => new EnvironmentMapWidget()],
    ["light rig", () => new LightRigWidget({ lights: [light] })],
  ] as const)("ignores %s subscriptions after disposal", (_label, create) => {
    const widget = create();
    widget.dispose();
    const changes: string[] = [];
    const unsubscribe = widget.onChange(({ reason }) => changes.push(reason));
    if (widget instanceof AnimationClipPlayerWidget) widget.setWeight(0.5);
    if (widget instanceof EnvironmentMapWidget) widget.setExposureEv(1);
    if (widget instanceof LightRigWidget) widget.setSolo("a");
    expect(changes).toEqual([]);
    unsubscribe();
  });

  it("cannot start or advance a disposed clip player", () => {
    const player = new AnimationClipPlayerWidget({ clips: [clip] });
    player.dispose();
    player.play();
    player.step(0.25);
    expect(player.playing).toBe(false);
    expect(player.time).toBe(0);
  });
});
