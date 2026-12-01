import * as T from "three/webgpu";
import { WebGLRenderer } from "three";
import { pointUV, vec4 } from "three/tsl";
import { BufferGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, ShaderPointMaterial } from "@fourjs/materials";
import { Mesh, PointCloud, RenderTarget } from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";

const width = 32,
  height = 16;

function compare(actual, expected) {
  let marked = 0,
    maxError = 0,
    worst = null;
  for (let i = 0; i < actual.length; i += 4) {
    if (expected[i + 2]) marked++;
    for (let c = 0; c < 4; c++) {
      const error = Math.abs(actual[i + c] - expected[i + c]);
      if (error > maxError) {
        maxError = error;
        worst = {
          x: (i / 4) % width,
          y: Math.floor(i / 4 / width),
          actual: [...actual.slice(i, i + 4)],
          expected: [...expected.slice(i, i + 4)],
        };
      }
    }
  }
  return { marked, maxError, worst };
}

window.pointUVProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: true });
  await ref.init();
  const sized = new WebGLRenderer({
    canvas: document.createElement("canvas"),
    alpha: true,
    antialias: false,
  });
  const target = new RenderTarget({ width, height }),
    ordinaryTarget = new T.RenderTarget(width, height),
    sizedTarget = new T.WebGLRenderTarget(width, height);
  ref.setClearColor(0, 1);
  sized.setClearColor(0, 1);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  const vertices = Float32Array.of(
    -0.46875,
    0.0625,
    0,
    0.40625,
    -0.1875,
    0,
    -0.03125,
    0.5625,
    0,
  );
  const g = new BufferGeometry({ positions: vertices, mode: "points" }),
    tg = new T.BufferGeometry();
  tg.setAttribute("position", new T.BufferAttribute(vertices, 3));
  const scene = new Scene(),
    other = new T.Scene();
  const rows = [];
  try {
    for (const spelling of ["constant", "constructor"]) {
      const point = spelling === "constant" ? pointUV : new T.PointUVNode();
      for (const primitive of [true, false]) {
        const b = new NodeMaterialBuilder(),
          uv = b.pointUV(primitive ? "primitive" : "sprite");
        b.output.color = b.vec4(uv, 1, 1);
        const mat = primitive
          ? b.build()
          : new ShaderPointMaterial(b.graph(), {
              size: 1,
              sizeAttenuation: false,
            });
        const mesh = primitive ? new Mesh(g, mat) : new PointCloud(g, mat);
        // r187's node renderer fixes point-list primitives at one physical pixel. For larger points use the
        // same public node's generated expression with a sized GL point primitive as the shader oracle.
        const rm = primitive
          ? new T.PointsNodeMaterial()
          : new T.ShaderMaterial({
              uniforms: { size: { value: 1 } },
              vertexShader:
                "uniform float size; void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_PointSize=size; }",
              fragmentShader:
                "void main(){gl_FragColor=vec4(" +
                point.generate() +
                ",1.0,1.0);}",
            });
        if (primitive) rm.fragmentNode = vec4(point, 1, 1);
        const rp = new T.Points(tg, rm);
        scene.add(mesh);
        other.add(rp);
        try {
          for (const [size, shift] of primitive
            ? [
                [1, 0],
                [1, 2],
              ]
            : [
                [3, 0],
                [5, 1],
                [7, -1],
              ]) {
            if (!primitive) {
              mat.size = size;
              rm.uniforms.size.value = size;
            }
            mesh.position.set((shift * 2) / width, 0, 0);
            rp.position.copy(mesh.position);
            resolveWorldTransforms(scene);
            renderer.render(scene, [view], undefined, target);
            const actual = new Uint8Array(await renderer.readPixels(target));
            let expected;
            if (primitive) {
              ref.setRenderTarget(ordinaryTarget);
              ref.render(other, rc);
              expected = await ref.readRenderTargetPixelsAsync(
                ordinaryTarget,
                0,
                0,
                width,
                height,
              );
            } else {
              sized.setRenderTarget(sizedTarget);
              sized.render(other, rc);
              expected = new Uint8Array(width * height * 4);
              sized.readRenderTargetPixels(
                sizedTarget,
                0,
                0,
                width,
                height,
                expected,
              );
            }
            rows.push({
              spelling,
              primitive,
              size,
              shift,
              ...compare(actual, expected),
            });
          }
        } finally {
          scene.remove(mesh);
          other.remove(rp);
          if (!primitive) mesh.dispose();
          mat.dispose();
          rm.dispose();
        }
      }
    }
  } finally {
    target.dispose();
    ordinaryTarget.dispose();
    sizedTarget.dispose();
    g.dispose();
    tg.dispose();
    renderer.dispose();
    ref.dispose();
    sized.dispose();
  }
  return rows;
};
document.body.dataset.pointUv = "ready";
