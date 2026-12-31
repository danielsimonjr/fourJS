import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  ShaderGraphError,
  ShaderStackTrace,
  analyzeShaderGraph,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  BufferAttribute,
  CubeTexture,
  DataTexture,
  Euler,
  InstancedBufferAttribute,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  NodeAccess,
  NodeError,
  NodeShaderStage,
  NodeType,
  NodeUpdateType,
  Object3D,
  OrthographicCamera,
  PassNode,
  PerspectiveCamera,
  Plane,
  PostProcessing,
  QuadMesh,
  RTTNode,
  ReflectorNode,
  RenderOutputNode,
  RenderPipeline,
  RendererUtils,
  Scene,
  StackTrace,
  Storage3DTexture,
  StorageBufferAttribute,
  StorageTexture,
  ToonOutlinePassNode,
  Vector3,
  defaultBuildStages,
  defaultShaderStages,
  shaderStages,
  vectorComponents,
} from "../src/compat/webgpu.js";
import {
  ChainMap,
  Three_TSL,
  attributeArray,
  backgroundBlurriness,
  backgroundIntensity,
  backgroundRotation,
  buffer,
  bufferAttribute,
  clipping,
  clippingAlpha,
  convertToTexture,
  depthPass,
  dynamicBufferAttribute,
  float,
  hardwareClipping,
  inspect,
  instancedArray,
  instancedBufferAttribute,
  instancedDynamicBufferAttribute,
  label,
  materialAO,
  materialAnisotropy,
  materialAnisotropyVector,
  materialAttenuationColor,
  materialAttenuationDistance,
  materialClearcoatNormal,
  materialDiffuseRoughness,
  materialDispersion,
  materialEnvRotation,
  materialIridescence,
  materialIridescenceIOR,
  materialIridescenceThickness,
  materialLightMap,
  materialReflectivity,
  materialRefractionRatio,
  materialRetroreflectivity,
  materialSheen,
  materialSheenRoughness,
  materialSpecularStrength,
  materialThickness,
  materialTransmission,
  mergeContext,
  parameter,
  pass,
  passTexture,
  positionPrevious,
  property,
  referenceBuffer,
  reflector,
  rendererReference,
  replaceDefaultUV,
  rtt,
  setName,
  stack,
  storage,
  storageElement,
  storageTexture,
  storageTexture3D,
  subBuild,
  toonOutlinePass,
  uniformCubeTexture,
  uniformFlow,
  uniformTexture,
  userData,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  velocity,
  vertexStage,
} from "../src/compat/tsl.js";

function compileScreen(value, builder = new ShaderGraphBuilder("screen")) {
  builder.output.color = vec4(value).build(builder);
  const graph = builder.graph();
  const copy = JSON.parse(JSON.stringify(graph));
  expect(emitShaderGraphGlsl(copy).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(copy).code).toBeTruthy();
  return copy;
}

function compileSurface(value, builder = new NodeMaterialBuilder()) {
  builder.output.color = vec4(value).build(builder);
  const graph = builder.graph();
  const copy = JSON.parse(JSON.stringify(graph));
  expect(emitShaderGraphGlsl(copy).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(copy).code).toBeTruthy();
  return copy;
}

const sampleScreen = (graph, x, y = 0) =>
  evaluateScreenGraph(graph, { uv: [x, y] });

