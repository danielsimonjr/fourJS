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

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-bump-normal-page.json" with { type: "json" };
const recorded = recordedPage(recording);
const width = 24;
const height = 24;

function makeMapBytes() {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      data.set([48 + 9 * x, 56 + 8 * y, 232, 190 - 7 * x], 4 * (16 * y + x));
  return data;
}

function makeBumpBytes() {
  const data = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const wave = Math.sin((x / 15) * Math.PI) * Math.cos((y / 15) * Math.PI);
      const h = Math.round(128 + 100 * wave);
      data.set([h, 0, 0, 255], 4 * (16 * y + x));
    }
  return data;
}

function quadArrays(mode) {
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const push = (x0, x1, back) => {
    const base = positions.length / 3;
    positions.push(x0, -3, 0, x1, -3, 0, x0, 3, 0, x1, 3, 0);
    for (let i = 0; i < 4; i++) normals.push(0, 0, 1);
    const u0 = (x0 + 3) / 6;
    const u1 = (x1 + 3) / 6;
    uvs.push(u0, 0, u1, 0, u0, 1, u1, 1);
    if (back)
      indices.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    else indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  };
  if (mode === "split") {
    push(-3, 0, false);
    push(0, 3, true);
  } else push(-3, 3, mode === "back");
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

function nativeMapMaterial(
  op,
  textures,
  uniforms,
  side,
  mapName,
  scale,
  unpackNormalMode,
) {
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
      unpackNormalMode,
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

function nativeFacingMaterial(op, side) {
  const b = new NodeMaterialBuilder();
  const texUv = b.uv();
  const ramp = texUv
    .swizzle("x")
    .multiply(b.constant(0.6))
    .add(b.constant(0.25));
  const direction = b.vec3(
    texUv.swizzle("x"),
    texUv.swizzle("y").multiply(b.constant(0.55)).add(b.constant(0.3)),
    b.constant(0.2),
  );
  let scalar;
  if (op === "faceDirection") scalar = b.faceDirection().multiply(ramp);
  else if (op === "FrontFacingNode")
    scalar = b
      .builtin("frontFacing")
      .multiply(b.constant(2))
      .subtract(b.constant(1))
      .multiply(ramp);
  else if (op === "negateOnBackSide")
    scalar = shaderNegateOnBackSide(b, direction, side).swizzle("y");
  else scalar = shaderDirectionToFaceDirection(b, direction, side).swizzle("y");
  b.output.color = b.vec4(scalar, 0, 0, 1);
  const materialSide =
    side === "back" ? "back" : side === "double" ? "double" : "front";
  return b.build({ side: materialSide });
}

async function compareDraw(group, native, nativeMat, geometry) {
  const target = new RenderTarget({ width, height, format: "rgba16float" });
  const camera = new PerspectiveCamera({
    fieldOfView: Math.PI / 4,
    aspect: 1,
    near: 0.1,
    far: 40,
  });
  camera.position.set(0, 0, 6);
  const view = createFullscreenViewport(camera);
  const scene = new Scene();
  scene.add(new Mesh(geometry, nativeMat));
  resolveWorldTransforms(scene);
  try {
    native.render(scene, [view], undefined, target);
    const actual = new Float32Array(await native.readPixels(target));
    // Linear floats, bottom row first.
    const expected = recorded(group);
    let max = 0,
      covered = 0,
      nearClear = 0,
      centerActual = 0,
      centerRef = 0;
    let lowX = Infinity,
      highX = -Infinity,
      lowY = Infinity,
      highY = -Infinity;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const offset = 4 * (y * width + x);
        if (actual[offset + 3] > 0.5 && expected[offset + 3] > 0.5) {
          covered += 1;
          let peak = 0;
          for (const c of [0, 1, 2]) {
            const a = actual[offset + c];
            const r = expected[offset + c];
            max = Math.max(max, Math.abs(a - r));
            peak = Math.max(peak, Math.abs(a), Math.abs(r));
            if (c === 0) {
              lowX = Math.min(lowX, a, r);
              highX = Math.max(highX, a, r);
            }
            if (c === 1) {
              lowY = Math.min(lowY, a, r);
              highY = Math.max(highY, a, r);
            }
          }
          if (peak < 0.04) nearClear += 1;
        }
        if (x === width >> 1 && y === height >> 1) {
          centerActual = actual[offset];
          centerRef = expected[offset];
        }
      }
    return {
      max,
      centerActual,
      centerRef,
      covered,
      nearClear,
      spread: Math.max(highX - lowX, highY - lowY),
    };
  } finally {
    target.dispose();
  }
}

window.shaderBumpNormalProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const mapBytes = makeMapBytes();
  const bumpBytes = makeBumpBytes();
  const geometries = {};
  for (const mode of ["front", "back", "split"]) {
    geometries[mode] = new BufferGeometry(quadArrays(mode));
  }
  const rows = [];
  const trash = [];
  try {
    for (const side of ["front", "double"]) {
      for (const [op, bytes, mapName, scale, packing] of [
        ["bumpMap", bumpBytes, "bumpMap", 8],
        ["BumpMapNode", bumpBytes, "bumpMap", 8],
        ["normalMap", mapBytes, "normalMap", 1],
        ["NormalMapNode", mapBytes, "normalMap", 1, ""],
        ["NormalRGPacking", mapBytes, "normalMap", 0.65, "rg"],
        ["NormalGAPacking", mapBytes, "normalMap", 0.65, "ga"],
      ]) {
        const uniforms = {};
        const ownMap = new Texture({
          width: 16,
          height: 16,
          data: bytes.slice(),
          filter: "linear",
        });
        trash.push(ownMap);
        const nativeMat = nativeMapMaterial(
          op,
          { __map: ownMap },
          uniforms,
          side,
          mapName,
          scale,
          packing,
        );
        try {
          const stats = await compareDraw(
            `${gpu ? "webgpu" : "webgl"} ${op} ${side}`,
            native,
            nativeMat,
            geometries[side === "back" ? "back" : "front"],
          );
          rows.push({ kind: "map", op, side, ...stats });
        } finally {
          trash.push(nativeMat);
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
        try {
          const mode = side === "double" ? "split" : side;
          const stats = await compareDraw(
            `${gpu ? "webgpu" : "webgl"} ${op} ${side}`,
            native,
            nativeMat,
            geometries[mode],
          );
          rows.push({ kind: "facing", op, side, ...stats });
        } finally {
          trash.push(nativeMat);
        }
      }
    }
    return rows;
  } finally {
    for (const item of trash) item.dispose();
    for (const geometry of Object.values(geometries)) geometry.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderBumpNormal = "ready";
