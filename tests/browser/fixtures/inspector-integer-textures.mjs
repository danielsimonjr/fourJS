import { cubeFaceFrames } from "./inspector-cube-faces.mjs";
import { volumeSliceFrames } from "./inspector-volume-slices.mjs";
import { Texture } from "@fourjs/render";
import { expressionFrames } from "./inspector-expression-frames.mjs";
import { arrayLayerFrames } from "./inspector-array-layers.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-integer-textures.json" with { type: "json" };

export async function inspectorDataFrames(view, renderer, readPreview, useGpu) {
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
  const frames = [];
  const cases = [
    { format: "rgba8sint", left: [-3, 1, 0, -8], right: [2, 0, 9, 0] },
    { format: "rgba8uint", left: [2, 0, 1, 0], right: [0, 1, 5, 9] },
  ];
  if (useGpu) cases.push({ format: "r32uint", left: [0], right: [8192] });
  for (const { format, left, right } of cases) {
    const scalar = format === "r32uint";
    const dimensions = { width: 2, height: 1, format };
    const values = left.concat(right);
    const native = scalar
      ? renderer.createStorageTexture(dimensions)
      : new Texture({
          ...dimensions,
          filter: "nearest",
          data: Uint8Array.from(values),
        });
    function updateNative(values) {
      if (scalar) {
        renderer.compute({
          workgroups: [2, 1, 1],
          bindings: [{ texture: native }],
          shader: `@group(0) @binding(0) var image:texture_storage_2d<r32uint,write>;
              @compute @workgroup_size(1) fn computeMain(@builtin(global_invocation_id) id:vec3u) {
                textureStore(image, id.xy, vec4u(select(${values[0]}u, ${values[1]}u, id.x == 1u)));
              }`,
        });
      } else {
        native.data.set(values);
        native.markDirty();
      }
    }
    try {
      if (scalar) updateNative(values);
      view.add("Integer", native);
      await view.select("Integer");
      for (const flip of [false, true]) {
        if (flip) {
          const edited = right.concat(left);
          updateNative(edited);
          await view.refresh();
        }
        const expected = r187(`${format} ${flip ? "edited" : "initial"}`);
        frames.push({ format, actual: readPreview(), expected });
      }
    } finally {
      view.remove("Integer");
      native.dispose();
    }
  }
  await view.refresh();
  const layers = await arrayLayerFrames(view, readPreview, useGpu);
  const expressions = await expressionFrames(
    view,
    renderer,
    readPreview,
    useGpu,
  );
  const volumes = await volumeSliceFrames(view, readPreview, useGpu);
  const faces = await cubeFaceFrames(view, readPreview, useGpu);
  return { integers: frames, layers, expressions, volumes, faces };
}
