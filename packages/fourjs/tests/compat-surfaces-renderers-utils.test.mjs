import { expect, it, vi } from "vitest";
import { liveRenderTargetCount, renderTargetMemoryBytes } from "@fourjs/render";
import * as F from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";
import { Reflector } from "../src/compat/addons/objects/Reflector.js";
import { Refractor } from "../src/compat/addons/objects/Refractor.js";
import { Water } from "../src/compat/addons/objects/Water.js";
import { Water as Water2 } from "../src/compat/addons/objects/Water2.js";
import { ReflectorForSSRPass } from "../src/compat/addons/objects/ReflectorForSSRPass.js";
import {
  CSS2DObject,
  CSS2DRenderer,
} from "../src/compat/addons/renderers/CSS2DRenderer.js";
import {
  CSS3DObject,
  CSS3DRenderer,
  CSS3DSprite,
} from "../src/compat/addons/renderers/CSS3DRenderer.js";
import { AsciiEffect } from "../src/compat/addons/effects/AsciiEffect.js";
import { TextureHelper } from "../src/compat/addons/helpers/TextureHelper.js";
import { LightProbeHelper } from "../src/compat/addons/helpers/LightProbeHelper.js";
import { ShadowMapViewer } from "../src/compat/addons/utils/ShadowMapViewer.js";
import { SceneOptimizer } from "../src/compat/addons/utils/SceneOptimizer.js";
import {
  Flow,
  InstancedFlow,
} from "../src/compat/addons/modifiers/CurveModifier.js";

const memory = () => [liveRenderTargetCount(), renderTargetMemoryBytes()];

function fakeElement(tag = "div") {
  const attrs = new Map();
  const children = [];
  const doc = {
    createElement: (t) => fakeElement(t),
  };
  const el = {
    tagName: tag.toUpperCase(),
    style: {
      position: "",
      userSelect: "",
      display: "",
      transform: "",
      transformOrigin: "",
      zIndex: "",
      overflow: "",
      width: "",
      height: "",
      pointerEvents: "",
      transformStyle: "",
      fontFamily: "",
      fontSize: "",
      lineHeight: "",
      letterSpacing: "",
      whiteSpace: "",
      color: "",
      backgroundColor: "",
    },
    textContent: "",
    parentNode: null,
    ownerDocument: doc,
    children,
    append(...nodes) {
      for (const n of nodes) {
        n.parentNode = el;
        children.push(n);
      }
    },
    remove() {
      if (el.parentNode) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx >= 0) el.parentNode.children.splice(idx, 1);
        el.parentNode = null;
      }
    },
    setAttribute(name, value) {
      attrs.set(name, value);
    },
    getAttribute(name) {
      return attrs.get(name) ?? null;
    },
  };
  return el;
}

function mockRenderer() {
  const renderCalls = [];
  const effectCalls = [];
  return {
    renderCalls,
    effectCalls,
    renderer: {
      capabilities: {
        backend: "webgl",
        floatRenderTargets: true,
        maxTextureSize: 8192,
      },
      native: {
        disposed: false,
        initialized: true,
        capabilities: {
          backend: "webgl",
          floatRenderTargets: true,
          maxTextureSize: 8192,
        },
        render: vi.fn((scene, viewports, _extra, target) => {
          renderCalls.push({ scene, viewports, target });
        }),
        renderEffect: vi.fn((pass) => {
          effectCalls.push(pass);
        }),
        readPixels: vi.fn(async (target) => {
          const w = target?.width ?? 4;
          const h = target?.height ?? 4;
          return new Uint8Array(w * h * 4).fill(200);
        }),
      },
      setSize: vi.fn(),
      getSize: (out) => out.set(16, 16),
      render: vi.fn(),
    },
  };
}

