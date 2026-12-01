import { SHADER_POSITIONAL_LIGHT_SLOTS } from "@fourjs/materials";
import { resetDevWarnings } from "@fourjs/core";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  RectAreaLight,
  LightProbe,
  PointLight,
  PerspectiveCamera,
  SunLight,
  Scene,
  SpotLight,
} from "@fourjs/scene";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EXTRA_DIRECTIONAL_FLAG,
  MAX_DIRECTIONAL_LIGHTS,
  MAX_LIGHT_SLOTS,
  MAX_PUNCTUAL_LIGHTS,
  collectSceneLights,
  collectUnshadowedSceneLights,
  createSceneLights,
  unionViewLayerMask,
  isDirectionalLightSource,
  isHemisphereLightSource,
  isPunctualLightSource,
  type AmbientLightSource,
  type DirectionalLightSource,
  type HemisphereLightSource,
  type PointLightSource,
  type SceneLights,
  type SpotLightSource,
} from "../src/index.js";

const AXIS_X = new Vector3(1, 0, 0);
const HALF_PI = Math.PI / 2;

/**
 * The type-level pinning the module header promises: the real scene classes
 * satisfy the structural contracts by plain assignment, so a drifting member
 * fails *this package's build*, not just a test at runtime. (The particle
 * contract cannot have this — no dependency edge — which is exactly why the
 * lights module documents the difference.)
 */
function typePins(): [
  DirectionalLightSource,
  AmbientLightSource,
  PointLightSource,
  SpotLightSource,
  HemisphereLightSource,
] {
  const light: DirectionalLightSource = new DirectionalLight();
  const ambient: AmbientLightSource = new Scene();
  const point: PointLightSource = new PointLight();
  const spot: SpotLightSource = new SpotLight();
  const hemi: HemisphereLightSource = new HemisphereLight();
  return [light, ambient, point, spot, hemi];
}

/** The three live entries of `punctualPositions` and friends, as a tuple. */
function slice3(data: Float32Array, index: number): number[] {
  return [data[index * 3], data[index * 3 + 1], data[index * 3 + 2]];
}

/** The four packed params of one light. */
function slice4(data: Float32Array, index: number): number[] {
  return [
    data[index * 4],
    data[index * 4 + 1],
    data[index * 4 + 2],
    data[index * 4 + 3],
  ];
}

describe("isDirectionalLightSource", () => {
  it("accepts the real DirectionalLight", () => {
    const [light] = typePins();
    expect(isDirectionalLightSource(light)).toBe(true);
  });

  it("requires the brand and the direction method together", () => {
    expect(isDirectionalLightSource(null)).toBe(false);
    expect(isDirectionalLightSource(7)).toBe(false);
    expect(isDirectionalLightSource({})).toBe(false);
    // The brand alone is not enough — a node that claims it without the
    // shape must not reach the shader as a light.
    expect(isDirectionalLightSource({ isDirectionalLight: true })).toBe(false);
    expect(
      isDirectionalLightSource({
        isDirectionalLight: true,
        color: [1, 1, 1],
        intensity: 1,
        getWorldDirection: (out: Vector3) => out,
      }),
    ).toBe(true);
  });
});

describe("createSceneLights", () => {
  it("starts in the documented no-light state", () => {
    const lights = createSceneLights();

    expect(lights.ambientColor).toEqual([0, 0, 0]);
    expect(lights.hasDirectionalLight).toBe(false);
    expect([
      lights.direction.x,
      lights.direction.y,
      lights.direction.z,
    ]).toEqual([0, 0, -1]);
    expect(lights.directionalColor).toEqual([0, 0, 0]);
    expect(lights.hasHemisphereLight).toBe(false);
    expect(lights.hemisphereSky).toEqual([0, 0, 0]);
    expect(lights.hemisphereGround).toEqual([0, 0, 0]);
    expect([
      lights.hemisphereUp.x,
      lights.hemisphereUp.y,
      lights.hemisphereUp.z,
    ]).toEqual([0, 1, 0]);
    expect(lights.punctualCount).toBe(0);
    expect(SHADER_POSITIONAL_LIGHT_SLOTS).toBe(MAX_PUNCTUAL_LIGHTS);
    expect(lights.punctualPositions).toHaveLength(MAX_LIGHT_SLOTS * 3);
    expect(lights.punctualColors).toHaveLength(MAX_LIGHT_SLOTS * 3);
    expect(lights.punctualDirections).toHaveLength(MAX_LIGHT_SLOTS * 3);
    expect(lights.punctualParams).toHaveLength(MAX_LIGHT_SLOTS * 4);
    expect([...lights.punctualParams]).toEqual(
      new Array<number>(MAX_LIGHT_SLOTS * 4).fill(0),
    );
  });
});

