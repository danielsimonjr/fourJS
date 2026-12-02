import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderBumpMap,
  shaderDirectionToFaceDirection,
  shaderMeshNormals,
  shaderNegateOnBackSide,
  shaderNormalMap,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  Texture,
  createShaderPropertyUpdates,
  createShaderTransformReader,
  setShaderDrawHooks,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  BumpMapNode,
  FrontFacingNode,
  NormalMapNode,
  bumpMap,
  directionToFaceDirection,
  faceDirection,
  float,
  frontFacing,
  negateOnBackSide,
  normalMap,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

const width = 24;
const height = 24;

function makeMapBytes() {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      data.set([48 + 9 * x, 56 + 8 * y, 232, 255], 4 * (16 * y + x));
  return data;
}

function makeBumpBytes() {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const h = Math.round(110 + 10 * x + 6 * y);
      data.set([h, 0, 0, 255], 4 * (16 * y + x));
    }
  return data;
}

function nativeMapMaterial(op, textures, uniforms, side, mapName, scale) {
  const b = new NodeMaterialBuilder();
  const materialSide =
    side === "back" ? "back" : side === "double" ? "double" : "front";
  const viewPosition = b.interpolate(
    b
      .uniform("modelView", "mat4")
      .multiply(b.vec4(b.attribute("position"), 1))
      .swizzle("xyz"),
  );
  const normals = shaderMeshNormals(b, {
    viewPosition,
    viewMatrix: b.uniform("cameraView", "mat4"),
    modelViewNormal: b.uniform("normalView", "mat3"),
    side: materialSide,
  });
  const texUv = b.uv();
  let packedNormal;
  if (op === "bumpMap" || op === "BumpMapNode") {
    packedNormal = shaderBumpMap(
      b,
      (at) => b.sampler(mapName, at).swizzle("x"),
      {
        scale: b.uniform("bumpScale", "float"),
        positionView: viewPosition,
        normalView: normals.view,
        uv: texUv,
        side: materialSide,
      },
    );
    uniforms.bumpScale = [scale];
  } else {
    packedNormal = shaderNormalMap(b, b.sampler(mapName, texUv), {
      scale: b.uniform("normalScale", "vec2"),
      positionView: viewPosition,
      normalView: normals.view,
      uv: texUv,
      side: materialSide,
    });
    uniforms.normalScale = [scale, scale];
  }
  const half = b.constant(0.5);
  b.output.color = b.vec4(packedNormal.multiply(half).add(half), 1);
  const material = b.build({
    textures: { [mapName]: textures.__map },
    uniforms,
    side: materialSide,
  });
  const readers = {
    modelView: createShaderTransformReader("modelView"),
    normalView: createShaderTransformReader("normalView"),
    cameraView: ({ view }) => view.camera.viewMatrix,
  };
  const transformUniforms = Object.fromEntries(
    material.reflection.uniforms
      .filter(({ name }) => name in readers)
      .map(({ name }) => [name, readers[name]]),
  );
  setShaderDrawHooks(material, {
    object: createShaderPropertyUpdates({ uniforms: transformUniforms }),
  });
  return material;
}

function referenceMapMaterial(op, tex, scale, side) {
  const material = new T.MeshBasicNodeMaterial({
    side:
      side === "back"
        ? T.BackSide
        : side === "double"
          ? T.DoubleSide
          : T.FrontSide,
  });
  const sample = texture(tex);
  let normalNode;
  if (op === "bumpMap") normalNode = bumpMap(sample, uniform(scale));
  else if (op === "BumpMapNode")
    normalNode = new BumpMapNode(sample, uniform(scale));
  else if (op === "normalMap")
    normalNode = normalMap(sample, vec2(scale, scale));
  else normalNode = new NormalMapNode(sample, vec2(scale, scale));
  material.fragmentNode = vec4(normalNode.mul(0.5).add(0.5), 1);
  return material;
}

function nativeFacingMaterial(op, side) {
  const b = new NodeMaterialBuilder();
  const direction = b.constant([0, 0.7, 0.3]);
  let scalar;
  if (op === "faceDirection") scalar = b.faceDirection();
  else if (op === "FrontFacingNode")
    scalar = b
      .builtin("frontFacing")
      .multiply(b.constant(2))
      .subtract(b.constant(1));
  else if (op === "negateOnBackSide")
    scalar = shaderNegateOnBackSide(b, direction, side).swizzle("y");
  else scalar = shaderDirectionToFaceDirection(b, direction, side).swizzle("y");
  b.output.color = b.vec4(scalar, 0, 0, 1);
  const materialSide =
    side === "back" ? "back" : side === "double" ? "double" : "front";
  return b.build({ side: materialSide });
}

function referenceFacingMaterial(op, side) {
  const material = new T.MeshBasicNodeMaterial({
    side:
      side === "back"
        ? T.BackSide
        : side === "double"
          ? T.DoubleSide
          : T.FrontSide,
  });
  const direction = vec3(0, 0.7, 0.3);
  let scalar;
  if (op === "faceDirection") scalar = faceDirection;
  else if (op === "FrontFacingNode")
    scalar = float(new FrontFacingNode()).mul(2).sub(1);
  else if (op === "negateOnBackSide") scalar = negateOnBackSide(direction).y;
  else scalar = directionToFaceDirection(direction).y;
  material.fragmentNode = vec4(scalar, 0, 0, 1);
  return material;
}