it("resolves all 13 new surface, renderer, effect, helper, utility, and modifier routes with exact r187 exports", async () => {
  const routes = threeAliases("fourJS");
  const expected = {
    "objects/Reflector.js": ["Reflector"],
    "objects/Refractor.js": ["Refractor"],
    "objects/Water.js": ["Water"],
    "objects/Water2.js": ["Water"],
    "objects/ReflectorForSSRPass.js": ["ReflectorForSSRPass"],
    "renderers/CSS2DRenderer.js": ["CSS2DObject", "CSS2DRenderer"],
    "renderers/CSS3DRenderer.js": [
      "CSS3DObject",
      "CSS3DRenderer",
      "CSS3DSprite",
    ],
    "effects/AsciiEffect.js": ["AsciiEffect"],
    "helpers/TextureHelper.js": ["TextureHelper"],
    "helpers/LightProbeHelper.js": ["LightProbeHelper"],
    "utils/ShadowMapViewer.js": ["ShadowMapViewer"],
    "utils/SceneOptimizer.js": ["SceneOptimizer"],
    "modifiers/CurveModifier.js": ["Flow", "InstancedFlow"],
  };
  for (const [subpath, exportsList] of Object.entries(expected)) {
    const key = `three/addons/${subpath}`;
    const target = routes[key];
    expect(target).toBe(`fourJS/compat/addons/${subpath}`);
    const mod = await import(/* @vite-ignore */ target);
    expect(Object.keys(mod).sort()).toEqual(exportsList);
  }
}, 30000);

it("Reflector, Refractor, ReflectorForSSRPass, Water, and Water2 wrap native planar surfaces and free GPU targets", () => {
  const before = memory();
  const { renderer, renderCalls, effectCalls } = mockRenderer();
  const scene = new F.Scene();
  const camera = new F.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const plane = new F.PlaneGeometry(4, 4);
  const normalMap = new F.DataTexture(
    new Uint8Array([128, 128, 255, 255]),
    1,
    1,
  );

  const reflector = new Reflector(plane, {
    textureWidth: 16,
    textureHeight: 16,
    color: 0x8899aa,
  });
  scene.add(reflector);
  expect(reflector.getRenderTarget().width).toBe(16);
  expect(reflector.capture(renderer, scene, camera)).toBe(true);
  expect(renderCalls.length).toBeGreaterThanOrEqual(1);
  scene.remove(reflector);
  reflector.dispose();

  const refractor = new Refractor(plane, {
    textureWidth: 16,
    textureHeight: 16,
  });
  scene.add(refractor);
  expect(refractor.capture(renderer, scene, camera)).toBe(true);
  scene.remove(refractor);
  refractor.dispose();

  const ssrRef = new ReflectorForSSRPass(plane, {
    textureWidth: 16,
    textureHeight: 16,
    maxDistance: 50,
  });
  scene.add(ssrRef);
  expect(ssrRef.capture(renderer, scene, camera)).toBe(true);
  expect(effectCalls.length).toBeGreaterThanOrEqual(1);
  scene.remove(ssrRef);
  ssrRef.dispose();

  const ocean = new Water(plane, {
    textureWidth: 16,
    textureHeight: 16,
    waterNormals: normalMap,
    waterColor: 0x001e0f,
    sunColor: 0xffffff,
  });
  scene.add(ocean);
  ocean.material.uniforms.time.value = 1.5;
  expect(ocean.capture(renderer, scene, camera)).toBe(true);
  scene.remove(ocean);
  ocean.dispose();

  const flowWater = new Water2(plane, {
    textureWidth: 16,
    textureHeight: 16,
    normalMap0: normalMap,
    normalMap1: normalMap,
    flowDirection: new F.Vector2(1, 0),
  });
  scene.add(flowWater);
  expect(flowWater.capture(renderer, scene, camera, 0.5)).toBe(true);
  scene.remove(flowWater);
  flowWater.dispose();

  normalMap.dispose();
  plane.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});

