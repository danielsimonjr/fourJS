import { describe, expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { LightProbeGrid as NativeLightProbeGrid } from "@fourjs/scene";
import {
  AmbientLight,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  PointLight,
  SpotLight,
  Vector3,
} from "../src/compat/three.js";
import { float, vec2, vec3, vec4 } from "../src/compat/tsl.js";
import AmbientLightDataNode from "../src/compat/addons/tsl/lighting/data/AmbientLightDataNode.js";
import DirectionalLightDataNode from "../src/compat/addons/tsl/lighting/data/DirectionalLightDataNode.js";
import HemisphereLightDataNode from "../src/compat/addons/tsl/lighting/data/HemisphereLightDataNode.js";
import PointLightDataNode from "../src/compat/addons/tsl/lighting/data/PointLightDataNode.js";
import SpotLightDataNode from "../src/compat/addons/tsl/lighting/data/SpotLightDataNode.js";
import DynamicLightsNode, {
  dynamicLights,
} from "../src/compat/addons/tsl/lighting/DynamicLightsNode.js";
import ClusteredLightsNode, {
  clusteredLights,
} from "../src/compat/addons/tsl/lighting/ClusteredLightsNode.js";
import {
  ATLAS_PADDING,
  LightProbeGridNode,
  lightProbeGridIrradiance,
} from "../src/compat/addons/tsl/lighting/LightProbeGridNode.js";
import { bleach } from "../src/compat/addons/tsl/display/BleachBypass.js";
import { sepia } from "../src/compat/addons/tsl/display/Sepia.js";
import { circle } from "../src/compat/addons/tsl/display/Shape.js";
import {
  barrelMask,
  barrelUV,
  colorBleeding,
  scanlines,
  vignette,
} from "../src/compat/addons/tsl/display/CRT.js";
import { boxBlur } from "../src/compat/addons/tsl/display/boxBlur.js";
import { hashBlur } from "../src/compat/addons/tsl/display/hashBlur.js";
import { radialBlur } from "../src/compat/addons/tsl/display/radialBlur.js";
import { depthAwareBlend } from "../src/compat/addons/tsl/display/depthAwareBlend.js";
import { depthAwareBlur } from "../src/compat/addons/tsl/display/depthAwareBlur.js";
import { lensDirt } from "../src/compat/addons/tsl/display/lensDirt.js";
import { motionBlur } from "../src/compat/addons/tsl/display/MotionBlur.js";
import ImportanceSampledEnvironment from "../src/compat/addons/tsl/display/ImportanceSampledEnvironment.js";

function compileTsl(expr) {
  const builder = new NodeMaterialBuilder({ name: "compat-tsl-test" });
  const value = expr.build(builder);
  const t = builder.typeOf(value);
  if (t === "float")
    builder.output.color = builder.vec4(value, value, value, 1);
  else if (t === "vec2") builder.output.color = builder.vec4(value, 0, 1);
  else if (t === "vec3") builder.output.color = builder.vec4(value, 1);
  else builder.output.color = value;
  const mat = builder.build();
  const glsl = emitShaderGraphGlsl(mat.graph).fragment;
  const wgsl = emitShaderGraphWgsl(mat.graph).code;
  expect(glsl).toContain("void main");
  expect(wgsl).toContain("@fragment");
  mat.dispose();
  return { glsl, wgsl };
}

describe("compat tsl/lighting/* addons", () => {
  it("packs and compiles all five light data nodes", () => {
    const ambient = new AmbientLight(0x406080, 0.75);
    const ambientNode = new AmbientLightDataNode();
    expect(AmbientLightDataNode.type).toBe("AmbientLightDataNode");
    expect(ambientNode.isCacheable()).toBe(false);
    ambientNode.setLights([ambient]);
    ambientNode.update();
    compileTsl(ambientNode.setup());
    ambientNode.setLights([]);
    ambientNode.update();
    compileTsl(ambientNode.setup());

    const dir = new DirectionalLight(0xffffff, 2.0);
    dir.position.set(4, 8, 2);
    dir.target.position.set(0, 0, 0);
    const dirNode = new DirectionalLightDataNode();
    expect(DirectionalLightDataNode.type).toBe("DirectionalLightDataNode");
    expect(dirNode.isCacheable()).toBe(false);
    dirNode.setLights([dir]);
    dirNode.update();
    expect(dirNode.data.length).toBeGreaterThanOrEqual(8);
    compileTsl(dirNode.setup());
    dirNode.setLights([]);
    dirNode.update();
    compileTsl(dirNode.setup());

    const hemi = new HemisphereLight(0x88ccff, 0x443322, 1.2);
    hemi.position.set(0, 5, 0);
    const hemiNode = new HemisphereLightDataNode();
    expect(HemisphereLightDataNode.type).toBe("HemisphereLightDataNode");
    expect(hemiNode.isCacheable()).toBe(false);
    hemiNode.setLights([hemi]);
    hemiNode.update();
    compileTsl(hemiNode.setup());
    hemiNode.setLights([]);
    hemiNode.update();
    compileTsl(hemiNode.setup());

    const point = new PointLight(0xffaa44, 3.0, 25, 2);
    point.position.set(1, 2, 3);
    const pointNode = new PointLightDataNode();
    expect(PointLightDataNode.type).toBe("PointLightDataNode");
    expect(pointNode.isCacheable()).toBe(false);
    pointNode.setLights([point]);
    pointNode.update();
    expect(pointNode.data[3]).toBeCloseTo(25, 5);
    compileTsl(pointNode.setup());
    pointNode.setLights([]);
    pointNode.update();
    compileTsl(pointNode.setup());

    const spot = new SpotLight(0x66ffaa, 2.5, 40, Math.PI / 5, 0.3, 2);
    spot.position.set(-2, 6, 4);
    spot.target.position.set(0, 0, 0);
    const spotNode = new SpotLightDataNode();
    expect(SpotLightDataNode.type).toBe("SpotLightDataNode");
    expect(spotNode.isCacheable()).toBe(false);
    spotNode.setLights([spot]);
    spotNode.update();
    expect(spotNode.data.length).toBeGreaterThanOrEqual(12);
    compileTsl(spotNode.setup());
    spotNode.setLights([]);
    spotNode.update();
    compileTsl(spotNode.setup());
  });

  it("packs world positions and target directions for parented lights", () => {
    const parent = new Group();
    const targets = new Group();
    parent.position.set(4, 0, 0);
    targets.position.set(5, 0, 0);

    const point = new PointLight();
    point.position.set(1, 2, 3);
    const dir = new DirectionalLight();
    const spot = new SpotLight();
    const hemi = new HemisphereLight();
    for (const light of [dir, spot, hemi]) light.position.set(1, 1, 0);
    parent.add(point, dir, spot, hemi);
    targets.add(dir.target, spot.target);

    const pointData = new PointLightDataNode([point]);
    const dirData = new DirectionalLightDataNode([dir]);
    const spotData = new SpotLightDataNode([spot]);
    const hemiData = new HemisphereLightDataNode([hemi]);
    expect([...pointData.data.subarray(0, 3)]).toEqual([5, 2, 3]);
    expect([...dirData.data.subarray(0, 3)]).toEqual([0, 1, 0]);
    expect([...spotData.data.subarray(0, 3)]).toEqual([5, 1, 0]);
    expect([...spotData.data.subarray(4, 7)]).toEqual([0, -1, 0]);
    expect(hemiData.data[0]).toBeCloseTo(5 / Math.sqrt(26), 6);

    parent.position.x = 8;
    pointData.update();
    dirData.update();
    spotData.update();
    hemiData.update();
    expect(pointData.data[0]).toBe(9);
    expect(dirData.data[0]).toBeCloseTo(4 / Math.sqrt(17), 6);
    expect(spotData.data[0]).toBe(9);
    expect(spotData.data[4]).toBeCloseTo(-4 / Math.sqrt(17), 6);
    expect(hemiData.data[0]).toBeCloseTo(9 / Math.sqrt(82), 6);
  });

  it("releases the dynamic light data when a clustered lights node is disposed", () => {
    const clustered = clusteredLights([new PointLight()]);
    expect(clustered.dynamicLights.pointData.data).toHaveLength(8);

    clustered.dispose();

    expect(clustered.getBuiltinLights()).toEqual([]);
    expect(clustered.dynamicLights.hasLights()).toBe(false);
    expect(clustered.dynamicLights.pointData.data).toHaveLength(0);
  });

  it("evaluates DynamicLightsNode and ClusteredLightsNode using native cluster assignment", () => {
    const ambient = new AmbientLight(0x334455, 0.5);
    const dir = new DirectionalLight(0xffffff, 1.5);
    dir.position.set(3, 5, 2);
    const hemi = new HemisphereLight(0x99ccff, 0x222211, 0.8);
    const point = new PointLight(0xff8844, 4.0, 20, 2);
    point.position.set(0, 1, -4);
    const spot = new SpotLight(0x44ff88, 3.0, 30, Math.PI / 6, 0.2, 2);
    spot.position.set(1, 3, -5);
    const lights = [ambient, dir, hemi, point, spot];

    const dyn = dynamicLights(lights);
    expect(dyn).toBeInstanceOf(DynamicLightsNode);
    expect(DynamicLightsNode.type).toBe("DynamicLightsNode");
    expect(dyn.hasLights()).toBe(true);
    expect(dyn.getBuiltinLights().length).toBe(5);
    expect(dyn.customCacheKey()).toBeGreaterThan(0);
    compileTsl(dyn.setupLightsNode());
    dyn.setLights([]);
    expect(dyn.hasLights()).toBe(false);
    compileTsl(dyn.setupLightsNode());

    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
    camera.position.set(0, 1, 5);
    camera.lookAt(0, 1, -4);
    camera.updateMatrixWorld(true);

    const clustered = clusteredLights(lights);
    expect(clustered).toBeInstanceOf(ClusteredLightsNode);
    expect(ClusteredLightsNode.type).toBe("ClusteredLightsNode");
    expect(clustered.getBuiltinLights().length).toBe(5);
    clustered.setSize(1280, 720);
    clustered.updateSize(640, 360);
    clustered.updateBefore({ camera });
    expect(clustered.getClusterLightCount()).toBeGreaterThan(0);
    expect(clustered.packedClusters.length).toBeGreaterThan(4);
    expect(clustered.customCacheKey()).toBeGreaterThan(0);
    compileTsl(clustered.setupLights());
    clustered.setLights([]);
    clustered.updateBefore({});
    expect(clustered.getClusterLightCount()).toBe(0);
    clustered.dispose();
  });

  it("packs and evaluates LightProbeGridNode over native LightProbeGrid", () => {
    expect(ATLAS_PADDING).toBe(1);
    expect(LightProbeGridNode.type).toBe("LightProbeGridNode");

    const nativeGrid = new NativeLightProbeGrid(10, 6, 10, 2, 2, 2);
    nativeGrid.intensity = 1.5;
    nativeGrid.coefficients.fill(0.25);

    const gridNode = new LightProbeGridNode(nativeGrid);
    gridNode.update();
    expect(gridNode.packedData.length).toBeGreaterThan(4);
    expect(gridNode.packedData[0]).toBe(1);
    compileTsl(gridNode.setup());

    const irradiance = lightProbeGridIrradiance(
      nativeGrid,
      vec3(0, 1, 0),
      vec3(0, 1, 0),
    );
    compileTsl(irradiance);

    const compatGrid = {
      width: 4,
      height: 4,
      depth: 4,
      intensity: 0.8,
      resolution: new Vector3(1, 1, 1),
      coefficients: new Float32Array(27).fill(0.4),
    };
    const fallbackNode = new LightProbeGridNode(compatGrid);
    fallbackNode.update();
    compileTsl(fallbackNode.setup());
  });
});

describe("compat tsl/display/* core functions and environment sampler", () => {
  it("compiles bleach, sepia, circle, and all CRT helpers to GLSL and WGSL", () => {
    const color = vec4(0.6, 0.4, 0.2, 1.0);
    const uv = vec2(0.5, 0.5);

    compileTsl(bleach(color));
    compileTsl(bleach(color, 0.5));
    compileTsl(sepia(color));
    compileTsl(circle());
    compileTsl(circle(uv, 0.4, 0.05));

    const distorted = barrelUV(uv, 0.2);
    compileTsl(distorted);
    compileTsl(barrelMask(distorted));
    compileTsl(scanlines(uv, 240, 0.15));
    compileTsl(vignette(uv, 0.6, 2.0));
    compileTsl(colorBleeding(color, 0.12));
    compileTsl(colorBleeding(vec3(0.5, 0.5, 0.5)));
  });

  it("compiles boxBlur, hashBlur, radialBlur, depthAwareBlend, depthAwareBlur, lensDirt, and motionBlur", () => {
    const sampleColor = (u) => vec4(u.x, u.y, 0.5, 1.0);
    const sampleDepth = (u) => u.x.add(u.y).mul(0.5);
    const color = vec4(0.7, 0.5, 0.3, 1.0);

    compileTsl(boxBlur(color));
    compileTsl(
      boxBlur(sampleColor, { size: 2, separation: 1.5, uv: vec2(0.5, 0.5) }),
    );
    compileTsl(hashBlur(color, 0.02));
    compileTsl(hashBlur(sampleColor, 0.03, { repeats: 6, uv: vec2(0.3, 0.7) }));
    compileTsl(radialBlur(color));
    compileTsl(
      radialBlur(sampleColor, {
        count: 4,
        weight: 0.4,
        center: vec2(0.5, 0.5),
        uv: vec2(0.25, 0.25),
      }),
    );

    compileTsl(
      depthAwareBlend(color, vec4(0.1, 0.2, 0.3, 1), float(0.2), float(0.8)),
    );
    compileTsl(
      depthAwareBlend(color, vec4(0.1, 0.2, 0.3, 1), float(0.2), float(0.22), {
        threshold: 0.05,
        strength: 0.8,
      }),
    );

    compileTsl(depthAwareBlur(color, float(0.5)));
    compileTsl(
      depthAwareBlur(sampleColor, sampleDepth, {
        radius: 2,
        depthThreshold: 0.1,
        uv: vec2(0.5, 0.5),
      }),
    );

    compileTsl(lensDirt(color, vec4(0.4, 0.3, 0.2, 1)));
    compileTsl(
      lensDirt(color, vec4(0.4, 0.3, 0.2, 1), vec4(1.0, 0.8, 0.6, 1), {
        intensity: 1.2,
        threshold: 0.1,
      }),
    );

    compileTsl(motionBlur(color, vec2(0.02, -0.01)));
    compileTsl(
      motionBlur(sampleColor, vec2(0.05, 0.02), {
        numSamples: 6,
        uv: vec2(0.5, 0.5),
      }),
    );
  });

  it("builds importance-sampled environment tables and compiles BRDF, MIS, and reflection nodes", () => {
    const pixels = new Uint8Array(4 * 2 * 4);
    for (let i = 0; i < 8; i++) {
      pixels[i * 4] = 40 + i * 25;
      pixels[i * 4 + 1] = 80 + i * 15;
      pixels[i * 4 + 2] = 160;
      pixels[i * 4 + 3] = 255;
    }
    const envTex = new DataTexture(pixels, 4, 2);
    const ise = new ImportanceSampledEnvironment();
    ise.updateFrom(envTex);
    expect(ise.width).toBe(4);
    expect(ise.height).toBe(2);
    expect(ise.marginalCdf.length).toBe(2);
    expect(ise.conditionalCdf.length).toBe(8);
    expect(ise.marginalCdf[1]).toBeCloseTo(1, 5);

    compileTsl(
      ise.sampleEnvironmentBRDF(vec3(0, 1, 0), vec3(0, 0, 1), float(0.25)),
    );
    compileTsl(
      ise.sampleEnvironmentMIS(
        vec3(0, 1, 0),
        vec3(0, 0, 1),
        float(0.5),
        vec2(0.3, 0.7),
      ),
    );
    compileTsl(ise.sampleReflect(vec3(0, 1, 0), float(0.2)));

    ise.clear();
    expect(ise.width).toBe(0);
    ise.updateFrom(null);
    expect(ise.width).toBe(0);
    compileTsl(ise.sampleReflect(vec3(0, 1, 0)));
    ise.dispose();
  });
});