async function compareDraw(
  native,
  ref,
  gpu,
  nativeMat,
  refMat,
  geometry,
  oracle,
) {
  const target = new RenderTarget({ width, height, format: "rgba16float" });
  const rt = new T.RenderTarget(width, height, { type: T.HalfFloatType });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 4,
    aspect: 1,
    near: 0.1,
    far: 40,
  });
  camera.position.set(0, 0, 6);
  const tc = new T.PerspectiveCamera(45, 1, 0.1, 40);
  tc.position.set(0, 0, 6);
  const view = createFullscreenViewport(camera);
  const scene = new Scene();
  scene.add(new Mesh(geometry, nativeMat));
  resolveWorldTransforms(scene);
  const rs = new T.Scene();
  rs.add(new T.Mesh(oracle, refMat));
  const original = oracle.material;
  try {
    ref.setSize(width, height);
    native.render(scene, [view], undefined, target);
    ref.setRenderTarget(rt);
    ref.render(rs, tc);
    const actual = new Float32Array(await native.readPixels(target));
    const bytes = await ref.readRenderTargetPixelsAsync(
      rt,
      0,
      0,
      width,
      height,
    );
    let max = 0;
    let centerActual = 0;
    let centerRef = 0;
    const cx = (width * 3) / 8;
    const cy = (height * 3) / 8;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const offset = 4 * (y * width + x);
        const refOffset = 4 * ((gpu ? height - 1 - y : y) * width + x);
        const channels = [0, 1, 2];
        for (const c of channels) {
          const a = actual[offset + c];
          const r = T.DataUtils.fromHalfFloat(bytes[refOffset + c]);
          max = Math.max(max, Math.abs(a - r));
        }
        if (x === cx && y === cy) {
          centerActual = actual[offset];
          centerRef = T.DataUtils.fromHalfFloat(bytes[refOffset]);
        }
      }
    return { max, centerActual, centerRef };
  } finally {
    oracle.material = original;
    target.dispose();
    rt.dispose();
  }
}

window.shaderBumpNormalProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const mapBytes = makeMapBytes();
  const bumpBytes = makeBumpBytes();
  const normalTex = new Texture({
      width: 16,
      height: 16,
      data: mapBytes,
      filter: "linear",
    }),
    bumpTex = new Texture({
      width: 16,
      height: 16,
      data: bumpBytes,
      filter: "linear",
    });
  const rNormal = new T.DataTexture(mapBytes, 16, 16);
  rNormal.magFilter = rNormal.minFilter = T.LinearFilter;
  rNormal.needsUpdate = true;
  const rBump = new T.DataTexture(bumpBytes, 16, 16);
  rBump.magFilter = rBump.minFilter = T.LinearFilter;
  rBump.needsUpdate = true;
  const positions = new Float32Array([-2, -2, 0, 2, -2, 0, -2, 2, 0, 2, 2, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
  const indices = new Uint16Array([0, 1, 2, 1, 3, 2]);
  const geometry = new BufferGeometry({ positions, normals, uvs, indices });
  const oracle = new T.BufferGeometry()
    .setAttribute("position", new T.BufferAttribute(positions, 3))
    .setAttribute("normal", new T.BufferAttribute(normals, 3))
    .setAttribute("uv", new T.BufferAttribute(uvs, 2))
    .setIndex(new T.BufferAttribute(indices, 1));
  const rows = [];
  try {
    for (const side of ["front", "double"]) {
      for (const [op, tex, mapName, scale] of [
        ["bumpMap", rBump, "bumpMap", 0.035],
        ["BumpMapNode", rBump, "bumpMap", 0.035],
        ["normalMap", rNormal, "normalMap", 0.55],
        ["NormalMapNode", rNormal, "normalMap", 0.55],
      ]) {
        const textures = { __map: op.startsWith("bump") ? bumpTex : normalTex };
        const uniforms = {};
        const nativeMat = nativeMapMaterial(
          op,
          textures,
          uniforms,
          side,
          mapName,
          scale,
        );
        const refMat = referenceMapMaterial(op, tex, scale, side);
        try {
          const { max, centerActual, centerRef } = await compareDraw(
            native,
            ref,
            gpu,
            nativeMat,
            refMat,
            geometry,
            oracle,
          );
          rows.push({
            kind: "map",
            op,
            side,
            max,
            centerActual,
            centerRef,
          });
        } finally {
          nativeMat.dispose();
          refMat.dispose();
        }
      }
    }
    for (const side of ["front", "double", "back"]) {
      for (const op of [
        "faceDirection",
        "FrontFacingNode",
        "negateOnBackSide",
        "directionToFaceDirection",
      ]) {
        const nativeMat = nativeFacingMaterial(op, side);
        const refMat = referenceFacingMaterial(op, side);
        try {
          const { max, centerActual, centerRef } = await compareDraw(
            native,
            ref,
            gpu,
            nativeMat,
            refMat,
            geometry,
            oracle,
          );
          rows.push({
            kind: "facing",
            op,
            side,
            max,
            centerActual,
            centerRef,
          });
        } finally {
          nativeMat.dispose();
          refMat.dispose();
        }
      }
    }
    return rows;
  } finally {
    geometry.dispose();
    oracle.dispose();
    normalTex.dispose();
    bumpTex.dispose();
    native.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderBumpNormal = "ready";