describe("three/webgpu & three/tsl node metadata, ChainMap, RenderPipeline, RendererUtils", () => {
  it("exposes NodeError, StackTrace, Three_TSL, and r187 node enums/constants", () => {
    expect(NodeError).toBe(ShaderGraphError);
    expect(StackTrace).toBe(ShaderStackTrace);
    expect(NodeAccess).toEqual({
      READ_ONLY: "readOnly",
      READ_WRITE: "readWrite",
      WRITE_ONLY: "writeOnly",
    });
    expect(NodeShaderStage.VERTEX).toBe("vertex");
    expect(NodeShaderStage.FRAGMENT).toBe("fragment");
    expect(NodeUpdateType.NONE).toBe("none");
    expect(NodeUpdateType.FRAME).toBe("frame");
    expect(NodeUpdateType.RENDER).toBe("render");
    expect(NodeUpdateType.OBJECT).toBe("object");
    expect(NodeType.FLOAT).toBe("float");
    expect(NodeType.VEC4).toBe("vec4");
    expect(NodeType.MAT4).toBe("mat4");
    expect(defaultBuildStages).toEqual(["setup", "analyze", "generate"]);
    expect(defaultShaderStages).toEqual(["fragment", "vertex"]);
    expect(shaderStages).toEqual(["fragment", "vertex"]);
    expect(vectorComponents).toEqual(["x", "y", "z", "w"]);
    expect(Three_TSL.pass).toBe(pass);
    expect(Three_TSL.storage).toBe(storage);
  });

  it("stores and deletes multi-key object chains in ChainMap", () => {
    const map = new ChainMap();
    const k1 = {};
    const k2 = {};
    const k3 = {};
    expect(map.get([k1, k2])).toBeUndefined();
    map.set([k1, k2], "alpha");
    map.set([k1, k3], "beta");
    expect(map.get([k1, k2])).toBe("alpha");
    expect(map.get([k1, k3])).toBe("beta");
    expect(map.delete([k1, k2])).toBe(true);
    expect(map.get([k1, k2])).toBeUndefined();
    expect(map.get([k1, k3])).toBe("beta");
    expect(map.delete([k1, k2])).toBe(false);
  });

  it("exposes RenderPipeline and RendererUtils state save/restore helpers", () => {
    const calls = [];
    const renderer = {
      toneMapping: 0,
      toneMappingExposure: 1,
      outputColorSpace: "srgb",
      autoClear: true,
      autoClearColor: true,
      autoClearDepth: true,
      autoClearStencil: true,
      clearColor: 0x112233,
      clearAlpha: 1,
      renderTarget: null,
      render(scene, camera) {
        calls.push([scene, camera]);
      },
      getClearColor(target) {
        return target.set(this.clearColor);
      },
      setClearColor(color, alpha = 1) {
        this.clearColor = color.getHex();
        this.clearAlpha = alpha;
      },
      getClearAlpha() {
        return this.clearAlpha;
      },
      setClearAlpha(a) {
        this.clearAlpha = a;
      },
      getRenderTarget() {
        return this.renderTarget;
      },
      setRenderTarget(t) {
        this.renderTarget = t;
      },
    };
    const pipeline = new RenderPipeline(renderer, vec4(0.1, 0.2, 0.3, 1));
    expect(pipeline).toBeInstanceOf(PostProcessing);
    pipeline.render();
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBeInstanceOf(QuadMesh);
    pipeline.dispose();

    const scene = new Scene();
    scene.overrideMaterial = null;
    const state = RendererUtils.resetRendererAndSceneState(renderer, scene);
    renderer.autoClear = false;
    renderer.clearAlpha = 0.25;
    scene.overrideMaterial = new MeshBasicNodeMaterial();
    RendererUtils.restoreRendererAndSceneState(renderer, scene, state);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.clearAlpha).toBe(1);
    expect(scene.overrideMaterial).toBeNull();
    scene.dispose();
  });
});

describe("three/tsl PassNode, ReflectorNode, RTTNode, RenderOutputNode", () => {
  it("constructs PassNode, depthPass, passTexture, and ToonOutlinePassNode backed by @fourjs/render", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    const colorPass = pass(scene, camera, { width: 8, height: 8 });
    expect(colorPass).toBeInstanceOf(PassNode);
    expect(colorPass.scope).toBe(PassNode.COLOR);
    colorPass.setResolutionScale(0.5);
    expect(colorPass.getResolutionScale()).toBe(0.5);
    colorPass.setSize(16, 16);
    expect(colorPass.renderTarget.width).toBe(8);
    expect(colorPass.renderTarget.height).toBe(8);

    const texNode = colorPass.getTextureNode();
    expect(texNode.isTextureNode).toBe(true);
    const directPassTex = passTexture(colorPass, colorPass.getTexture());
    expect(directPassTex.isTextureNode).toBe(true);
    const g = compileScreen(directPassTex);
    expect(analyzeShaderGraph(g).reflection.textures).toHaveLength(1);

    const depth = depthPass(scene, camera, { width: 4, height: 4 });
    expect(depth.scope).toBe(PassNode.DEPTH);

    const toon = toonOutlinePass(scene, camera, [0, 0, 0], 0.005, 0.8);
    expect(toon).toBeInstanceOf(ToonOutlinePassNode);
    expect(toon.thicknessNode).toBe(0.005);
    expect(toon.alphaNode).toBe(0.8);

    colorPass.dispose();
    depth.dispose();
    toon.dispose();
    camera.dispose();
    scene.dispose();
  });

  it("constructs ReflectorNode / reflector, RTTNode / rtt / convertToTexture, and RenderOutputNode", () => {
    const mirror = new Object3D();
    const refl = reflector({
      target: mirror,
      resolutionScale: 0.5,
      bounces: false,
    });
    expect(refl.isReflectorNode).toBe(true);
    expect(refl.reflector).toBeInstanceOf(ReflectorNode);
    expect(refl.reflector.resolutionScale).toBe(0.5);
    expect(refl.reflector.bounces).toBe(false);
    const reflGraph = compileSurface(refl);
    expect(
      analyzeShaderGraph(reflGraph).reflection.uniforms.some(
        (u) => u.name === "shaderReflectorProjection",
      ),
    ).toBe(true);
    refl.dispose();

    const rttNode = rtt(vec4(0.5, 0.25, 0.75, 1), 8, 8, {
      resolutionScale: 0.5,
      autoUpdate: false,
    });
    expect(rttNode).toBeInstanceOf(RTTNode);
    expect(rttNode.width).toBe(8);
    expect(rttNode.height).toBe(8);
    expect(rttNode.autoUpdate).toBe(false);
    expect(rttNode.resolutionScale).toBe(0.5);
    const converted = convertToTexture(vec4(1, 0, 0, 1), 4, 4);
    expect(converted).toBeInstanceOf(RTTNode);
    rttNode.dispose();
    converted.dispose();

    const outNode = new RenderOutputNode(vec4(0.5, 0.5, 0.5, 1), 4, "srgb");
    const outGraph = compileScreen(outNode.toNode());
    const [r, g, b, a] = sampleScreen(outGraph, 0);
    expect(r).toBeGreaterThan(0.5);
    expect(g).toBeGreaterThan(0.5);
    expect(b).toBeGreaterThan(0.5);
    expect(a).toBeCloseTo(1, 5);
  });
});