describe("collectSceneLights (§68)", () => {
  it("reads the scene ambient term off the root", () => {
    const scene = new Scene();
    scene.ambientLight[0] = 0.1;
    scene.ambientLight[1] = 0.2;
    scene.ambientLight[2] = 0.3;

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.ambientColor).toEqual([0.1, 0.2, 0.3]);
    expect(lights.hasDirectionalLight).toBe(false);
    expect(lights.directionalColor).toEqual([0, 0, 0]);
  });

  it("collects the light's world direction and intensity-scaled color", () => {
    const scene = new Scene();
    const light = new DirectionalLight({
      color: [1, 0.5, 0.25],
      intensity: 2,
    });
    // Shine down -Y: -π/2 about X (§7a).
    light.transform.rotation.setFromAxisAngle(AXIS_X, -HALF_PI);
    scene.add(light);

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.hasDirectionalLight).toBe(true);
    expect(lights.direction.x).toBeCloseTo(0, 12);
    expect(lights.direction.y).toBeCloseTo(-1, 12);
    expect(lights.direction.z).toBeCloseTo(0, 12);
    expect(lights.directionalColor).toEqual([2, 1, 0.5]);
  });

  it("takes the first light in scene-graph order and ignores the rest (MVP tier)", () => {
    const scene = new Scene();
    const group = new Group();
    const first = new DirectionalLight({ color: [1, 0, 0] });
    const second = new DirectionalLight({ color: [0, 1, 0] });
    scene.add(group);
    group.add(first);
    scene.add(second);

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.directionalColor).toEqual([1, 0, 0]);
  });

  it("prunes invisible and disabled subtrees exactly as the render list does", () => {
    const scene = new Scene();
    const hidden = new Group();
    const shadowed = new DirectionalLight({ color: [1, 0, 0] });
    hidden.visible = false;
    hidden.add(shadowed);
    scene.add(hidden);

    const disabled = new DirectionalLight({ color: [0, 1, 0] });
    disabled.enabled = false;
    scene.add(disabled);

    const reachable = new DirectionalLight({ color: [0, 0, 1] });
    scene.add(reachable);

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.directionalColor).toEqual([0, 0, 1]);
  });

  it("yields the full no-light state for a hidden root", () => {
    const scene = new Scene();
    scene.ambientLight[0] = 0.5;
    scene.add(new DirectionalLight());
    scene.visible = false;

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.ambientColor).toEqual([0, 0, 0]);
    expect(lights.hasDirectionalLight).toBe(false);
  });

  it("has no ambient term for a root that is not a Scene", () => {
    const group = new Group();
    group.add(new DirectionalLight({ color: [1, 1, 1], intensity: 0.5 }));

    const lights = collectSceneLights(group, createSceneLights());
    expect(lights.ambientColor).toEqual([0, 0, 0]);
    expect(lights.hasDirectionalLight).toBe(true);
    expect(lights.directionalColor).toEqual([0.5, 0.5, 0.5]);
  });

  it("rewrites the record in place and resets stale state between frames", () => {
    const out: SceneLights = createSceneLights();

    const litScene = new Scene();
    litScene.ambientLight[1] = 0.4;
    const light = new DirectionalLight({ color: [1, 1, 0], intensity: 2 });
    light.transform.rotation.setFromAxisAngle(AXIS_X, -HALF_PI);
    litScene.add(light);
    expect(collectSceneLights(litScene, out)).toBe(out);
    expect(out.hasDirectionalLight).toBe(true);

    // The next frame draws an unlit scene into the same record: every field
    // returns to the documented no-light state, including the direction.
    collectSceneLights(new Scene(), out);
    expect(out.ambientColor).toEqual([0, 0, 0]);
    expect(out.hasDirectionalLight).toBe(false);
    expect([out.direction.x, out.direction.y, out.direction.z]).toEqual([
      0, 0, -1,
    ]);
    expect(out.directionalColor).toEqual([0, 0, 0]);
  });
});

describe("isPunctualLightSource (R-17)", () => {
  it("accepts the real PointLight and SpotLight", () => {
    const [, , point, spot] = typePins();
    expect(isPunctualLightSource(point)).toBe(true);
    expect(isPunctualLightSource(spot)).toBe(true);
  });

  it("requires the brand and the position method together", () => {
    expect(isPunctualLightSource(null)).toBe(false);
    expect(isPunctualLightSource(7)).toBe(false);
    expect(isPunctualLightSource({})).toBe(false);
    expect(isPunctualLightSource({ isPunctualLight: true })).toBe(false);
    expect(
      isPunctualLightSource({
        isPunctualLight: true,
        lightType: "point",
        color: [1, 1, 1],
        intensity: 1,
        range: 0,
        getWorldPosition: (out: Vector3) => out,
      }),
    ).toBe(true);
  });

  it("does not mistake a directional light for a punctual one, or vice versa", () => {
    expect(isPunctualLightSource(new DirectionalLight())).toBe(false);
    expect(isDirectionalLightSource(new PointLight())).toBe(false);
    // A spot light has `getWorldDirection`, which is exactly the shape that
    // could be confused — the brand is what keeps them apart.
    expect(isDirectionalLightSource(new SpotLight())).toBe(false);
  });
});

