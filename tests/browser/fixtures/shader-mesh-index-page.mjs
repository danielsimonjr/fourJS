import * as T from "three/webgpu";
import {
  float,
  instanceIndex,
  positionGeometry,
  varying,
  vec3,
  vec4,
  vertexIndex,
} from "three/tsl";
import { BufferGeometry, setGeometryInstanceCount } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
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
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
window.meshIndexProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await renderer.initialize({ canvas: document.createElement("canvas") });
  await ref.init();
  ref.setClearColor(0, 1);
  const width = 32,
    target = new RenderTarget({ width, height: 1 }),
    rt = new T.RenderTarget(width, 1);
  ref.setRenderTarget(rt);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const scene = new Scene(),
    rs = new T.Scene();
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  scene.add(camera);
  const b = new NodeMaterialBuilder(),
    vi = b.meshIndex("vertex"),
    ii = b.meshIndex("instance");
  const num = (value) => b.packed("uintToFloat", value);
  b.output.positionOffset = b.vec3(num(ii).subtract(0.5), 0, 0);
  b.output.color = b.vec4(
    num(vi).add(1).divide(8),
    b.interpolate(num(vi)).add(1).divide(8),
    num(ii).add(1).divide(4),
    1,
  );
  const m = b.build({ side: "double" }),
    rm = new T.MeshBasicNodeMaterial({ side: T.DoubleSide });
  rm.positionNode = positionGeometry.add(
    vec3(float(instanceIndex).sub(0.5), 0, 0),
  );
  rm.fragmentNode = vec4(
    float(new T.IndexNode("vertex")).add(1).div(8),
    varying(float(vertexIndex)).add(1).div(8),
    float(new T.IndexNode("instance")).add(1).div(4),
    1,
  );
  const rows = [];
  try {
    const points = [
        [-0.42, -0.8, 0],
        [0.42, -0.8, 0],
        [-0.42, 0.8, 0],
        [0.42, 0.8, 0],
      ],
      order = [2, 0, 1, 1, 3, 2];
    for (const indexed of [true, false]) {
      const vertices = new Float32Array(
        indexed ? points.flat() : order.flatMap((i) => points[i]),
      );
      const geometry = new BufferGeometry({
        positions: vertices,
        ...(indexed && { indices: new Uint16Array(order) }),
      });
      const other = new T.InstancedBufferGeometry();
      other.setAttribute("position", new T.BufferAttribute(vertices, 3));
      if (indexed) other.setIndex(order);
      const mesh = new Mesh(geometry, m),
        rb = new T.Mesh(other, rm);
      scene.add(mesh);
      rs.add(rb);
      try {
        for (const [count, start, size] of [
          [2, 0, 6],
          [1, 0, 6],
          [2, 3, 3],
          [0, 0, 6],
        ]) {
          setGeometryInstanceCount(geometry, count);
          geometry.setDrawRange(start, size);
          other.instanceCount = count;
          other.setDrawRange(start, size);
          resolveWorldTransforms(scene);
          renderer.render(scene, [view], undefined, target);
          ref.render(rs, rc);
          rows.push({
            indexed,
            count,
            start,
            actual: [...new Uint8Array(await renderer.readPixels(target))],
            expected: [
              ...(await ref.readRenderTargetPixelsAsync(rt, 0, 0, width, 1)),
            ],
          });
        }
      } finally {
        scene.remove(mesh);
        rs.remove(rb);
        geometry.dispose();
        other.dispose();
      }
    }
    return rows;
  } finally {
    m.dispose();
    rm.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    await ref.dispose();
  }
};
document.body.dataset.meshIndex = "ready";
