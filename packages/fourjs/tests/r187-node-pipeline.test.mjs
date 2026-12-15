import { RectAreaLightTexturesLib } from "three/addons/lights/RectAreaLightTexturesLib.js";
import * as T from "three/webgpu";
import { expect, it } from "vitest";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";
import {
  NodeMaterialBuilder,
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderGetRoughness,
  shaderDFGLUT,
  shaderNormalMap,
  shaderTextureBicubicLevel,
  shaderLtcUv,
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
  shaderBumpMap,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";

function nativeGraph() {
  const b = new NodeMaterialBuilder(),
    uv = b.uv();
  const diffuse = b.sampler("albedo", uv).swizzle("xyz");
  const normal = shaderNormalMap(b, b.sampler("normal", uv));
  const roughness = shaderGetRoughness(b, {
    roughness: b.sampler("roughness", uv).swizzle("y"),
    normalViewGeometry: b.attribute("normal"),
  });
  const metalness = b.sampler("metalness", uv).swizzle("z");
  const emissive = b.sampler("emissive", uv).swizzle("xyz");
  const direction = b.uniform("view", "vec3");
  const spec = shaderBrdfGgx(b, {
    normalView: normal,
    lightDirection: b.uniform("light", "vec3"),
    f0: b.constant([0.04, 0.04, 0.04]).mix(diffuse, metalness),
    f90: 1,
    roughness,
    viewDirection: direction,
  });
  const ambient = shaderDFGLUT(b, {
    roughness,
    dotNV: normal.dot(direction).saturate(),
  });
  const shaded = shaderBrdfLambert(b, {
    diffuseColor: diffuse.multiply(metalness.oneMinus()),
  })
    .add(spec)
    .add(emissive)
    .add(ambient.swizzle("xxx"));
  b.output.color = b.vec4(shaded, 1);

  return b.graph();
}

// Build actual r187 shader stages offline. No GPU submission is involved.
// Disable optional device features and skip only the renderer's cache of
// shared bind groups. The node builders still construct and sort the groups.
function compile(webgpu, material, lights, shadows = false) {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 64, height: 64, style: {} },
    forceWebGL: !webgpu,
  });
  renderer.hasCompatibility = () => false;
  renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: (group) => group };
  const mesh = new T.Mesh(new T.BoxGeometry(), material);
  if (shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    mesh.receiveShadow = true;
    for (const light of lights) light.castShadow = true;
  }
  const b = webgpu
    ? new T.WGSLNodeBuilder(mesh, renderer)
    : new T.GLSLNodeBuilder(mesh, renderer);
  b.scene = new T.Scene();
  b.camera = new T.PerspectiveCamera();
  b.lightsNode = new T.LightsNode();
  b.lightsNode.setLights(lights);
  b.build();
  expect(b.lightsNode.getLights()).toEqual(lights);
  expect(b.lightsNode.getBuiltinLights()).toEqual(lights);
  expect(b.getHash()).toContain(b.fragmentShader);
  expect(b.getBindings().length).toBeGreaterThan(0);
  return b;
}

function buildStandard(webgpu) {
  const material = new T.MeshStandardMaterial({
    map: new T.Texture(),
    normalMap: new T.Texture(),
    roughnessMap: new T.Texture(),
    metalnessMap: new T.Texture(),
    emissiveMap: new T.Texture(),
  });
  const lights = [
    new T.DirectionalLight(),
    new T.AmbientLight(),
    new T.HemisphereLight(),
    new T.PointLight(),
    new T.SpotLight(),
  ];
  const b = compile(webgpu, material, lights);
  const references = b.updateNodes.filter(
    (n) => n.isMaterialReferenceNode || n instanceof T.MaterialReferenceNode,
  );
  expect(references.map((ref) => ref.property)).toEqual(
    expect.arrayContaining([
      "normalMap",
      "metalnessMap",
      "roughnessMap",
      "map",
      "emissiveMap",
    ]),
  );
  return b.fragmentShader;
}