describe("collectSceneLights — the light set (§68, R-17)", () => {
  it("packs a point light: position, premultiplied colour, range, no cone", () => {
    const scene = new Scene();
    const lamp = new PointLight({
      color: [1, 0.5, 0.25],
      intensity: 4,
      range: 12,
    });
    lamp.transform.position.set(2, 3, -4);
    scene.add(lamp);

    const lights = collectSceneLights(scene, createSceneLights());

    expect(lights.punctualCount).toBe(1);
    expect(slice3(lights.punctualPositions, 0)).toEqual([2, 3, -4]);
    expect(slice3(lights.punctualColors, 0)).toEqual([4, 2, 1]);
    // A point light has no axis, and `w = 0` is what the shader reads as
    // "no cone" — both stay at the cleared zero.
    expect(slice3(lights.punctualDirections, 0)).toEqual([0, 0, 0]);
    expect(slice4(lights.punctualParams, 0)).toEqual([12, 0, 0, 0]);
  });

  it("packs a spot light: the axis, cos(outer), the ramp reciprocal, and w = 1", () => {
    const scene = new Scene();
    const spot = new SpotLight({
      intensity: 2,
      innerConeAngle: Math.PI / 8,
      outerConeAngle: Math.PI / 6,
    });
    spot.transform.rotation.setFromAxisAngle(AXIS_X, -HALF_PI);
    scene.add(spot);

    const lights = collectSceneLights(scene, createSceneLights());

    expect(lights.punctualCount).toBe(1);
    const axis = slice3(lights.punctualDirections, 0);
    expect(axis[0]).toBeCloseTo(0, 6);
    expect(axis[1]).toBeCloseTo(-1, 6);
    expect(axis[2]).toBeCloseTo(0, 6);

    const cosOuter = Math.cos(Math.PI / 6);
    const cosInner = Math.cos(Math.PI / 8);
    const params = slice4(lights.punctualParams, 0);
    expect(params[0]).toBe(0);
    expect(params[1]).toBeCloseTo(cosOuter, 6);
    expect(params[2]).toBeCloseTo(1 / (cosInner - cosOuter), 3);
    expect(params[3]).toBe(1);
  });

  it("turns an inverted cone into a hard edge, never a division by zero", () => {
    const scene = new Scene();
    scene.add(
      new SpotLight({ innerConeAngle: HALF_PI, outerConeAngle: Math.PI / 8 }),
    );

    const lights = collectSceneLights(scene, createSceneLights());
    const params = slice4(lights.punctualParams, 0);

    // `cos inner − cos outer` is negative here; the 1e-6 floor makes the ramp
    // a very steep positive slope, i.e. a step, and a finite number.
    expect(params[2]).toBe(1e6);
    expect(Number.isFinite(params[2])).toBe(true);
  });

  it("collects point and spot lights together, in scene-graph order", () => {
    const scene = new Scene();
    const group = new Group();
    scene.add(group);
    const first = new PointLight({ color: [1, 0, 0] });
    const second = new SpotLight({ color: [0, 1, 0] });
    const third = new PointLight({ color: [0, 0, 1] });
    group.add(first);
    group.add(second);
    scene.add(third);

    const lights = collectSceneLights(scene, createSceneLights());

    expect(lights.punctualCount).toBe(3);
    expect(slice3(lights.punctualColors, 0)).toEqual([1, 0, 0]);
    expect(slice3(lights.punctualColors, 1)).toEqual([0, 1, 0]);
    expect(slice3(lights.punctualColors, 2)).toEqual([0, 0, 1]);
    // Only the spot carries a cone.
    expect(slice4(lights.punctualParams, 1)[3]).toBe(1);
    expect(slice4(lights.punctualParams, 0)[3]).toBe(0);
    expect(slice4(lights.punctualParams, 2)[3]).toBe(0);
  });

  it("collects the sun and the set in one walk", () => {
    const scene = new Scene();
    scene.ambientLight[0] = 0.05;
    const sun = new DirectionalLight({ color: [1, 1, 1], intensity: 3 });
    scene.add(sun);
    scene.add(new PointLight({ color: [0, 1, 0], intensity: 2 }));

    const lights = collectSceneLights(scene, createSceneLights());

    expect(lights.ambientColor).toEqual([0.05, 0, 0]);
    expect(lights.hasDirectionalLight).toBe(true);
    expect(lights.directionalColor).toEqual([3, 3, 3]);
    expect(lights.punctualCount).toBe(1);
    expect(slice3(lights.punctualColors, 0)).toEqual([0, 2, 0]);
  });

  it("resolves world positions through ancestors, on demand", () => {
    const scene = new Scene();
    const rig = new Group();
    const lamp = new PointLight();
    scene.add(rig);
    rig.add(lamp);
    rig.transform.position.set(0, 10, 0);
    lamp.transform.position.set(1, 0, 0);

    const lights = collectSceneLights(scene, createSceneLights());
    expect(slice3(lights.punctualPositions, 0)).toEqual([1, 10, 0]);
  });

  it("prunes invisible and disabled subtrees, exactly as for the sun", () => {
    const scene = new Scene();
    const hidden = new Group();
    hidden.visible = false;
    hidden.add(new PointLight({ color: [1, 0, 0] }));
    scene.add(hidden);

    const disabled = new PointLight({ color: [0, 1, 0] });
    disabled.enabled = false;
    scene.add(disabled);

    scene.add(new PointLight({ color: [0, 0, 1] }));

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.punctualCount).toBe(1);
    expect(slice3(lights.punctualColors, 0)).toEqual([0, 0, 1]);
  });

  it("clears the dead tail and the count between frames", () => {
    const out: SceneLights = createSceneLights();
    const lit = new Scene();
    const lamp = new PointLight({ color: [1, 1, 1], intensity: 5 });
    lamp.transform.position.set(7, 7, 7);
    lit.add(lamp);
    collectSceneLights(lit, out);
    expect(out.punctualCount).toBe(1);

    collectSceneLights(new Scene(), out);
    expect(out.punctualCount).toBe(0);
    expect([...out.punctualPositions]).toEqual(
      new Array<number>(MAX_LIGHT_SLOTS * 3).fill(0),
    );
    expect([...out.punctualColors]).toEqual(
      new Array<number>(MAX_LIGHT_SLOTS * 3).fill(0),
    );
  });
});

