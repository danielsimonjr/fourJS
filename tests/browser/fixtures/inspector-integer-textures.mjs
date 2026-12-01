import { cubeFaceFrames } from "./inspector-cube-faces.mjs";
import { volumeSliceFrames } from "./inspector-volume-slices.mjs";
import { Texture } from "@fourjs/render";
import * as T from "three/webgpu";
import { texture } from "three/tsl";
import { expressionFrames } from "./inspector-expression-frames.mjs";
import { arrayLayerFrames } from "./inspector-array-layers.mjs";
import { Viewer } from "three/addons/inspector/tabs/Viewer.js";

export async function inspectorDataFrames(view, renderer, readPreview, useGpu) {
  const three = new T.WebGPURenderer({ forceWebGL: !useGpu, antialias: false });
  await three.init();
  if (Boolean(three.backend.isWebGPUBackend) !== useGpu)
    throw new Error("Unexpected r187 backend");
  const viewer = new Viewer();
  const target = new T.RenderTarget(16, 16, { type: T.UnsignedByteType });
  const frames = [];
  try {
    const cases = [
      { format: "rgba8sint", left: [-3, 1, 0, -8], right: [2, 0, 9, 0] },
      { format: "rgba8uint", left: [2, 0, 1, 0], right: [0, 1, 5, 9] },
    ];
    if (useGpu) cases.push({ format: "r32uint", left: [0], right: [8192] });
    for (const { format, left, right } of cases) {
      const scalar = format === "r32uint";
      const signed = format === "rgba8sint";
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
      // r187 supports 32-bit integer RGBA DataTextures on both backends.
      const oracleValues = signed
        ? Int32Array.from(values)
        : Uint32Array.from(values);
      const data = new T.DataTexture(
        oracleValues,
        2,
        1,
        scalar ? T.RedIntegerFormat : T.RGBAIntegerFormat,
        signed ? T.IntType : T.UnsignedIntType,
      );
      data.needsUpdate = true;
      const { quad, canvasAspect } = viewer.getCanvasDataByNode(three, {
        id: frames.length,
        getName: () => format,
        node: texture(data),
        callback: null,
      });
      canvasAspect.value = 1;
      try {
        if (scalar) updateNative(values);
        view.add("Integer", native);
        await view.select("Integer");
        for (const flip of [false, true]) {
          if (flip) {
            const edited = right.concat(left);
            updateNative(edited);
            oracleValues.set(edited);
            data.needsUpdate = true;
            await view.refresh();
          }
          three.setRenderTarget(target);
          quad.render(three);
          const expected = Array.from(
            await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16),
          );
          frames.push({ format, actual: readPreview(), expected });
        }
      } finally {
        view.remove("Integer");
        native.dispose();
        data.dispose();
      }
    }
    await view.refresh();
    const layers = await arrayLayerFrames(
      view,
      readPreview,
      three,
      viewer,
      target,
    );
    const expressions = await expressionFrames(
      view,
      renderer,
      readPreview,
      three,
      viewer,
      target,
    );
    const volumes = await volumeSliceFrames(
      view,
      readPreview,
      three,
      viewer,
      target,
    );
    const faces = await cubeFaceFrames(
      view,
      readPreview,
      three,
      viewer,
      target,
    );
    return { integers: frames, layers, expressions, volumes, faces };
  } finally {
    target.dispose();
    viewer.dispose();
    three.dispose();
  }
}