function comparedChannels(three, native) {
  for (const key of ["Metalness", "Roughness"]) {
    const [, sample, channel] = three.match(
      new RegExp(key + " = .*?([a-zA-Z0-9]+)\\.([xyz]) "),
    );
    expect(three).toContain(sample + " = texture");
    const [, ours] = native.match(
      new RegExp(
        "(n[0-9]+)[^=\\n]* = texture(?:Sample)?\\([st]_" +
          key.toLowerCase() +
          ",",
      ),
    );
    expect(native).toContain("= " + ours + "." + channel + ";");
  }
}

it("checks standard material sampler channels, normal derivatives and GGX terms in GLSL and WGSL", () =>
  withObservedMethods(
    {
      AmbientLightNode: "setup",
      AnalyticLightNode: "getHash getLightVector setup setupDirectRectArea",
      AttributeNode:
        "generate generateNodeType getAttributeName getContextAttribute getHash getShared isCacheable",
      BypassNode: "generate generateNodeType isCacheable",
      CodeNode: "generate getIncludes isCacheable",
      ConstNode: "generateConst",
      ContextNode: "getFlowContextData",
      DirectionalLightNode: "setupDirect",
      FunctionCallNode: "generate generateNodeType",
      FunctionNode: "generate generateNodeType getInputs getNodeFunction",
      HemisphereLightNode: "setup",
      LightingContextNode: "getContext setup",
      LightsNode:
        "getBuiltinLights getHash getLightNodes getLights isCacheable setLights setup setupDirectLight setupLights setupLightsNode",
      MaterialNode: "getCache getColor getFloat getTexture isCacheable setup",
      Node: "bypass call onObjectUpdate onRenderUpdate toVarying",
      NodeBuilder:
        "addFlow addInclude addSubBuild buildFunctionNode buildUpdateNodes flowChildNode flowNode flowNodeFromShaderStage flowShaderNode getAttribute getAttributesArray getBindGroupArray getBindings getCodeFromNode getCodes getComponentTypeFromTexture getFlowData getHash getNodeUniform getOutputType getSignature getVaryingFromNode hasGeometryAttribute isDeterministic isFlatShading isOpaque needsToWorkingColorSpace prebuild removeSubBuild sortBindingGroups",
      NormalMapNode: "setup",
      Object3DNode: "generate generateNodeType isCacheable",
      ParameterNode: "generate getHash",
      PhysicalLightingModel:
        "ambientOcclusion computeMultiscattering direct finish indirect indirectDiffuse indirectSpecular start",
      PointLightNode: "setupDirect",
      SplitNode: "getScope",
      SpotLightNode: "getSpotAttenuation setupDirect",
      SubBuildNode: "build generateNodeType",
      TextureNode:
        "generate generateNodeType generateSnippet generateUV getBase getDefaultUV getInputType getTransformedUV getUniformHash setUpdateMatrix setup setupUV updateReference",
      VarNode: "build generate generateNodeType getArrayCount isCacheable",
      VaryingNode:
        "analyze generate generateNodeType getHash isCacheable setup setupVarying",
    },
    () => {
      const graph = nativeGraph();
      for (const webgpu of [false, true]) {
        const native = webgpu
          ? emitShaderGraphWgsl(graph).code
          : emitShaderGraphGlsl(graph).fragment;
        const three = buildStandard(webgpu);
        comparedChannels(three, native);
        // Five material maps and the DFG lookup. The native fixture models
        // one direct GGX term; it does not duplicate r187's full light loop.
        const sample = webgpu ? "textureSample(" : "texture(";
        expect(three.split(sample)).toHaveLength(7);
        expect(native.split(sample).length).toBe(three.split(sample).length);
        for (const term of [
          "0.045",
          "0.3183098861837907",
          "-5.55473",
          "6.98316",
          "exp2(",
          "cross(",
          "normalize(",
          ...(webgpu ? ["dpdx(", "dpdy("] : ["dFdx(", "dFdy("]),
        ]) {
          expect(three).toContain(term);
          expect(native).toContain(term);
        }
      }
    },
  ));