describe("collectSceneLights — past the bound (§68, §33)", () => {
  afterEach(() => {
    resetDevWarnings();
    vi.restoreAllMocks();
  });

  it("keeps the first MAX_PUNCTUAL_LIGHTS in scene-graph order and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scene = new Scene();
    const total = MAX_PUNCTUAL_LIGHTS + 3;
    for (let i = 0; i < total; i += 1) {
      const lamp = new PointLight({ intensity: i });
      scene.add(lamp);
    }

    const out = createSceneLights();
    collectSceneLights(scene, out);

    expect(out.punctualCount).toBe(MAX_PUNCTUAL_LIGHTS);
    // The kept lights are the *first* ones, identified by their intensities.
    for (let i = 0; i < MAX_PUNCTUAL_LIGHTS; i += 1) {
      expect(out.punctualColors[i * 3]).toBe(i);
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(String(total));
    expect(warn.mock.calls[0][0]).toContain(String(MAX_PUNCTUAL_LIGHTS));

    // The second frame of the same scene is silent…
    collectSceneLights(scene, out);
    expect(warn).toHaveBeenCalledTimes(1);

    // …and a *different* scene reports its own overflow.
    const other = new Scene();
    for (let i = 0; i < total; i += 1) {
      other.add(new PointLight());
    }
    collectSceneLights(other, out);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("does not warn at exactly the bound", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const scene = new Scene();
    for (let i = 0; i < MAX_PUNCTUAL_LIGHTS; i += 1) {
      scene.add(new PointLight());
    }

    const out = collectSceneLights(scene, createSceneLights());
    expect(out.punctualCount).toBe(MAX_PUNCTUAL_LIGHTS);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("collectSceneLights — §69 shadows (R-18)", () => {
  it("reports no shadow for a scene whose light does not cast", () => {
    const out = createSceneLights();
    const scene = new Scene();
    scene.add(new DirectionalLight({ intensity: 2 }));

    collectSceneLights(scene, out);

    // The whole feature is gated on this one flag; a `false` here is what makes
    // a backend issue no shadow call at all (see `SceneLights.hasShadow`).
    expect(out.hasShadow).toBe(false);
    expect([out.shadowMapSize, out.shadowBias, out.shadowNormalBias]).toEqual([
      0, 0, 0,
    ]);
    expect([...out.shadowMatrix.elements]).toEqual([...new Matrix4().elements]);
  });

  it("carries the casting light's matrix, map size and biases", () => {
    const out = createSceneLights();
    const scene = new Scene();
    const sun = new DirectionalLight({
      castShadow: true,
      shadow: { mapSize: 512, bias: 0.004, normalBias: 0.02, extent: 6 },
    });
    sun.transform.position.set(0, 7, 0);
    sun.transform.rotation.setFromAxisAngle(AXIS_X, -HALF_PI);
    scene.add(sun);

    collectSceneLights(scene, out);

    expect(out.hasShadow).toBe(true);
    expect(out.shadowMapSize).toBe(512);
    expect(out.shadowBias).toBeCloseTo(0.004, 12);
    expect(out.shadowNormalBias).toBeCloseTo(0.02, 12);
    expect([...out.shadowMatrix.elements]).toEqual([
      ...sun.computeShadowMatrix(new Matrix4()).elements,
    ]);
  });

  it("clears the shadow between collections, matrix included", () => {
    const out = createSceneLights();
    const casting = new Scene();
    casting.add(new DirectionalLight({ castShadow: true }));
    collectSceneLights(casting, out);
    expect(out.hasShadow).toBe(true);

    // A second scene with nothing casting must not inherit the first's map:
    // the record is pooled, so the reset is the contract.
    collectSceneLights(new Scene(), out);
    expect(out.hasShadow).toBe(false);
    expect(out.shadowMapSize).toBe(0);
    expect([...out.shadowMatrix.elements]).toEqual([...new Matrix4().elements]);
  });

  it("collects illumination and caster requests without fitting maps for an unregistered renderer", () => {
    const scene = new Scene(),
      sun = new DirectionalLight({ castShadow: true });
    const fit = vi.spyOn(sun, "computeShadowMatrix");
    scene.add(sun);
    const out = collectUnshadowedSceneLights(scene, createSceneLights());
    expect(out.hasShadow).toBe(true);
    expect(out.shadowTileCount).toBe(0);
    expect(fit).not.toHaveBeenCalled();
    sun.castShadow = false;
    expect(collectUnshadowedSceneLights(scene, out).hasShadow).toBe(false);
    scene.add(new PointLight({ castShadow: true }));
    expect(collectUnshadowedSceneLights(scene, out).hasShadow).toBe(true);
  });
  it("packs a secondary shadow even when the primary sun casts none", () => {
    const scene = new Scene(),
      secondary = new DirectionalLight({ castShadow: true });
    scene.add(new DirectionalLight(), secondary, new PointLight());
    const owners = new Map<object, readonly [number, number]>();
    const out = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      null,
      owners,
    );
    expect(out.hasShadow).toBe(true);
    expect(out.shadowCascadeCount).toBe(0);
    expect(owners.get(secondary)).toEqual([0, 1]);
    expect(out.shadowPunctualSlot[1]).toBe(1);
    expect(out.shadowPunctualParams[3]).toBe(3);
    expect(out.shadowSpotMatrices.slice(0, 16)).toEqual(
      new Float32Array(secondary.computeShadowMatrix(new Matrix4()).elements),
    );
  });

  it("keeps distinct cascade ownership and rejects incomplete sets at the record limit", () => {
    const scene = new Scene(),
      camera = new PerspectiveCamera({ near: 1, far: 15 });
    const suns = Array.from(
      { length: 4 },
      () =>
        new SunLight({
          castShadow: true,
          shadow: {
            cascades: 2,
            cascadeDistance: 10,
            cascadeFade: 0.1,
            cascadeBreaks: () => [0.5, 1],
          },
        }),
    );
    scene.add(...suns);
    const owners = new Map<object, readonly [number, number]>();
    const out = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      camera,
      owners,
    );
    expect(suns.map((sun) => owners.get(sun))).toEqual([
      [0, 2],
      [2, 2],
      [4, 2],
      undefined,
    ]);
    expect(out.shadowTileCount).toBe(6);
    expect([...out.shadowPunctualSlot.slice(0, 3)]).toEqual([1, 3, 0]);
    expect([...out.shadowPunctualRange.slice(0, 2)]).toEqual([1, 5]);
    expect([...out.shadowPunctualRange.slice(4, 6)]).toEqual([5, 10]);
    expect(out.punctualParams[0]).toBe(2);
    expect(out.punctualParams[1]).toBeCloseTo(0.1);
  });

  it("ignores a casting light hidden by §6 visibility", () => {
    const out = createSceneLights();
    const scene = new Scene();
    const rig = new Group();
    rig.visible = false;
    rig.add(new DirectionalLight({ castShadow: true }));
    scene.add(rig);

    collectSceneLights(scene, out);

    expect(out.hasDirectionalLight).toBe(false);
    expect(out.hasShadow).toBe(false);
  });

  it("does not cast for a structurally-typed light predating §69", () => {
    // The compatibility contract the three optional members exist for: a
    // double written before shadows existed offers none of them, and reads as
    // "does not cast" rather than failing to satisfy the interface.
    const legacy: DirectionalLightSource = {
      isDirectionalLight: true,
      color: [1, 1, 1],
      intensity: 1,
      getWorldDirection: (target) => target.set(0, 0, -1),
    };
    const out = createSceneLights();
    const scene = new Scene();
    scene.add(new Group());
    Object.assign(scene.children[0], legacy);

    collectSceneLights(scene, out);
    expect(out.hasShadow).toBe(false);
    expect(isDirectionalLightSource(legacy)).toBe(true);
  });

  it("does not cast when castShadow is set but no matrix can be computed", () => {
    // All three members are checked, because a partially-formed light — a hand
    // written double that set the flag and forgot the method — must skip the
    // shadow rather than throw inside a frame (§61).
    const out = createSceneLights();
    const scene = new Scene();
    const half = new Group() as unknown as Record<string, unknown>;
    half.isDirectionalLight = true;
    half.color = [1, 1, 1];
    half.intensity = 1;
    half.getWorldDirection = (target: Vector3): Vector3 => target.set(0, 0, -1);
    half.castShadow = true;
    half.shadow = { mapSize: 256, bias: 0, normalBias: 0 };
    scene.add(half as unknown as Group);

    collectSceneLights(scene, out);

    expect(out.hasDirectionalLight).toBe(true);
    expect(out.hasShadow).toBe(false);
  });
});

describe("diffuse light probes", () => {
  it("sums visible coefficients by intensity and layer, and clears a reused record", () => {
    const scene = new Scene();
    const a = new LightProbe(undefined, 2),
      b = new LightProbe();
    a.sh.coefficients[8].set(1, -1, 2);
    b.sh.coefficients[8].set(3, 4, 5);
    a.layers = 1;
    b.layers = 2;
    scene.add(a, b);
    const out = createSceneLights();
    collectSceneLights(scene, out, 3);
    [5, 2, 9].forEach((value, i) =>
      expect(out.probeCoefficients[24 + i]).toBeCloseTo(value * 0.136569),
    );
    collectSceneLights(scene, out, 2);
    [3, 4, 5].forEach((value, i) =>
      expect(out.probeCoefficients[24 + i]).toBeCloseTo(value * 0.136569),
    );
    b.visible = false;
    collectSceneLights(scene, out, 2);
    expect(out.hasLightProbe).toBe(false);
    expect(slice3(out.probeCoefficients, 8)).toEqual([0, 0, 0]);
  });
});

describe("isHemisphereLightSource", () => {
  it("accepts the real HemisphereLight", () => {
    const [, , , , hemi] = typePins();
    expect(isHemisphereLightSource(hemi)).toBe(true);
  });

  it("requires the brand and the up method together", () => {
    expect(isHemisphereLightSource(null)).toBe(false);
    expect(isHemisphereLightSource({ isHemisphereLight: true })).toBe(false);
    expect(
      isHemisphereLightSource({
        isHemisphereLight: true,
        color: [1, 1, 1],
        groundColor: [0, 0, 0],
        intensity: 1,
        getWorldUp: (out: Vector3) => out,
      }),
    ).toBe(true);
  });
});

describe("collectSceneLights — hemisphere (§68)", () => {
  it("packs sky, ground, and the node's +Y axis", () => {
    const scene = new Scene();
    const hemi = new HemisphereLight({
      color: [0.6, 0.8, 1],
      groundColor: [0.2, 0.1, 0.05],
      intensity: 2,
    });
    scene.add(hemi);

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.hasHemisphereLight).toBe(true);
    expect(lights.hemisphereSky).toEqual([1.2, 1.6, 2]);
    expect(lights.hemisphereGround).toEqual([0.4, 0.2, 0.1]);
    expect([
      lights.hemisphereUp.x,
      lights.hemisphereUp.y,
      lights.hemisphereUp.z,
    ]).toEqual([0, 1, 0]);
  });

  it("retains the first hemisphere and sums additional axes into diffuse coefficients", () => {
    const scene = new Scene();
    scene.add(
      new HemisphereLight({ color: [1, 0, 0], groundColor: [0, 0, 0] }),
    );
    scene.add(
      new HemisphereLight({ color: [0, 1, 0], groundColor: [0, 0, 0] }),
    );
    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.hemisphereSky).toEqual([1, 0, 0]);
    expect(lights.hasLightProbe).toBe(true);
    expect(Array.from(lights.probeCoefficients.slice(0, 12))).toEqual([
      0, 0.5, 0, 0, 0.5, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });

  it("prunes a hidden hemisphere the way it prunes a hidden sun", () => {
    const scene = new Scene();
    const hidden = new Group();
    hidden.visible = false;
    hidden.add(new HemisphereLight({ color: [1, 0, 0] }));
    scene.add(hidden);
    scene.add(new HemisphereLight({ color: [0, 0, 1] }));

    const lights = collectSceneLights(scene, createSceneLights());
    expect(lights.hemisphereSky).toEqual([0, 0, 1]);
  });

  it("clears a previous frame's hemisphere when the light is removed", () => {
    const scene = new Scene();
    const hemi = new HemisphereLight({ color: [1, 0, 0], intensity: 3 });
    scene.add(hemi);
    const out = createSceneLights();
    collectSceneLights(scene, out);
    expect(out.hasHemisphereLight).toBe(true);

    scene.remove(hemi);
    collectSceneLights(scene, out);
    expect(out.hasHemisphereLight).toBe(false);
    expect(out.hemisphereSky).toEqual([0, 0, 0]);
    expect([
      out.hemisphereUp.x,
      out.hemisphereUp.y,
      out.hemisphereUp.z,
    ]).toEqual([0, 1, 0]);
  });
});

describe("extra directional lights and light layers (W5.1)", () => {
  function sun(x: number, intensity: number): DirectionalLight {
    const light = new DirectionalLight({ color: [1, 1, 1], intensity });
    light.transform.position.set(x, 0, 0);
    return light;
  }

  it("packs directionals 2..4 after the punctual lights, in scene-graph order", () => {
    const scene = new Scene();
    const lamp = new PointLight({ color: [1, 1, 1], intensity: 5 });
    scene.add(sun(0, 1));
    scene.add(sun(1, 2));
    scene.add(lamp);
    scene.add(sun(2, 3));
    const out = collectSceneLights(scene, createSceneLights());
    expect(out.hasDirectionalLight).toBe(true);
    expect([...out.directionalColor]).toEqual([1, 1, 1]);
    expect(out.punctualCount).toBe(3);
    expect(out.punctualColors[3]).toBe(2);
    expect(out.punctualColors[6]).toBe(3);
    expect(out.punctualParams[7]).toBe(EXTRA_DIRECTIONAL_FLAG);
    expect(out.punctualParams[11]).toBe(EXTRA_DIRECTIONAL_FLAG);
    expect(out.punctualParams[3]).toBe(0);
    expect(out.punctualColors[9]).toBe(0);
  });

  it("keeps extras past a full punctual set and caps at MAX_DIRECTIONAL_LIGHTS", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const scene = new Scene();
    for (let i = 0; i < MAX_PUNCTUAL_LIGHTS; i += 1) {
      scene.add(new PointLight({ intensity: 1 }));
    }
    for (let i = 0; i < MAX_DIRECTIONAL_LIGHTS + 2; i += 1) {
      scene.add(sun(i, i + 1));
    }
    const out = collectSceneLights(scene, createSceneLights());
    expect(out.punctualCount).toBe(MAX_LIGHT_SLOTS);
    expect(out.punctualColors[MAX_PUNCTUAL_LIGHTS * 3]).toBe(2);
    expect(warn.mock.calls.length).toBeGreaterThanOrEqual(1);
    warn.mockRestore();
  });

  it("filters every light kind by layer mask and defaults to all", () => {
    const scene = new Scene();
    const a = sun(0, 1);
    const b = sun(1, 2);
    b.layers = 2;
    const lamp = new PointLight({ intensity: 4 });
    lamp.layers = 2;
    scene.add(a);
    scene.add(b);
    scene.add(lamp);
    const all = collectSceneLights(scene, createSceneLights());
    expect(all.punctualCount).toBe(2);
    const only1 = collectSceneLights(scene, createSceneLights(), 1);
    expect(only1.punctualCount).toBe(0);
    expect(only1.hasDirectionalLight).toBe(true);
    const only2 = collectSceneLights(scene, createSceneLights(), 2);
    expect([...only2.directionalColor]).toEqual([2, 2, 2]);
    expect(only2.punctualCount).toBe(1);
  });

  it("default mask and one directional leave the extra slots zero", () => {
    const scene = new Scene();
    scene.add(sun(0, 1));
    const out = collectSceneLights(scene, createSceneLights());
    expect(out.punctualCount).toBe(0);
    expect(out.punctualParams.every((v) => v === 0)).toBe(true);
  });

  it("unions view masks", () => {
    expect(unionViewLayerMask([])).toBe(0);
    expect(
      unionViewLayerMask([
        { layerMask: 1 } as never,
        { layerMask: 4 } as never,
      ]),
    ).toBe(5);
  });
});

it("packs a transformed rectangle into one positional slot with light layers and independent radiance", () => {
  const scene = new Scene(),
    group = new Group();
  const rect = new RectAreaLight({
    width: 2,
    height: 4,
    color: [0.5, 1, 0],
    intensity: 3,
  });
  group.position.set(3, 0, -2);
  group.scale.set(2, 3, 1);
  rect.layers = 2;
  scene.add(group);
  group.add(rect);
  const lights = createSceneLights();
  expect(collectSceneLights(scene, lights, 1).punctualCount).toBe(0);
  collectSceneLights(scene, lights, 2);
  expect(lights.punctualCount).toBe(1);
  expect(Array.from(lights.punctualPositions.slice(0, 3))).toEqual([3, 0, -2]);
  expect(Array.from(lights.punctualDirections.slice(0, 3))).toEqual([2, 0, 0]);
  expect(Array.from(lights.punctualColors.slice(0, 3))).toEqual([1.5, 3, 0]);
  expect(Array.from(lights.punctualParams.slice(0, 4))).toEqual([0, 6, 0, -1]);
  group.visible = false;
  expect(collectSceneLights(scene, lights).punctualCount).toBe(0);
});

it("packs projector aspect, vertical lens scale and the rectangular penumbra into the light slot", () => {
  const scene = new Scene(),
    spot = new SpotLight({
      projector: true,
      outerConeAngle: 0.6,
      innerConeAngle: 0.3,
    });
  scene.add(spot);
  const lights = collectSceneLights(scene, createSceneLights());
  expect(lights.punctualParams[1]).toBe(1);
  expect(lights.punctualParams[2]).toBeCloseTo(1 / Math.tan(0.6));
  expect(lights.punctualParams[3]).toBeCloseTo(4.3);
  spot.outerConeAngle = 0;
  spot.shadowProjection = { focus: 0.8, aspect: 2 };
  collectSceneLights(scene, lights);
  expect(lights.punctualParams[1]).toBe(2);
  expect(Number.isFinite(lights.punctualParams[2])).toBe(true);
});

it("resolves projector image aspect and range per light and drops disposed images on reuse", () => {
  const scene = new Scene(),
    image = {
      id: "slide",
      width: 4,
      height: 2,
      filter: "nearest",
      colorSpace: "linear",
      data: new Uint8Array(32),
      disposed: false,
      version: 0,
    };
  const spot = new SpotLight({
    projector: true,
    projectorMap: image,
    range: 20,
    outerConeAngle: 0.5,
    castShadow: true,
    shadow: { near: 0.5, far: 40 },
  });
  scene.add(spot);
  const lights = collectSceneLights(scene, createSceneLights());
  expect(lights.projectorMask).toBe(1);
  expect(lights.iesMaps?.[0]).toBe(image);
  expect(lights.projectorLenses?.[0]).toBe(2);
  expect(lights.projectorLenses?.[3]).toBe(20);
  expect(lights.shadowPunctualRange[1]).toBe(20);
  expect(lights.punctualParams[3]).toBeGreaterThan(12);
  spot.projector = false;
  collectSceneLights(scene, lights);
  expect(lights.punctualParams[3]).toBe(17);
  image.filter = "linear";
  collectSceneLights(scene, lights);
  expect(lights.punctualParams[3]).toBe(16);
  image.disposed = true;
  collectSceneLights(scene, lights);
  expect(lights.projectorMask).toBe(0);
  expect(lights.iesMaps?.[0]).toBeNull();
  expect(lights.punctualParams[3]).toBe(1);
});

it("keeps projector roll independent per light and clears it when camera up is reset", () => {
  const scene = new Scene();
  const first = new SpotLight({ projector: true, decay: 2 });
  const second = new SpotLight({ projector: true });
  first.shadow.cameraUp = new Vector3(1, 0, 0);
  second.shadow.cameraUp = new Vector3(-1, 1, 0);
  scene.add(first, second);
  const lights = collectSceneLights(scene, createSceneLights());
  expect(lights.punctualOptics[MAX_PUNCTUAL_LIGHTS]).toBeCloseTo(Math.PI / 2);
  expect(lights.punctualOptics[MAX_PUNCTUAL_LIGHTS + 1]).toBeCloseTo(
    -Math.PI / 4,
  );
  first.shadow.cameraUp = undefined;
  second.visible = false;
  collectSceneLights(scene, lights);
  expect(lights.punctualFalloff[0]).toBe(3);
  expect(lights.punctualOptics[MAX_PUNCTUAL_LIGHTS]).toBe(0);
  expect(lights.punctualOptics[MAX_PUNCTUAL_LIGHTS + 1]).toBe(0);
});
