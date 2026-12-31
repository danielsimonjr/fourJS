import { describe, expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  ShaderGraphBuilder,
  SHADER_VIEWPORT_DEPTH_SAMPLER,
  analyzeShaderGraph,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";
import {
  BundleGroup,
  ClippingGroup,
  CubeTexture,
  DataTexture,
  DepthTexture,
  IndirectStorageBufferAttribute,
  LineDashedNodeMaterial,
  Matrix3,
  MeshBasicNodeMaterial,
  MeshPhongNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  NodeMaterial,
  NodeMaterialObserver,
  NodeUtils,
  OrthographicCamera,
  Plane,
  PostProcessing,
  QuadMesh,
  Storage3DTexture,
  StorageArrayTexture,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
  StorageTexture,
  TSL,
  UnsignedByteType,
  Vector3,
} from "../src/compat/webgpu.js";
import {
  BasicPointShadowFilter,
  BasicShadowFilter,
  Break,
  Color4,
  Continue,
  CubeRenderTarget,
  Discard,
  Fn,
  If,
  LTC_Evaluate,
  LTC_Evaluate_Volume,
  LTC_Uv,
  Loop,
  PCFShadowFilter,
  PointShadowFilter,
  VSMShadowFilter,
  billboarding,
  builtinAOContext,
  builtinGIContext,
  builtinShadowContext,
  color,
  cubeTexture,
  debug,
  defined,
  float,
  fog,
  frameGroup,
  getConstNodeType,
  getTextureIndex,
  getTextureType,
  getTypeFromLength,
  hashArray,
  hashString,
  isArrayAsParameter,
  materialAlphaTest,
  materialClearcoat,
  materialClearcoatRoughness,
  materialColor,
  materialEmissive,
  materialEnvIntensity,
  materialIOR,
  materialLineDashOffset,
  materialLineDashSize,
  materialLineGapSize,
  materialLineScale,
  materialLineWidth,
  materialMetalness,
  materialNormal,
  materialOpacity,
  materialPointSize,
  materialReference,
  materialRotation,
  materialRoughness,
  materialShininess,
  materialSpecular,
  materialSpecularColor,
  materialSpecularIntensity,
  objectGroup,
  pmremTexture,
  range,
  reference,
  refractVector,
  refractView,
  renderGroup,
  sample,
  sharedUniformGroup,
  texture,
  uniformGroup,
  uv,
  vec2,
  vec3,
  vec4,
  viewportLinearDepth,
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

describe("three/webgpu core exports", () => {
  it("exposes the TSL namespace and shared constructors", () => {
    expect(typeof TSL).toBe("object");
    expect(TSL.Loop).toBe(Loop);
    expect(TSL.Color4).toBe(Color4);
    expect(TSL.QuadMesh).toBe(QuadMesh);
    expect(TSL.CubeRenderTarget).toBe(CubeRenderTarget);
    expect(TSL.NodeMaterial).toBe(NodeMaterial);
    expect(TSL.NodeMaterialObserver).toBe(NodeMaterialObserver);
    expect(TSL.NodeUtils).toBe(NodeUtils);
  });

  it("constructs QuadMesh with the r187 fullscreen triangle and renders via a renderer", async () => {
    const material = new MeshBasicNodeMaterial({ color: 0xff0000 });
    const quad = new QuadMesh(material);
    expect(quad.isQuadMesh).toBe(true);
    expect(quad.frustumCulled).toBe(false);
    expect(quad.camera).toBeInstanceOf(OrthographicCamera);
    expect(Array.from(quad.geometry.getAttribute("position").array)).toEqual([
      -1, 3, 0, -1, -1, 0, 3, -1, 0,
    ]);
    expect(Array.from(quad.geometry.getAttribute("uv").array)).toEqual([
      0, 2, 0, 0, 2, 0,
    ]);

    const calls = [];
    const fakeRenderer = {
      render(scene, camera) {
        calls.push(["sync", scene, camera]);
      },
      async renderAsync(scene, camera) {
        calls.push(["async", scene, camera]);
      },
    };
    quad.render(fakeRenderer);
    await quad.renderAsync(fakeRenderer);
    expect(calls).toEqual([
      ["sync", quad, quad.camera],
      ["async", quad, quad.camera],
    ]);
    quad.dispose();
    material.dispose();
  });

  it("builds and updates PostProcessing with outputNode and outputColorTransform", async () => {
    const calls = [];
    const fakeRenderer = {
      toneMapping: 0,
      toneMappingExposure: 1,
      outputColorSpace: "srgb",
      render(scene, camera) {
        calls.push(["sync", scene, camera]);
      },
      async renderAsync(scene, camera) {
        calls.push(["async", scene, camera]);
      },
    };
    const pp = new PostProcessing(fakeRenderer, vec4(0.25, 0.5, 0.75, 1));
    expect(pp.outputColorTransform).toBe(true);
    expect(pp.needsUpdate).toBe(true);
    pp.render();
    expect(pp.needsUpdate).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toBeInstanceOf(QuadMesh);
    expect(calls[0][1].material).toBeInstanceOf(NodeMaterial);
    // Compile the generated native material to confirm valid graph + GLSL/WGSL
    const graph = calls[0][1].material.native.graph;
    expect(emitShaderGraphGlsl(graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(graph).code).toBeTruthy();

    pp.outputColorTransform = false;
    pp.outputNode = vec4(1, 0, 0, 1);
    pp.needsUpdate = true;
    await pp.renderAsync();
    expect(calls).toHaveLength(2);
    pp.dispose();
  });

  it("constructs ClippingGroup, BundleGroup, storage attributes, storage textures, and NodeMaterialObserver", () => {
    const clip = new ClippingGroup();
    const plane = new Plane(new Vector3(0, 1, 0), -1);
    clip.clippingPlanes.push(plane);
    clip.clipIntersection = true;
    clip.clipShadows = true;
    expect(clip.isClippingGroup).toBe(true);
    expect(clip.enabled).toBe(true);
    const clipCopy = clip.clone();
    expect(clipCopy.isClippingGroup).toBe(true);
    expect(clipCopy.clippingPlanes).toHaveLength(1);
    expect(clipCopy.clipIntersection).toBe(true);
    expect(clipCopy.clipShadows).toBe(true);

    const bundle = new BundleGroup();
    expect(bundle.isBundleGroup).toBe(true);
    expect(bundle.static).toBe(true);
    expect(bundle.version).toBe(0);
    bundle.needsUpdate = true;
    expect(bundle.version).toBe(1);

    const storageAttr = new StorageBufferAttribute(4, 3);
    expect(storageAttr.isStorageBufferAttribute).toBe(true);
    expect(storageAttr.array).toBeInstanceOf(Float32Array);
    expect(storageAttr.array.length).toBe(12);
    expect(storageAttr.count).toBe(4);
    expect(storageAttr.itemSize).toBe(3);

    const storageFromArray = new StorageBufferAttribute(
      new Int32Array([1, 2, 3, 4]),
      2,
    );
    expect(storageFromArray.array).toBeInstanceOf(Int32Array);
    expect(storageFromArray.count).toBe(2);

    const instStorage = new StorageInstancedBufferAttribute(3, 4);
    expect(instStorage.isStorageInstancedBufferAttribute).toBe(true);
    expect(instStorage.isInstancedBufferAttribute).toBe(true);
    expect(instStorage.rate).toBe("instance");
    expect(instStorage.array.length).toBe(12);

    const indirect = new IndirectStorageBufferAttribute(5, 1);
    expect(indirect.isIndirectStorageBufferAttribute).toBe(true);
    expect(indirect.isStorageBufferAttribute).toBe(true);
    expect(indirect.array).toBeInstanceOf(Uint32Array);
    expect(indirect.count).toBe(5);

    const tex2d = new StorageTexture(8, 4);
    expect(tex2d.isStorageTexture).toBe(true);
    expect(tex2d.image.width).toBe(8);
    expect(tex2d.image.height).toBe(4);
    expect(tex2d.generateMipmaps).toBe(false);
    tex2d.setSize(16, 16);
    expect(tex2d.image.width).toBe(16);

    const tex3d = new Storage3DTexture(4, 4, 4);
    expect(tex3d.isStorageTexture).toBe(true);
    expect(tex3d.isStorage3DTexture).toBe(true);
    expect(tex3d.image.depth).toBe(4);
    tex3d.setSize(8, 8, 2);
    expect(tex3d.image.depth).toBe(2);

    const texArr = new StorageArrayTexture(4, 4, 3);
    expect(texArr.isStorageTexture).toBe(true);
    expect(texArr.isStorageArrayTexture).toBe(true);
    expect(texArr.image.depth).toBe(3);

    const mat = new MeshStandardNodeMaterial({ roughness: 0.4 });
    const observer = new NodeMaterialObserver();
    expect(observer.observe(mat).refresh).toBe(false);
    mat.roughness = 0.8;
    const obs = observer.observe(mat);
    expect(obs.refresh).toBe(true);
    expect(obs.changed).toContain("roughness");
    mat.dispose();
  });
});

describe("three/tsl Color4, Loop, Break, Continue, Discard", () => {
  it("supports Color4 with alpha channel operations", () => {
    const c = new Color4(0.2, 0.4, 0.6, 0.8);
    expect(c.isColor4).toBe(true);
    expect(c.isColor).toBe(true);
    expect([c.r, c.g, c.b, c.a]).toEqual([0.2, 0.4, 0.6, 0.8]);
    const copy = c.clone();
    expect(copy).toBeInstanceOf(Color4);
    expect(copy.a).toBe(0.8);
    copy.set(1, 0.5, 0.25, 0.5);
    expect([copy.r, copy.g, copy.b, copy.a]).toEqual([1, 0.5, 0.25, 0.5]);
    const def = new Color4(0xff0000);
    expect(def.a).toBe(1);
  });

  it("evaluates bounded Loop, Break, and Continue accurately with runtime branches", () => {
    const sumLoop = Fn(([stopAt]) => {
      const total = float(0).toVar();
      const count = float(0).toVar();
      Loop(6, ({ i }) => {
        If(i.equal(2), () => {
          Continue();
        });
        If(i.greaterThan(stopAt.sub(0.5)), () => {
          Break();
        });
        total.addAssign(i);
        count.addAssign(1);
      });
      return vec4(total, count, 0, 1);
    });
    const graph = compileScreen(sumLoop(uv().x));
    // stopAt = 5: i = 0, 1, (skip 2), 3, 4 -> total = 8, count = 4
    expect(sampleScreen(graph, 5)).toEqual([8, 4, 0, 1]);
    // stopAt = 3: i = 0, 1, (skip 2), break at 3 -> total = 1, count = 2
    expect(sampleScreen(graph, 3)).toEqual([1, 2, 0, 1]);
    // stopAt = 0: break immediately -> total = 0, count = 0
    expect(sampleScreen(graph, 0)).toEqual([0, 0, 0, 1]);

    // Writes BEFORE Break()/Continue() inside the same If() branch must be
    // preserved, while writes AFTER Break()/Continue() must be skipped.
    const preBreakWrite = Fn(([target]) => {
      const found = float(-1).toVar();
      const afterBreak = float(0).toVar();
      const skipped = float(0).toVar();
      const afterContinue = float(0).toVar();
      Loop(5, ({ i }) => {
        If(i.equal(1), () => {
          skipped.addAssign(10);
          Continue();
          afterContinue.assign(99);
        });
        If(i.equal(target), () => {
          found.assign(i.mul(2));
          Break();
          afterBreak.assign(99);
        });
      });
      return vec4(found, afterBreak, skipped, afterContinue);
    });
    const preBreakGraph = compileScreen(preBreakWrite(uv().x));
    expect(sampleScreen(preBreakGraph, 3)).toEqual([6, 0, 10, 0]);
    expect(sampleScreen(preBreakGraph, 0)).toEqual([0, 0, 0, 0]);
  });

  it("rejects multi-axis Loop when total unrolled iterations exceed the ceiling", () => {
    expect(() =>
      compileScreen(
        Fn(() => {
          Loop(32, 32, () => {});
          return 1;
        })(),
      ),
    ).toThrow(/ceiling/);
  });

  it("supports Loop config objects and nested multi-index loops", () => {
    const configLoop = Fn(() => {
      const acc = float(0).toVar();
      Loop({ start: 1, end: 5, type: "float" }, ({ i }) => {
        acc.addAssign(i);
      });
      const nested = float(0).toVar();
      Loop(2, 3, ({ i, j }) => {
        nested.addAssign(i.mul(10).add(j));
      });
      return vec4(acc, nested, 0, 1);
    });
    const graph = compileScreen(configLoop());
    // 1+2+3+4 = 10; (0+1+2) + (10+11+12) = 36
    expect(sampleScreen(graph, 0)).toEqual([10, 36, 0, 1]);

    // Also verify typed integer loop compiles cleanly to both GLSL and WGSL
    const intLoop = Fn(() => {
      const acc = float(0).toVar();
      Loop({ start: 1, end: 4, type: "int" }, ({ i }) => {
        acc.addAssign(i.toFloat());
      });
      return vec4(acc, 0, 0, 1);
    });
    const intGraph = compileScreen(intLoop());
    expect(
      intGraph.nodes.some((n) => n.kind === "constant" && n.value[0] === 3),
    ).toBe(true);
  });

  it("rejects Break/Continue outside Loop and Loop outside Fn", () => {
    expect(() => Loop(2, () => {})).toThrow(/active Fn/);
    expect(() => Break()).toThrow(/active Fn/);
    expect(() => Continue()).toThrow(/active Fn/);
    expect(() =>
      compileScreen(
        Fn(() => {
          Break();
          return 1;
        })(),
      ),
    ).toThrow(/Loop/);
    expect(() =>
      compileScreen(
        Fn(() => {
          Continue();
          return 1;
        })(),
      ),
    ).toThrow(/Loop/);
  });

  it("applies Discard via native coverage output with conditional branches", () => {
    const b1 = new NodeMaterialBuilder();
    const fn1 = Fn(() => {
      If(uv().x.lessThan(0.5), () => {
        Discard();
      });
      return vec4(1, 0, 0, 1);
    });
    const g1 = compileSurface(fn1(), b1);
    expect(g1.coverage).toBeTypeOf("number");

    const b2 = new NodeMaterialBuilder();
    const fn2 = Fn(() => {
      Discard(uv().x.lessThan(0.5));
      return vec4(0, 1, 0, 1);
    });
    const g2 = compileSurface(fn2(), b2);
    expect(g2.coverage).toBeTypeOf("number");
  });
});

describe("three/tsl material accessors, reference, fog, lighting, shadow, and utility nodes", () => {
  it("reads live material properties via materialColor, materialRoughness, materialMetalness, etc.", () => {
    const mat = new MeshPhysicalNodeMaterial({
      color: 0xff0000,
      opacity: 0.5,
      transparent: true,
      roughness: 0.25,
      metalness: 0.75,
      emissive: 0x00ff00,
      emissiveIntensity: 0.5,
      ior: 1.4,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
      specularIntensity: 0.8,
      specularColor: 0x0000ff,
      alphaTest: 0.15,
    });
    mat.fragmentNode = vec4(
      materialColor.r.add(materialRoughness),
      materialMetalness.add(materialOpacity),
      materialIOR.add(materialClearcoat).add(materialClearcoatRoughness),
      materialSpecularIntensity
        .add(materialAlphaTest)
        .add(materialEmissive.g)
        .add(materialSpecularColor.b)
        .add(materialEnvIntensity)
        .add(materialNormal.z.mul(0)),
    );
    const native = mat.native;
    expect(emitShaderGraphGlsl(native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();
    expect(native.reflection.uniforms.length).toBeGreaterThanOrEqual(8);

    const phong = new MeshPhongNodeMaterial({
      specular: 0x336699,
      shininess: 64,
    });
    phong.fragmentNode = vec4(
      materialSpecular,
      materialShininess
        .add(materialPointSize.mul(0))
        .add(materialRotation.mul(0)),
    );
    expect(emitShaderGraphGlsl(phong.native.graph).fragment).toBeTruthy();

    const dashed = new LineDashedNodeMaterial({
      dashSize: 4,
      gapSize: 2,
      scale: 1.5,
      dashOffset: 0.5,
    });
    dashed.fragmentNode = vec4(
      materialLineDashSize,
      materialLineGapSize,
      materialLineScale.add(materialLineDashOffset),
      materialLineWidth,
    );
    expect(emitShaderGraphGlsl(dashed.native.graph).fragment).toBeTruthy();
    mat.dispose();
    phong.dispose();
    dashed.dispose();
  });

  it("supports reference(), materialReference(), range(), and uniformGroup()", () => {
    const state = { settings: { gain: 0.75 } };
    const mat = new MeshBasicNodeMaterial({ color: 0xffffff });
    mat.colorNode = vec3(
      reference("settings.gain", "float", state),
      materialReference("opacity", "float"),
      0.25,
    );
    const native = mat.native;
    expect(emitShaderGraphGlsl(native.graph).fragment).toBeTruthy();
    expect(emitShaderGraphWgsl(native.graph).code).toBeTruthy();

    const gRange = compileSurface(vec4(range(0.25, 0.75), 0, 0, 1));
    expect(gRange.nodes.length).toBeGreaterThan(0);

    const grp = uniformGroup("custom");
    expect(grp.name).toBe("custom");
    expect(grp.shared).toBe(false);
    const shared = sharedUniformGroup("shared");
    expect(shared.shared).toBe(true);
    expect(frameGroup.name).toBe("frame");
    expect(renderGroup.name).toBe("render");
    expect(objectGroup.name).toBe("object");
    mat.dispose();
  });

  it("supports fog, billboarding, pmremTexture, viewportLinearDepth, refractView, refractVector", () => {
    const f = fog(color(0x808080), 0.5);
    expect(f.isFogNode).toBe(true);
    const fogGraph = compileScreen(vec4(f.colorNode, f));
    expect(sampleScreen(fogGraph, 0)[3]).toBeCloseTo(0.5, 5);

    const bSurf = new NodeMaterialBuilder();
    bSurf.output.clipPosition = billboarding().build(bSurf);
    bSurf.output.color = vec4(refractView, 1).build(bSurf);
    const gBill = bSurf.graph();
    expect(emitShaderGraphGlsl(gBill).vertex).toBeTruthy();
    expect(emitShaderGraphWgsl(gBill).code).toBeTruthy();

    const gRefract = compileSurface(vec4(refractVector, 1));
    expect(gRefract.nodes.length).toBeGreaterThan(0);

    const face = new DataTexture(new Uint8Array(4), 1, 1);
    const cube = new CubeTexture([face, face, face, face, face, face]);
    const gPmrem = compileSurface(vec4(pmremTexture(cube, null, 0.5), 1));
    expect(analyzeShaderGraph(gPmrem).reflection.textures).toHaveLength(1);

    const gDepth = compileScreen(vec4(viewportLinearDepth, 0, 0, 1));
    expect(
      analyzeShaderGraph(gDepth).reflection.textures.some(
        (t) => t.name === SHADER_VIEWPORT_DEPTH_SAMPLER,
      ),
    ).toBe(true);
    const gDepthSurface = compileSurface(vec4(viewportLinearDepth, 0, 0, 1));
    expect(
      analyzeShaderGraph(gDepthSurface).reflection.textures.some(
        (t) => t.name === SHADER_VIEWPORT_DEPTH_SAMPLER,
      ),
    ).toBe(true);
  });

  it("supports LTC helpers, shadow filters, sample, debug, defined, and builtin lighting contexts", () => {
    const ltcUvGraph = compileScreen(
      vec4(
        LTC_Uv({
          N: vec3(0, 0, 1),
          V: vec3(0, 0, 1),
          roughness: 0.5,
        }),
        0,
        1,
      ),
    );
    const expectedU = 0.5 * (63 / 64) + 0.5 / 64;
    const expectedV = 0.5 / 64;
    const [u, v] = sampleScreen(ltcUvGraph, 0);
    expect(u).toBeCloseTo(expectedU, 5);
    expect(v).toBeCloseTo(expectedV, 5);

    const gLtc = compileScreen(
      vec4(
        LTC_Evaluate({
          N: vec3(0, 0, 1),
          V: vec3(0, 0, 1),
          P: vec3(0, 0, 0),
          mInv: new Matrix3(),
          p0: vec3(-1, -1, 1),
          p1: vec3(1, -1, 1),
          p2: vec3(1, 1, 1),
          p3: vec3(-1, 1, 1),
        }),
        1,
      ),
    );
    expect(gLtc.nodes.length).toBeGreaterThan(10);

    const gLtcVol = compileScreen(
      vec4(
        LTC_Evaluate_Volume({
          P: vec3(0, 0, 0),
          p0: vec3(-1, -1, 1),
          p1: vec3(1, -1, 1),
          p2: vec3(1, 1, 1),
          p3: vec3(-1, 1, 1),
        }),
        1,
      ),
    );
    expect(gLtcVol.nodes.length).toBeGreaterThan(10);

    const depthTex = new DepthTexture(4, 4);
    const depthNode = texture(depthTex);
    const gBasicShadow = compileSurface(
      vec4(
        BasicShadowFilter({
          depthTexture: depthNode,
          shadowCoord: vec3(0.5, 0.5, 0.5),
        }),
        VSMShadowFilter({
          depthTexture: depthNode,
          shadowCoord: vec3(0.5, 0.5, 0.5),
        }),
        PCFShadowFilter({
          depthTexture: depthNode,
          shadowCoord: vec3(0.5, 0.5, 0.5),
          shadow: { radius: 2, mapSize: { x: 4, y: 4 } },
        }),
        1,
      ),
    );
    expect(gBasicShadow.nodes.length).toBeGreaterThan(0);

    const cubeFace = new DataTexture(new Uint8Array(4), 1, 1);
    const cubeTex = new CubeTexture([
      cubeFace,
      cubeFace,
      cubeFace,
      cubeFace,
      cubeFace,
      cubeFace,
    ]);
    const cubeNode = cubeTexture(cubeTex);
    const gPointShadow = compileSurface(
      vec4(
        BasicPointShadowFilter({
          depthTexture: cubeNode,
          bd3D: vec3(0, 0, 1),
          dp: 0.5,
        }),
        PointShadowFilter({
          depthTexture: cubeNode,
          bd3D: vec3(0, 0, 1),
          distance: 2,
          shadow: {
            radius: 2,
            mapSize: { x: 4, y: 4 },
            bias: 0,
            camera: { near: 0.5, far: 10 },
          },
        }),
        0,
        1,
      ),
    );
    expect(gPointShadow.nodes.length).toBeGreaterThan(0);

    const reports = [];
    const gSample = compileScreen(
      vec4(
        debug(
          sample((coord) => coord.x.mul(2), vec2(0.25, 0.5)),
          (report) => reports.push(report),
        ),
        defined(float(1)),
        0,
        1,
      ),
    );
    expect(reports).toHaveLength(1);
    expect(sampleScreen(gSample, 0)).toEqual([0.5, 1, 0, 1]);

    const aoCtx = builtinAOContext(float(0.5));
    const giCtx = builtinGIContext(float(0.5), vec3(0.2, 0.2, 0.2));
    const lightToken = {};
    const shadowCtx = builtinShadowContext(float(0.25), lightToken);
    expect(typeof aoCtx.getAO).toBe("function");
    expect(typeof giCtx.getGI).toBe("function");
    expect(typeof shadowCtx.getShadow).toBe("function");
  });

  it("provides deterministic TSL NodeUtils helpers", () => {
    expect(hashString("hello")).toBe(hashString("hello"));
    expect(hashString("hello")).not.toBe(hashString("world"));
    expect(hashArray([1, 2, 3])).toBe(hashArray([1, 2, 3]));
    expect(hashArray([1, 2, 3])).not.toBe(hashArray([1, 2, 4]));
    expect(getTypeFromLength(1)).toBe("float");
    expect(getTypeFromLength(2)).toBe("vec2");
    expect(getTypeFromLength(3)).toBe("vec3");
    expect(getTypeFromLength(4)).toBe("vec4");
    expect(getTypeFromLength(9)).toBe("mat3");
    expect(getTypeFromLength(16)).toBe("mat4");
    expect(getConstNodeType(1)).toBe("float");
    expect(getConstNodeType(true)).toBe("bool");
    expect(getConstNodeType(new Vector3())).toBe("vec3");
    expect(getTextureType(UnsignedByteType)).toBe("float");
    expect(getTextureIndex(0)).toBe(0);
    expect(isArrayAsParameter([1, 2])).toBe(true);
    expect(isArrayAsParameter(1)).toBe(false);
    expect(NodeUtils.hashString).toBe(hashString);
  });
});
