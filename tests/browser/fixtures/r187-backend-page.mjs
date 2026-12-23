import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Rectangle2 } from "@fourjs/math";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import {
  BundleGroup,
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  copyWebglFramebufferToTexture,
  copyWebglTextureRegion,
  WebglRenderer,
  GeometryCache,
} from "@fourjs/render-webgl";
import {
  copyWebgpuFramebufferToTexture,
  copyWebgpuTextureRegion,
  WebgpuRenderer,
  WgpuGeometryCache,
} from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/r187-backend-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.backendProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  const canvas = document.createElement("canvas");
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 8, height: 8 });
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  scene.add(camera);
  resolveWorldTransforms(scene);
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [1, 0, 1, 1] });
  const snapshot = new Texture({
    width: 3,
    height: 2,
    role: "data",
    data: new Uint8Array(24),
  });
  const result = [];
  try {
    if (gpu ? native.nativeDevice !== null : native.initialized)
      throw Error("early context");
    await native.initialize({ canvas });
    if (!(gpu ? native.nativeDevice !== null : native.initialized))
      throw Error("context");
    // r187 reports the features and limits of the adapter or context that it
    // opens. Ask the browser for them, because they differ between machines.
    if (gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      const device = await adapter.requestDevice();
      const limit = device.limits.maxUniformBufferBindingSize;
      device.destroy();
      if (limit <= 0 || limit !== native.capabilities.maxUniformBufferBytes)
        throw Error("uniform block limit " + limit);
      for (const feature of [
        "texture-compression-bc",
        "float32-filterable",
        "subgroups",
      ]) {
        if (native.hasDeviceFeature(feature) !== adapter.features.has(feature))
          throw Error("feature " + feature);
      }
    } else {
      const context = document.createElement("canvas").getContext("webgl2");
      const anisotropy = context.getExtension("EXT_texture_filter_anisotropic");
      const limit = context.getParameter(context.MAX_UNIFORM_BLOCK_SIZE);
      if (limit <= 0 || limit !== native.capabilities.maxUniformBufferBytes)
        throw Error("uniform block limit " + limit);
      if (
        native.capabilities.maxBindings !==
          context.getParameter(context.MAX_TEXTURE_IMAGE_UNITS) ||
        native.capabilities.maxAnisotropy !==
          (anisotropy
            ? context.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)
            : 0)
      )
        throw Error("device limits");
      context.getExtension("WEBGL_lose_context")?.loseContext();
    }
    if (canvas.getContext(gpu ? "webgpu" : "webgl2") === null)
      throw Error("canvas ownership");
    if (gpu) {
      native.nativeDevice.pushErrorScope("validation");
    }
    native.resize(8, 8);
    const view = {
      ...createFullscreenViewport(camera),
      normalized: false,
      x: 1,
      y: 2,
      width: 6,
      height: 4,
    };
    const pixels = async () => {
      const ours = new Uint8Array(await native.readPixels(target));
      const theirs = r187("pixels");
      if (
        ours.length !== theirs.length ||
        !ours.every((n, i) => n === theirs[i])
      )
        throw Error(
          "pixels " +
            result.length +
            " " +
            ours.slice(128, 160) +
            " vs " +
            theirs.slice(128, 160) +
            " lengths " +
            ours.length +
            " " +
            theirs.length,
        );
      result.push([
        ...ours.slice(0, 4),
        ours.filter((n, i) => i % 4 === 0 && n === 255).length,
      ]);
    };
    for (const [index, clearColor] of [
      [0, [1, 0, 0, 1]],
      [1, [0, 1, 0, 1]],
      [2, [0, 0, 1, 1]],
      [3, [1, 1, 0, 1]],
    ]) {
      const clearDepth = index / 4;
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor, clearDepth }],
        undefined,
        target,
      );
      if (index === 0) {
        const region = new Rectangle2(2, 3, 3, 2);
        if (gpu)
          copyWebgpuFramebufferToTexture(native, target, snapshot, { region });
        else
          copyWebglFramebufferToTexture(native, snapshot, {
            source: target,
            region,
          });
      }
      await pixels();
      if (index === 1) {
        const copy = gpu ? copyWebgpuTextureRegion : copyWebglTextureRegion;
        copy(native, snapshot, target, { destinationOrigin: [2, 3, 0] });
        await pixels();
      }
    }
    native.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    await pixels();
    camera.position.set(0, 0, 5);
    const item = new Mesh(geometry, material);
    scene.add(item);
    resolveWorldTransforms(scene);
    for (const clearDepth of [0.25, 0.75]) {
      native.render(scene, [{ ...view, clearDepth }], undefined, target);
      await pixels();
    }
    if (gpu) {
      const group = new BundleGroup();
      group.add(item);
      scene.add(group);
      for (const x of [-0.5, 0.5]) {
        item.position.set(x, 0, 0);
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        await pixels();
      }
    }
    // Each 2x2 block has constant color so the half-size mip is exact even
    // when the GPU chooses a different order for the four additions.
    const data = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 256; i++)
      data.set([20 + 10 * ((i % 16) >> 1), 30 + 10 * (i >> 5), 50, 255], 4 * i);
    const image = new Texture({
      width: 16,
      height: 16,
      data,
      role: "data",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
    });
    const copy = gpu ? copyWebgpuTextureRegion : copyWebglTextureRegion;
    try {
      if (!(await native.prepareTexture(image)))
        throw Error("native texture preparation");
      for (const blue of [50, 150]) {
        if (blue === 150) {
          for (let i = 2; i < data.length; i += 4) data[i] = blue;
          image.markDirty();
        }
        copy(native, image, target, { sourceMip: 1, extent: [8, 8, 1] });
        await pixels();
      }
      copy(native, image, target, { extent: [8, 8, 1] });
      await pixels();
    } finally {
      image.dispose();
    }
    // Acquire and mutate an indexed mesh independently of the renderers' internal caches.
    const cache = gpu
      ? new WgpuGeometryCache(native.nativeDevice)
      : new GeometryCache(canvas.getContext("webgl2"));
    try {
      for (const x of [geometry.positions[0], 3]) {
        if (x === 3) {
          geometry.positions[0] = x;
          geometry.markDirty();
        }
        const record = cache.acquire(geometry);
        if (record.count !== geometry.indices.length)
          throw Error("index count");
        for (const [stream, buffer, source] of [
          ["position", record.positionBuffer, geometry.positions],
          ["index", record.indexBuffer, geometry.indices],
        ]) {
          const typed = r187(stream);
          if (typed.join() !== source.join())
            throw Error("reference geometry data");
          if (gpu) {
            // Native vertex and index streams are draw-only. Their payloads were tested by the draw above.
            const usage =
              stream === "index" ? GPUBufferUsage.INDEX : GPUBufferUsage.VERTEX;
            if (!(buffer.usage & usage) || buffer.size !== typed.byteLength)
              throw Error("geometry allocation");
          } else {
            const context = canvas.getContext("webgl2");
            const actual = new source.constructor(source.length);
            context.bindBuffer(context.COPY_READ_BUFFER, buffer);
            context.getBufferSubData(context.COPY_READ_BUFFER, 0, actual);
            context.bindBuffer(context.COPY_READ_BUFFER, null);
            if (actual.join() !== typed.join())
              throw Error("native WebGL geometry data");
          }
        }
      }
    } finally {
      cache.dispose();
    }
    if (gpu) {
      const indirect = native.createComputeBuffer({
        data: new Uint32Array([2, 3, 1]),
        indirect: true,
      });
      try {
        const ours = new Uint32Array(await native.readComputeBuffer(indirect));
        if (ours.join() !== "2,3,1") throw Error("indirect commands");
      } finally {
        indirect.dispose();
      }
      const values = new Uint32Array([4, 8, 12, 16]);
      const buffer = native.createComputeBuffer({ data: values });
      try {
        for (let i = 0; i < 2; i++) {
          const ours = new Uint32Array(await native.readComputeBuffer(buffer));
          if (ours.join() !== values.join()) throw Error("storage readback");
          values[1] = 17;
          native.writeComputeBuffer(buffer, new Uint32Array([17]), 4);
        }
      } finally {
        buffer.dispose();
      }
      const error = await native.nativeDevice.popErrorScope();
      if (error) throw Error(error.message);
    } else {
      const context = canvas.getContext("webgl2");
      if (context.getError() !== context.NO_ERROR) throw Error("WebGL error");
    }
    return result;
  } finally {
    geometry.dispose();
    material.dispose();
    snapshot.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.backendProbe = "ready";