it("CSS2DRenderer and CSS3DRenderer project compat CSS objects and clean up mounted elements", () => {
  const scene = new F.Scene();
  const camera = new F.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  const host2d = fakeElement("div");
  const r2d = new CSS2DRenderer({ element: host2d });
  r2d.setSize(200, 100);
  expect(r2d.getSize()).toEqual({ width: 200, height: 100 });
  const el2d = fakeElement("span");
  const obj2d = new CSS2DObject(el2d);
  scene.add(obj2d);
  r2d.render(scene, camera);
  expect(el2d.parentNode).toBe(host2d);
  expect(el2d.style.transform).toContain("translate(");
  r2d.dispose();
  expect(el2d.parentNode).toBeNull();

  const host3d = fakeElement("div");
  const r3d = new CSS3DRenderer({ element: host3d });
  r3d.setSize(200, 100);
  const el3d = fakeElement("div");
  const obj3d = new CSS3DObject(el3d);
  const elSprite = fakeElement("div");
  const spr3d = new CSS3DSprite(elSprite);
  scene.add(obj3d, spr3d);
  r3d.render(scene, camera);
  expect(el3d.style.transform).toContain("matrix3d(");
  expect(elSprite.style.transform).toContain("matrix3d(");
  r3d.dispose();
  expect(el3d.parentNode).toBeNull();
  scene.dispose();
  camera.dispose();
});

it("AsciiEffect, TextureHelper, LightProbeHelper, ShadowMapViewer, SceneOptimizer, and CurveModifier Flow work natively", async () => {
  const before = memory();
  const { renderer } = mockRenderer();
  const scene = new F.Scene();
  const camera = new F.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5);

  const asciiHost = fakeElement("div");
  const ascii = new AsciiEffect(renderer, " .:-=+*#%@", {
    resolution: 0.5,
    domElement: asciiHost,
  });
  ascii.setSize(8, 8);
  const asciiText = await ascii.renderAsync(scene, camera);
  expect(typeof asciiText).toBe("string");
  expect(asciiText.length).toBeGreaterThan(0);
  ascii.dispose();

  const tex = new F.DataTexture(new Uint8Array(16).fill(255), 2, 2);
  const texHelper = new TextureHelper(tex, 2, 2);
  expect(texHelper.isObject3D).toBe(true);
  texHelper.dispose();
  tex.dispose();

  const probe = new F.LightProbe();
  probe.sh.coefficients[0].set(1, 0.5, 0.25);
  const probeHelper = new LightProbeHelper(probe, 1);
  expect(probeHelper.isObject3D).toBe(true);
  probeHelper.update();
  probeHelper.dispose();
  probe.dispose();

  const light = new F.DirectionalLight(0xffffff, 1);
  const smv = new ShadowMapViewer(light);
  smv.position.set(10, 10);
  smv.size.set(64, 64);
  smv.update();
  smv.render(renderer);
  smv.dispose();
  light.dispose();

  const opt = new SceneOptimizer(scene);
  expect(opt.toBatchedMesh()).toBe(scene);
  opt.dispose();

  const boxGeo = new F.BoxGeometry(0.5, 0.5, 0.5);
  const mat = new F.MeshStandardMaterial();
  const mesh = new F.Mesh(boxGeo, mat);
  const curve = new F.CatmullRomCurve3([
    new F.Vector3(0, 0, 0),
    new F.Vector3(2, 0, 0),
    new F.Vector3(4, 2, 0),
  ]);
  const flow = new Flow(mesh);
  flow.updateCurve(0, curve);
  const xBefore = flow.object3D.geometry.attributes.position.array[0];
  flow.moveAlongCurve(0.25);
  const xAfter = flow.object3D.geometry.attributes.position.array[0];
  expect(xAfter).not.toBe(xBefore);

  const instFlow = new InstancedFlow(2, 1, boxGeo, mat);
  instFlow.updateCurve(0, curve);
  instFlow.setCurve(0, 0);
  instFlow.moveIndividualAlongCurve(0, 0.2);
  expect(instFlow.object3D.isObject3D).toBe(true);

  mesh.dispose();
  boxGeo.dispose();
  mat.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});
