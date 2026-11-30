import { planeGeometry } from "@fourjs/geometry";
import {
  UnlitMaterial,
  type DepthFunc,
  type PolygonOffset,
} from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerPickingPipeline as glPicking,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerPickingPipeline as gpuPicking,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compares incoming near, equal and far fragments to an opaque resident in color and ID targets. */
export async function probeDepthFunctions(
  backend: "webgl" | "webgpu",
  reversedDepthBuffer = false,
) {
  glPicking();
  gpuPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await renderer.initialize({ canvas, reversedDepthBuffer });
  renderer.resize(8, 8);
  const geometry = planeGeometry({ width: 2, height: 2 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const base = new Mesh(geometry, red),
    overlay = new Mesh(geometry, green);
  overlay.renderOrder = 1;
  const scene = new Scene();
  scene.add(base, overlay);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view = createFullscreenViewport(camera),
    target = new RenderTarget({ width: 8, height: 8 });
  const picking = renderer.createPickingService();
  const samples: Record<string, { color: number[]; id: number[] }> = {};
  try {
    const scenarios: {
      name: string;
      func?: DepthFunc;
      offset?: PolygonOffset;
      tilt?: number;
    }[] = [
      { name: "default" },
      ...(
        [
          "never",
          "less",
          "equal",
          "lequal",
          "greater",
          "notequal",
          "gequal",
          "always",
        ] as const
      ).map((func) => ({ name: func, func })),
      { name: "polygonPull", func: "less", offset: { factor: 0, units: -16 } },
      { name: "polygonPush", func: "less", offset: { factor: 0, units: 16 } },
      {
        name: "slopePull",
        func: "less",
        offset: { factor: -1, units: 0 },
        tilt: 0.3,
      },
      {
        name: "slopePush",
        func: "less",
        offset: { factor: 1, units: 0 },
        tilt: 0.3,
      },
      { name: "polygonOff", func: "less" },
    ];
    for (const { name, func, offset, tilt } of scenarios) {
      if (func) green.depthFunc = func;
      green.polygonOffset = offset;
      base.rotation.setFromAxisAngle(new Vector3(1, 0, 0), tilt ?? 0);
      overlay.rotation.copy(base.rotation);
      const values = { color: [] as number[], id: [] as number[] };
      for (const z of [0.5, 0, -0.5]) {
        overlay.position.set(0, 0, z);
        resolveWorldTransforms(scene);
        renderer.render(scene, [view], undefined, target);
        const pixels = new Uint8Array(await renderer.readPixels(target));
        values.color.push(Number(pixels[(4 * 8 + 4) * 4 + 1] === 255));
        picking.update(scene, view);
        values.id.push(
          Number(
            (await picking.pick({ viewport: view, ndcX: 0, ndcY: 0 }))
              .nodeId === overlay.id,
          ),
        );
      }
      samples[name] = values;
    }
    return samples;
  } finally {
    picking.dispose();
    target.dispose();
    geometry.dispose();
    red.dispose();
    green.dispose();
    renderer.dispose();
  }
}

/** Compares close distant polygons on a real floating depth target and on a context without clip control. */
export async function probeGlDepthPrecision(disableExtension: boolean) {
  glPicking();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 16;
  const gl = canvas.getContext("webgl2")!;
  if (disableExtension) {
    const get = gl.getExtension.bind(gl);
    Object.defineProperty(gl, "getExtension", {
      value: (name: string) => (name === "EXT_clip_control" ? null : get(name)),
    });
  }
  const r = new WebglRenderer();
  await r.initialize({ canvas, reversedDepthBuffer: true });
  r.resize(16, 16);
  const c = new PerspectiveCamera({ near: 0.01, far: 1e8, aspect: 1 });
  const view = createFullscreenViewport(c);
  const g = planeGeometry({ width: 20000, height: 20000 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    green = new UnlitMaterial({ color: [0, 1, 0, 1] });
  const near = new Mesh(g, green),
    far = new Mesh(g, red);
  near.position.set(0, 0, -9000);
  far.position.set(0, 0, -9001);
  far.renderOrder = 1;
  const scene = new Scene();
  scene.add(near, far);
  resolveWorldTransforms(scene);
  const target = new RenderTarget({
      width: 16,
      height: 16,
      depthTexture: true,
    }),
    pick = r.createPickingService();
  const before = Array.from(c.projectionMatrix.elements);
  try {
    r.render(scene, [view], undefined, target);
    const colors = new Uint8Array(await r.readPixels(target));
    pick.update(scene, view);
    const hit = await pick.pick({ viewport: view, ndcX: 0, ndcY: 0 });
    return {
      active: r.reversedDepthBuffer,
      stored: target.reversedDepthBuffer,
      pixel: Array.from(colors.slice((8 * 16 + 8) * 4, (8 * 16 + 8) * 4 + 3)),
      pickedNear: hit.nodeId === near.id,
      unchanged: before.every((v, i) => v === c.projectionMatrix.elements[i]),
      restoredTest: gl.getParameter(gl.DEPTH_FUNC) === gl.LEQUAL,
      restoredClear: gl.getParameter(gl.DEPTH_CLEAR_VALUE) === 1,
    };
  } finally {
    pick.dispose();
    target.dispose();
    g.dispose();
    red.dispose();
    green.dispose();
    r.dispose();
  }
}
