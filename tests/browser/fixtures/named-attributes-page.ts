import { BufferAttribute, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { Renderable, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Reads indexed instances before and after replacing and editing normalized streams. */
export async function probeNamedAttributes(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer =
    backend === "webgpu" ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 24, height: 8 });
  const canvas = document.createElement("canvas");
  const b = new NodeMaterialBuilder();
  b.output.positionOffset = b.customAttribute("offset", "vec3", "instance");
  b.output.color = b.vec4(
    b.customAttribute("red", "float"),
    b.customAttribute("green", "float", "instance"),
    0,
    1,
  );
  const material = b.build();
  const plane = planeGeometry({ width: 0.5, height: 1 });
  const red = new Uint8Array(plane.vertexCount).fill(64);
  const redAttribute = new BufferAttribute(red, 1, true);
  plane.setAttribute("red", redAttribute);
  plane.setAttribute(
    "green",
    new BufferAttribute(new Uint8Array([32, 192]), 1, true, "instance"),
  );
  plane.setAttribute(
    "offset",
    new BufferAttribute(
      new Float32Array([-0.65, 0, 0, 0.65, 0, 0, 0, 0, 0]),
      3,
      false,
      "instance",
    ),
  );
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 4,
  });
  camera.position.z = 2;
  scene.add(new Renderable(plane, material), camera);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1] as [number, number, number, number],
  };
  try {
    await renderer.initialize({ canvas });
    renderer.resize(24, 8);
    resolveWorldTransforms(scene);
    const read = async () => {
      renderer.render(scene, [view], undefined, target);
      const bytes = new Uint8Array(await renderer.readPixels(target));
      return [4, 12, 20].map((x) =>
        Array.from(bytes.slice((4 * 24 + x) * 4, (4 * 24 + x + 1) * 4)),
      );
    };
    const initial = await read();
    red.fill(128);
    redAttribute.needsUpdate = true;
    plane.setAttribute(
      "green",
      new BufferAttribute(new Uint8Array([255, 0]), 1, true, "instance"),
    );
    const updated = await read();
    plane.deleteAttribute("red");
    return [initial, updated, await read()];
  } finally {
    renderer.dispose();
    target.dispose();
    plane.dispose();
    material.dispose();
  }
}
