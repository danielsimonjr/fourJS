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