it("compares projected and point shadow PCF sample counts and disk rotation", () =>
  withObservedMethods(
    {
      AnalyticLightNode: "setupShadow setupShadowNode",
      CubeTextureNode: "generateUV getInputType setUpdateMatrix setupUV",
      ExpressionNode: "generate isCacheable",
      LoopNode: "generate getProperties getVarName isCacheable setup",
      Node: "dispose toInspector",
      NodeBuilder:
        "createBlock createCubeRenderTarget createRenderTarget getActiveStack",
      PointLightNode: "setupShadowNode",
      PointShadowNode:
        "getShadowFilterFn setupRenderTarget setupShadowCoord setupShadowFilter",
      ScreenNode: "generate generateNodeType isCacheable setup",
      ShadowBaseNode: "disposeShadowMaterial isCacheable setupShadowPosition",
      ShadowNode:
        "dispose setup setupRenderTarget setupShadow setupShadowCoord setupShadowFilter",
      StackNode: "If",
      TextureNode: "clone compare",
    },
    () => {
      const compiled = compile(
        true,
        new T.MeshStandardMaterial(),
        [new T.DirectionalLight(), new T.PointLight()],
        true,
      );
      const [planar, point] = compiled.updateBeforeNodes;
      expect(planar).toBeInstanceOf(T.ShadowNode);
      expect(point).toBeInstanceOf(T.PointShadowNode);
      try {
        const b = new NodeMaterialBuilder();
        const coord = b.uniform("coord", "vec3");
        const planarRead = shaderPcfShadowFilter(b, {
          depthTexture: "planar",
          shadowCoord: coord,
          radius: 1,
          mapSize: 512,
        });
        const pointRead = shaderPointShadowFilter(b, {
          depthTexture: "cube",
          bd3D: coord,
          distance: 10,
          radius: 1,
          mapSize: 512,
          near: 0.5,
          far: 500,
        });
        b.output.color = b.vec4(planarRead, pointRead, 0, 1);
        const three = compiled.fragmentShader;
        const { code } = emitShaderGraphWgsl(b.graph());
        const planarTaps = three.match(/step\( [^\n]*textureLoad\(/g).length;
        const pointTaps = Number(
          three.match(/for \( var i : i32 = 0; i < (\d+);/)[1],
        );
        expect(code.match(/textureSample\(t_planar,/g)).toHaveLength(
          planarTaps,
        );
        expect(code.match(/textureSample\(t_cube,/g)).toHaveLength(pointTaps);
        for (const token of ["2.399963229728653", "0.2"]) {
          expect(three).toContain(token);
          expect(code).toContain(token);
        }
      } finally {
        planar.dispose();
        point.dispose();
      }
    },
  ));

it("matches area-light LTC texel centres and the physical material transmission sampler", () =>
  withObservedMethods(
    {
      AnalyticLightNode: "setupDirect",
      ArrayElementNode: "generateNodeType",
      ExpressionNode: "generate isCacheable",
      LightsNode: "setupDirectRectAreaLight",
      LoopNode: "generate getProperties isCacheable setup",
      Node: "getElementType",
      NodeBuilder: "createBlock getActiveStack getElementType",
      PhysicalLightingModel: "directRectArea",
      RectAreaLightNode: "setupDirectRectArea",
      ScreenNode: "generate generateNodeType isCacheable setup",
      StackNode: "If addToStackBefore",
      TextureNode: "clone level sample size",
      TextureSizeNode: "generate isCacheable",
      ViewportTextureNode: "clone getTextureForReference updateReference",
    },
    () => {
      T.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());
      try {
        const source = new T.MeshPhysicalMaterial({
          clearcoat: 0.4,
          transmission: 0.3,
          iridescence: 0.1,
          sheen: 0.12,
        });
        const three = compile(true, source, [
          new T.RectAreaLight(),
          new T.DirectionalLight(),
        ]).fragmentShader;
        const b = new NodeMaterialBuilder();
        const uv = shaderLtcUv(b, {
          N: b.attribute("normal"),
          V: b.uniform("view", "vec3"),
          roughness: 0.5,
        });
        const transmission = shaderTextureBicubicLevel(b, "transmission", 0.5);
        b.output.color = transmission.add(b.sampler("ltc", uv));
        const { code } = emitShaderGraphWgsl(b.graph());
        for (const term of ["0.984375", "0.0078125", "sqrt("]) {
          expect(three).toContain(term);
          expect(code).toContain(term);
        }
        expect(three.match(/textureSampleLevel\(/g)).toHaveLength(8);
        expect(code.match(/textureSampleLevel\(/g)).toHaveLength(8);
      } finally {
        T.RectAreaLightNode.setLTC(null);
      }
    },
  ));

it("compares bump derivatives, light map, AO, emission and cube environment reads", () =>
  withObservedMethods(
    {
      AONode: "setup",
      ArrayElementNode: "generateNodeType",
      BasicEnvironmentNode: "setup",
      BasicLightMapNode: "setup",
      CubeMapNode: "setup updateBefore",
      CubeTextureNode:
        "generateUV getDefaultUV getInputType setUpdateMatrix setupUV",
      IESSpotLightNode: "getSpotAttenuation update",
      LightProbeNode: "setup",
      NodeBuilder: "getCache getCacheFromNode hasWriteUsage setCache",
      ProjectorLightNode: "getSpotAttenuation update",
      StackNode: "If",
      AnalyticLightNode: "update",
      BumpMapNode: "setup",
      FrontFacingNode: "generate isCacheable",
      HemisphereLightNode: "update",
      IrradianceNode: "setup",
      IsolateNode: "build generateNodeType",
      Node: "isolate",
      PhongLightingModel: "direct indirect",
      PointLightNode: "update",
      SpotLightNode: "update",
    },
    () => {
      for (const phong of [true, false]) {
        const maps = {
          map: new T.Texture(),
          lightMap: new T.Texture(),
          aoMap: new T.Texture(),
        };
        const source = phong
          ? new T.MeshPhongMaterial({
              ...maps,
              bumpMap: new T.Texture(),
              emissiveMap: new T.Texture(),
            })
          : new T.MeshBasicMaterial({ ...maps, envMap: new T.CubeTexture() });
        const lights = [
          new T.DirectionalLight(),
          new T.AmbientLight(),
          new T.HemisphereLight(),
          new T.PointLight(),
          new T.IESSpotLight(),
          new T.ProjectorLight(),
          new T.LightProbe(),
        ];
        const three = compile(true, source, lights);
        for (const entry of three.updateNodes) {
          if (!entry.light) continue;
          entry.update({ camera: three.camera, renderer: three.renderer });
          expect(entry.colorNode.value.toArray()).toEqual(
            entry.light.color.toArray(),
          );
        }
        const b = new NodeMaterialBuilder();
        const uv = b.uv();
        const lambert = shaderBrdfLambert(b, {
          diffuseColor: b.sampler("lightMap", uv).swizzle("xyz"),
        });
        const ambient = lambert.multiply(b.sampler("aoMap", uv).swizzle("x"));
        const color = b.sampler("albedo", uv).swizzle("xyz").multiply(ambient);
        const extra = phong
          ? shaderBumpMap(b, (at) => b.sampler("bump", at).swizzle("x")).add(
              b.sampler("emission", uv).swizzle("xyz"),
            )
          : b
              .sampler("environment", b.attribute("normal"), "cube")
              .swizzle("xyz");
        b.output.color = b.vec4(color.add(extra), 1);
        const { code } = emitShaderGraphWgsl(b.graph());
        const tokens = phong
          ? ["dpdx(", "dpdy(", "cross("]
          : ["texture_cube<f32>"];
        for (const term of ["0.3183098861837907", ...tokens]) {
          expect(three.fragmentShader).toContain(term);
          expect(code).toContain(term);
        }
        const reads = three.fragmentShader.match(/textureSample\(/g);
        expect(reads).toHaveLength(phong ? 7 : 4);
        expect(code.match(/textureSample\(/g)).toHaveLength(reads.length);
      }
    },
  ));