describe("three/tsl storage buffers, buffer attributes, background, velocity, clipping, and subBuild", () => {
  it("compiles and binds storage(), storageElement(), attributeArray(), instancedArray() to native ShaderStorageBuffer", () => {
    const attr = new StorageBufferAttribute(
      new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
      3,
    );
    const store = storage(attr, "vec3", 2);
    expect(store.isStorageBufferNode).toBe(true);
    const elem = storageElement(store, float(1));

    const mat = new MeshBasicNodeMaterial();
    mat.fragmentNode = vec4(elem, 1);
    const native = mat.native;
    expect(native.reflection.storage).toHaveLength(1);
    const bound = native.getStorage(native.reflection.storage[0].name);
    expect(bound).not.toBeNull();
    expect(Array.from(bound.data).map((v) => Number(v.toFixed(2)))).toEqual([
      0.1, 0.2, 0.3, 0.4, 0.5, 0.6,
    ]);
    expect(() => emitShaderGraphGlsl(native.graph)).toThrow(/WebGPU/);
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();

    const arrStore = attributeArray(4, "vec4");
    expect(arrStore.isStorageBufferNode).toBe(true);
    const instStore = instancedArray(3, "vec3");
    expect(instStore.isStorageBufferNode).toBe(true);

    const sTex2 = storageTexture(new StorageTexture(4, 4));
    expect(sTex2.isTextureNode).toBe(true);
    const sTex3 = storageTexture3D(new Storage3DTexture(2, 2, 2));
    expect(sTex3.isTextureNode).toBe(true);

    const buf = buffer([0.2, 0.4, 0.6], "float", 3);
    expect(buf.getArrayCount()).toBe(3);
    const gBuf = compileScreen(vec4(buf.element(1), 0, 0, 1));
    expect(
      evaluateScreenGraph(gBuf, {
        uv: [0, 0],
        uniforms: { fourValue0: 0.2, fourValue1: 0.4, fourValue2: 0.6 },
      })[0],
    ).toBeCloseTo(0.4, 5);

    mat.dispose();
  });

  it("supports bufferAttribute variants, uniformTexture, userData, rendererReference, referenceBuffer", () => {
    const ba = new BufferAttribute(new Float32Array([1, 2, 3]), 3);
    const iba = new InstancedBufferAttribute(new Float32Array([4, 5, 6]), 3);
    const gAttrs = compileSurface(
      vec4(
        bufferAttribute(ba)
          .add(dynamicBufferAttribute(ba))
          .add(instancedBufferAttribute(iba))
          .add(instancedDynamicBufferAttribute(iba)),
        1,
      ),
    );
    expect(
      analyzeShaderGraph(gAttrs).reflection.customAttributes.length,
    ).toBeGreaterThanOrEqual(4);

    const tex = new DataTexture(new Uint8Array(4), 1, 1);
    const cube = new CubeTexture([tex, tex, tex, tex, tex, tex]);
    expect(uniformTexture(tex).isTextureNode).toBe(true);
    expect(uniformCubeTexture(cube).isTextureNode).toBe(true);

    const obj = new Object3D();
    obj.userData.tint = 0.75;
    const host = { exposure: 1.25, weights: [0.25, 0.5] };
    const mat = new MeshBasicNodeMaterial();
    mat.fragmentNode = vec4(
      userData("tint", "float", obj),
      rendererReference("exposure", "float", host),
      referenceBuffer("weights", "float", 2, host).element(1),
      1,
    );
    expect(emitShaderGraphGlsl(mat.native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(mat.native.graph).code).toBeTruthy();
    mat.dispose();
  });

  it("supports background*, velocity, positionPrevious, clipping*, subBuild, property, and authoring helpers", () => {
    const mat = new MeshBasicNodeMaterial();
    mat.fragmentNode = vec4(
      backgroundIntensity.add(backgroundBlurriness),
      velocity.x.add(positionPrevious.x.mul(0)),
      backgroundRotation.mul(vec4(0, 1, 0, 0)).y,
      1,
    );
    const native = mat.native;
    expect(
      native.reflection.uniforms.some(
        (u) => u.name === "fourBackgroundIntensity",
      ),
    ).toBe(true);
    expect(
      native.reflection.uniforms.some((u) => u.name.startsWith("fourVelocity")),
    ).toBe(true);
    expect(emitShaderGraphGlsl(native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();
    mat.dispose();

    const plane = new Plane(new Vector3(0, 1, 0), 0);
    const bClip = new NodeMaterialBuilder();
    bClip.output.color = vec4(1, 0, 0, 1).build(bClip);
    clipping([plane]).build(bClip);
    expect(bClip.graph().coverage).toBeTypeOf("number");

    const bAlpha = new NodeMaterialBuilder();
    bAlpha.output.color = vec4(1, 0, 0, 1).build(bAlpha);
    clippingAlpha([plane]).build(bAlpha);
    expect(bAlpha.graph().coverage).toBeTypeOf("number");

    const bHw = new NodeMaterialBuilder();
    bHw.output.color = vec4(1, 0, 0, 1).build(bHw);
    hardwareClipping([plane]).build(bHw);
    expect(bHw.graph().clipDistances?.length).toBe(1);

    const p = property("float", "myProp");
    p.assign(0.5);
    const vp = varyingProperty("vec2", "myVary");
    vp.assign(uv());
    const param = parameter("float", "p0");
    const sub = subBuild(p.add(0.25), "albedo", "float");
    const stacked = stack([
      p,
      label(setName(inspect(uniformFlow(sub)), "s"), "lbl"),
    ]);
    const merged = mergeContext(vec2(1, 2), { overrideNodes: [] });
    const replaced = replaceDefaultUV(vec2(0.25, 0.75))(uv());
    const gSurface = compileSurface(vec4(vertexStage(vp), 0, 1));
    expect(gSurface.nodes.length).toBeGreaterThan(0);
    const g = compileScreen(
      vec4(stacked, param.add(0.1), merged.x.mul(0), replaced.y),
    );
    expect(sampleScreen(g, 0)[0]).toBeCloseTo(0.75, 5);
    expect(sampleScreen(g, 0)[3]).toBeCloseTo(0.75, 5);
  });
});

describe("three/tsl remaining physical material accessors", () => {
  it("compiles all 21 extended material* accessors against a live MeshPhysicalNodeMaterial", () => {
    const aoTex = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    const lightTex = new DataTexture(new Uint8Array([64, 128, 192, 255]), 1, 1);
    const mat = new MeshPhysicalNodeMaterial();
    mat.sheen = 0.5;
    mat.sheenRoughness = 0.4;
    mat.iridescence = 0.6;
    mat.iridescenceIOR = 1.3;
    mat.anisotropy = 0.5;
    mat.anisotropyRotation = 0.25;
    mat.transmission = 0.8;
    mat.thickness = 0.2;
    mat.attenuationDistance = 2.0;
    mat.dispersion = 0.1;
    mat.reflectivity = 0.5;
    mat.refractionRatio = 0.98;
    mat.envMapRotation = new Euler(0, 0.5, 0);
    mat.aoMap = aoTex;
    mat.aoMapIntensity = 0.75;
    mat.lightMap = lightTex;
    mat.lightMapIntensity = 1.25;

    mat.fragmentNode = vec4(
      materialSheen.r
        .add(materialSheenRoughness)
        .add(materialIridescence)
        .add(materialIridescenceIOR)
        .add(materialIridescenceThickness),
      materialAnisotropy
        .add(materialAnisotropyVector.x)
        .add(materialTransmission)
        .add(materialThickness)
        .add(materialAttenuationDistance),
      materialAttenuationColor.r
        .add(materialDispersion)
        .add(materialReflectivity)
        .add(materialRefractionRatio)
        .add(materialDiffuseRoughness)
        .add(materialRetroreflectivity)
        .add(materialSpecularStrength),
      materialAO
        .add(materialLightMap.g)
        .add(materialClearcoatNormal.z)
        .add(materialEnvRotation.mul(vec4(0, 1, 0, 0)).y),
    );
    const native = mat.native;
    expect(emitShaderGraphGlsl(native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();
    expect(native.reflection.textures.length).toBeGreaterThanOrEqual(2);
    mat.dispose();
  });
});
