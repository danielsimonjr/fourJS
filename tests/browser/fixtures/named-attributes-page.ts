import {
  Float16BufferAttribute,
  InterleavedStream,
  markAttributeRangesDirty,
  BufferAttribute,
  planeGeometry,
  setGeometryInstanceCount,
} from "@fourjs/geometry";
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
    const halfRed = new Float16BufferAttribute(
      new Uint16Array(plane.vertexCount).fill(0x3400),
      1,
    );
    const halfGreen = new Float16BufferAttribute(
      [0x3800, 0x3a00],
      1,
      false,
      "instance",
    );
    plane.setAttribute("red", halfRed);
    plane.setAttribute("green", halfGreen);
    const packed = await read();
    for (let vertex = 0; vertex < plane.vertexCount; vertex++)
      halfRed.setX(vertex, 0.875);
    halfGreen.setX(1, 0.125);
    const editedHalf = await read();
    const normalized = new Float16BufferAttribute(
      [0x7800, 0x7400],
      1,
      true,
      "instance",
    );
    plane.setAttribute("green", normalized);
    const normalizedHalf = await read();
    const records = new InterleavedStream(
      new Uint8Array([44, 7, 188, 9]),
      2,
      "instance",
      2,
    );
    const green = records.field(0, 1, true);
    plane.setAttribute("green", green);
    const repeated = await read();
    green.setComponent(1, 0, 1);
    records.array[2] = 64;
    records.markDirty(1, 1);
    const sharedEdit = await read();
    const raw = new Float16BufferAttribute(
      [0x7800, 0x7400, 0x7000],
      1,
      true,
      "instance",
    );
    let uploads = 0;
    raw.onUpload = () => {
      uploads++;
    };
    plane.setAttribute("green", raw);
    await read();
    raw.array.set([0x7000, 0x7800, 0x7400]);
    markAttributeRangesDirty(raw, [{ start: 1, count: 1 }]);
    const partial = await read();
    await read();
    if (uploads !== 2)
      throw new Error("Expected initial and regional attribute uploads.");
    const integer = new BufferAttribute(
      new Uint8Array([10, 20, 30]),
      1,
      true,
      "instance",
    );
    plane.setAttribute("green", integer);
    await read();
    integer.array.set([100, 200, 250]);
    markAttributeRangesDirty(integer, [
      { start: 0, count: 1 },
      { start: 2, count: 1 },
    ]);
    const disjoint = await read();
    setGeometryInstanceCount(plane, 1);
    const firstOnly = await read();
    setGeometryInstanceCount(plane, 0);
    const noInstances = await read();
    setGeometryInstanceCount(plane, 100);
    const allInstances = await read();
    plane.deleteAttribute("red");
    return [
      initial,
      updated,
      packed,
      editedHalf,
      normalizedHalf,
      repeated,
      sharedEdit,
      partial,
      disjoint,
      firstOnly,
      noInstances,
      allInstances,
      await read(),
    ];
  } finally {
    renderer.dispose();
    target.dispose();
    plane.dispose();
    material.dispose();
  }
}
