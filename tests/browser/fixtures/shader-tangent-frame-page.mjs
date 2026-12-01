import { BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderCotangentFrame,
  shaderParallaxDirection,
  shaderParallaxUv,
  shaderAnisotropicBentNormal,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import {
  TBNViewMatrix,
  tangentViewFrame,
  bitangentViewFrame,
  parallaxDirection,
  parallaxUV,
  bentNormalView,
  anisotropy,
  anisotropyB,
  roughness,
  uv,
  vec2,
  vec3,
  vec4,
  Fn,
} from "three/tsl";

function nativeMaterial(mode, authored) {
  const b = new NodeMaterialBuilder();
  const p = b.attribute("position").subtract([0, 0, 4]),
    normal = b.attribute("normal").normalize(),
    texUv = b.uv();
  const view = b.constant([0, 0, 0]).subtract(p).normalize();
  const derived = shaderCotangentFrame(b, p, normal, texUv);
  const frame = authored
    ? b.matrixFromColumns(
        b.attribute("worldTangent"),
        b.attribute("worldBitangent"),
        normal,
      )
    : derived;
  const eye = shaderParallaxDirection(frame, view);
  let result;
  if (mode === "tangent") result = derived.multiply([1, 0, 0]);
  if (mode === "bitangent") result = derived.multiply([0, 1, 0]);
  if (mode === "basis") result = frame.multiply([0.3, 0.7, 0.1]);
  if (mode === "direction") result = eye;
  if (mode === "parallax")
    result = b.vec3(shaderParallaxUv(texUv, eye, [0.4, -0.2]), 0.05);
  if (mode === "bent")
    result = shaderAnisotropicBentNormal(
      b,
      normal,
      view,
      b.constant([0.6, 0.8, 0]),
      0.8,
      0.15,
    );
  b.output.color = b.vec4(result.multiply(0.26).add(0.431), 1);
  return b.build();
}
function referenceMaterial(mode) {
  const m = new T.MeshBasicNodeMaterial();
  const out = {
    tangent: tangentViewFrame,
    bitangent: bitangentViewFrame,
    basis: TBNViewMatrix.mul(vec3(0.3, 0.7, 0.1)),
    direction: parallaxDirection,
    parallax: vec3(parallaxUV(uv(), vec2(0.4, -0.2)).xy, 0.05),
    bent: Fn(() => {
      anisotropy.assign(0.8);
      roughness.assign(0.15);
      anisotropyB.assign(vec3(0.6, 0.8, 0));
      return bentNormalView;
    })(),
  }[mode];
  m.fragmentNode = vec4(out.mul(0.26).add(0.431), 1);
  return m;
}
window.shaderTangentFrameProbe = async function (gpu) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    forceWebGL: !gpu,
    canvas: document.createElement("canvas"),
  });
  await ref.init();
  const w = 8,
    h = 8;
  const out = new RenderTarget({ width: w, height: h }),
    rt = new T.RenderTarget(w, h);
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.1,
      far: 20,
    }),
    tc = new T.PerspectiveCamera(60, 1, 0.1, 20);
  camera.position.z = tc.position.z = 4;
  const view = createFullscreenViewport(camera);
  const result = [];
  try {
    ref.setSize(w, h);
    ref.setRenderTarget(rt);
    for (const profile of ["ordinary", "mirrored", "collapsed", "authored"]) {
      const oracleGeometry = new T.PlaneGeometry(6, 6),
        attr = oracleGeometry.attributes.uv;
      for (let i = 0; i < attr.count; i++) {
        const x = attr.getX(i),
          y = attr.getY(i);
        if (profile === "mirrored")
          attr.setXY(i, 0.1 + y * 1.7 - x * 0.2, 0.7 + x * 0.8);
        if (profile === "collapsed") attr.setXY(i, 0.25, 0.25);
      }
      if (profile === "authored") {
        const values = Array.from({ length: attr.count }, () => [
          0.6, 0.8, 0, -1,
        ]).flat();
        oracleGeometry.setAttribute(
          "tangent",
          new T.Float32BufferAttribute(values, 4),
        );
      }
      const geo = new BufferGeometry({
        positions: oracleGeometry.attributes.position.array,
        normals: oracleGeometry.attributes.normal.array,
        uvs: attr.array,
        indices: oracleGeometry.index.array,
        tangents: oracleGeometry.attributes.tangent?.array,
      });
      try {
        for (const mode of [
          "tangent",
          "bitangent",
          "basis",
          "direction",
          "parallax",
          "bent",
        ]) {
          const mat = nativeMaterial(mode, profile === "authored"),
            om = referenceMaterial(mode);
          try {
            const scene = new Scene();
            scene.add(new Mesh(geo, mat));
            resolveWorldTransforms(scene);
            const rs = new T.Scene();
            rs.add(new T.Mesh(oracleGeometry, om));
            native.render(scene, [view], undefined, out);
            ref.render(rs, tc);
            const actual = new Uint8Array(await native.readPixels(out)),
              raw = await ref.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
            let max = 0;
            const colors = new Set();
            for (let y = 0; y < h; y++)
              for (let x = 0; x < w; x++) {
                const offset = (y * w + x) * 4,
                  refOffset = ((gpu ? h - y - 1 : y) * w + x) * 4;
                colors.add(actual.slice(offset, offset + 3).join(","));
                for (let c = 0; c < 4; c++)
                  max = Math.max(
                    max,
                    Math.abs(actual[offset + c] - raw[refOffset + c]),
                  );
              }
            result.push({ profile, mode, max, colors: colors.size });
          } finally {
            mat.dispose();
            om.dispose();
          }
        }
      } finally {
        geo.dispose();
        oracleGeometry.dispose();
      }
    }
    return result;
  } finally {
    out.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
};
document.body.dataset.tangentFrame = "ready";
