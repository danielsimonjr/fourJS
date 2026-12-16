import { observe } from "./observe-renderer.mjs";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Rectangle2 } from "@fourjs/math";
import {
  BundleGroup as RefBundle,
  Mesh as RefMesh,
  MeshBasicNodeMaterial,
  PlaneGeometry,
  Scene as RefScene,
  StandardNodeLibrary,
  Renderer,
  GLSLNodeBuilder,
  WGSLNodeBuilder,
  WebGLBackend,
  WebGLCapabilities,
  WebGPUBackend,
  CanvasTarget,
  OrthographicCamera as RefCamera,
  Vector4,
  Color,
  RenderTarget as RefTarget,
  BufferAttribute,
  IndirectStorageBufferAttribute,
  FramebufferTexture,
  DataTexture,
  Box2,
  Vector2,
  NearestMipmapNearestFilter,
} from "three/webgpu";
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

const runProbe = async (gpu) => {
  const canvas = document.createElement("canvas");
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const gl = new WebGLBackend(),
    wg = new WebGPUBackend();
  const ref = new Renderer(gpu ? wg : gl);
  ref.library = new StandardNodeLibrary();
  const rt = new RefTarget(8, 8, { stencilBuffer: true });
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
  const surface = new CanvasTarget(document.createElement("canvas"));
  const geometry = planeGeometry({ width: 2, height: 2 });
  const material = new UnlitMaterial({ color: [1, 0, 1, 1] });
  const refGeometry = new PlaneGeometry(2, 2);
  const refMaterial = new MeshBasicNodeMaterial({ color: 0xff00ff });
  const snapshot = new Texture({
    width: 3,
    height: 2,
    role: "data",
    data: new Uint8Array(24),
  });
  const refSnapshot = new FramebufferTexture(3, 2);
  // The source is an RGBA8 offscreen target. The preferred canvas format
  // can be BGRA8 on Windows, which WebGPU cannot copy from RGBA8.
  if (gpu) refSnapshot.internalFormat = "rgba8unorm";
  const result = [];
  try {
    if (
      ref.hasInitialized() ||
      (gpu ? native.nativeDevice !== null : native.initialized)
    )
      throw Error("early context");
    await native.initialize({ canvas });
    await ref.init();
    if (
      ref.hasInitialized() !==
      (gpu ? native.nativeDevice !== null : native.initialized)
    )
      throw Error("context");
    const context = gpu ? wg.getContext() : gl.getContext();
    if (gpu) {
      for (const feature of [
        "texture-compression-bc",
        "float32-filterable",
        "subgroups",
      ]) {
        if (
          native.hasDeviceFeature(feature) !==
          (await ref.hasFeatureAsync(feature))
        )
          throw Error("feature " + feature);
      }
    }
    const bindingLimit = gpu
      ? new WGSLNodeBuilder(null, ref).getUniformBufferLimit()
      : new GLSLNodeBuilder(null, ref).getUniformBufferLimit();
    if (
      bindingLimit <= 0 ||
      bindingLimit !== native.capabilities.maxUniformBufferBytes
    )
      throw Error("uniform block limit " + bindingLimit);
    ref.initTexture(refSnapshot);
    if (!gpu) {
      const caps = new WebGLCapabilities(gl);
      if (
        native.capabilities.maxUniformBufferBytes !==
          caps.getUniformBufferLimit() ||
        native.capabilities.maxBindings !==
          context.getParameter(context.MAX_TEXTURE_IMAGE_UNITS) ||
        native.capabilities.maxAnisotropy !== ref.getMaxAnisotropy()
      )
        throw Error("device limits");
    }
    if (
      context !== ref.getContext() ||
      context.canvas !== ref.domElement ||
      canvas.getContext(gpu ? "webgpu" : "webgl2") === null
    )
      throw Error("canvas ownership");
    if (gpu) {
      wg.device.pushErrorScope("validation");
      native.nativeDevice.pushErrorScope("validation");
    }
    native.resize(8, 8);
    ref.setSize(8, 8, false);
    surface.setSize(8, 8, false);
    const view = {
      ...createFullscreenViewport(camera),
      normalized: false,
      x: 1,
      y: 2,
      width: 6,
      height: 4,
    };
    surface.setViewport(view.x, view.y, view.width, view.height);
    surface.setScissor(surface.getViewport(new Vector4()));
    surface.setScissorTest(true);
    ref.setViewport(surface.getViewport(new Vector4()));
    ref.setScissor(surface.getScissor(new Vector4()));
    ref.setScissorTest(surface.getScissorTest());
    for (const box of [
      ref.getViewport(new Vector4()),
      ref.getScissor(new Vector4()),
    ]) {
      if (
        box.toArray().join() !==
        [view.x, view.y, view.width, view.height].join()
      )
        throw Error("view mismatch");
    }
    ref.setScissorTest(false);
    ref.setRenderTarget(rt);
    ref.initRenderTarget(rt);
    const pass = ref._renderContexts.get(rt);
    pass.camera = new RefCamera();
    const pixels = async () => {
      const ours = new Uint8Array(await native.readPixels(target));
      const theirs = gpu
        ? await wg.copyTextureToBuffer(rt.texture, 0, 0, 8, 8, 0)
        : await gl.copyTextureToBuffer(rt.texture, 0, 0, 8, 8, 0);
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
      ref.setClearColor(new Color(...clearColor));
      ref.setClearDepth(clearDepth);
      ref.setClearStencil(0);
      if (ref.getClearDepth() !== clearDepth || ref.getClearStencil() !== 0)
        throw Error("clear state");
      const c = gpu ? wg.getClearColor() : gl.getClearColor();
      if ([...c].join() !== clearColor.join()) throw Error("clear color");
      if (index === 0) {
        pass.clearColorValue = { r: c.r, g: c.g, b: c.b, a: c.a };
        pass.clearDepthValue = clearDepth;
        pass.clearStencilValue = 0;
        pass.viewportValue.set(0, 0, 8, 8);
        pass.viewportValue.minDepth = 0;
        pass.viewportValue.maxDepth = 1;
        pass.scissorValue.set(0, 0, 8, 8);
        const region = new Rectangle2(2, 3, 3, 2),
          rectangle = new Vector4(2, 3, 3, 2);
        if (gpu) {
          copyWebgpuFramebufferToTexture(native, target, snapshot, { region });
          wg.beginRender(pass);
          wg.updateViewport(pass);
          wg.updateScissor(pass);
          wg.copyFramebufferToTexture(refSnapshot, pass, rectangle);
          wg.finishRender(pass);
        } else {
          copyWebglFramebufferToTexture(native, snapshot, {
            source: target,
            region,
          });
          gl.beginRender(pass);
          gl.updateViewport(pass);
          gl.updateScissor(pass);
          gl.copyFramebufferToTexture(refSnapshot, pass, rectangle);
          gl.finishRender(pass);
        }
      } else if (index === 1) {
        ref.clearColor();
        ref.clearDepth();
        ref.clearStencil();
      } else if (index === 2) {
        await ref.clearAsync();
      } else {
        await ref.clearColorAsync();
        await ref.clearDepthAsync();
        await ref.clearStencilAsync();
      }
      await pixels();
      if (index === 1) {
        const copy = gpu ? copyWebgpuTextureRegion : copyWebglTextureRegion;
        copy(native, snapshot, target, { destinationOrigin: [2, 3, 0] });
        ref.copyTextureToTexture(
          refSnapshot,
          rt.texture,
          null,
          new Vector2(2, 3),
        );
        await pixels();
      }
    }
    ref.setClearColor(new Color(0, 0, 0));
    ref.setClearStencil(0);
    ref.setClearDepth(1);
    pass.clearColorValue = { r: 0, g: 0, b: 0, a: 1 };
    if (gpu) wg.clear(true, true, true, pass);
    else gl.clear(true, true, true, pass);
    native.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    await pixels();
    const refScene = new RefScene(),
      rc = new RefCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 5);
    rc.position.z = 5;
    const item = new Mesh(geometry, material),
      original = new RefMesh(refGeometry, refMaterial);
    scene.add(item);
    refScene.add(original);
    resolveWorldTransforms(scene);
    rt.viewport.copy(ref.getViewport(new Vector4()));
    rt.scissor.copy(ref.getScissor(new Vector4()));
    rt.scissorTest = surface.getScissorTest();
    ref.autoClear = false;
    await ref.compileAsync(refScene, rc);
    let draws = 0;
    ref.setRenderObjectFunction((...args) => {
      draws++;
      ref.renderObject(...args);
    });
    for (const clearDepth of [0.25, 0.75]) {
      native.render(scene, [{ ...view, clearDepth }], undefined, target);
      ref.setClearDepth(clearDepth);
      ref.clearDepth();
      ref.render(refScene, rc);
      await pixels();
    }
    if (draws !== 2) throw Error("draw count " + draws);
    if (gpu) {
      const group = new BundleGroup(),
        refGroup = new RefBundle();
      group.add(item);
      scene.add(group);
      refGroup.add(original);
      refScene.add(refGroup);
      ref.setRenderObjectFunction(null);
      for (const x of [-0.5, 0.5]) {
        item.position.set(x, 0, 0);
        original.position.x = x;
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
          undefined,
          target,
        );
        rt.viewport.set(0, 0, 8, 8);
        rt.scissorTest = false;
        ref.setClearDepth(1);
        ref.clear();
        ref.render(refScene, rc);
        await pixels();
      }
    }
    // Raw GL blits obey the previous draw scissor. The native copy helper
    // temporarily disables and restores it around its own blit.
    if (!gpu) gl.setScissorTest(false);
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
    const src = new DataTexture(data, 16, 16);
    src.generateMipmaps = true;
    src.minFilter = NearestMipmapNearestFilter;
    const options = {
      width: 16,
      height: 16,
      depth: 1,
      levels: 5,
      image: src.image,
    };
    const copy = gpu ? copyWebgpuTextureRegion : copyWebglTextureRegion;
    const box = new Box2(new Vector2(), new Vector2(8, 8));
    try {
      if (!(await native.prepareTexture(image)))
        throw Error("native texture preparation");
      if (gpu) wg.createTexture(src, options);
      else gl.createTexture(src, options);
      for (const blue of [50, 150]) {
        if (blue === 150) {
          for (let i = 2; i < data.length; i += 4) data[i] = blue;
          image.markDirty();
        }
        if (gpu) {
          wg.updateTexture(src, options);
          wg.generateMipmaps(src);
          wg.copyTextureToTexture(src, rt.texture, box, null, 1, 0);
        } else {
          gl.updateTexture(src, options);
          gl.generateMipmaps(src);
          gl.copyTextureToTexture(src, rt.texture, box, null, 1, 0);
        }
        copy(native, image, target, { sourceMip: 1, extent: [8, 8, 1] });
        await pixels();
      }
      const alt = new DataTexture(data, 16, 16);
      alt.needsUpdate = true;
      try {
        await ref.initTextureAsync(alt);
        ref.copyTextureToTexture(alt, rt.texture, box);
        copy(native, image, target, { extent: [8, 8, 1] });
        await pixels();
      } finally {
        alt.dispose();
      }
    } finally {
      if (gpu) wg.destroyTexture(src);
      else gl.destroyTexture(src);
      image.dispose();
      src.dispose();
    }
    // Acquire and mutate an indexed mesh independently of the renderers' internal caches.
    const cache = gpu
      ? new WgpuGeometryCache(native.nativeDevice)
      : new GeometryCache(canvas.getContext("webgl2"));
    const position = new BufferAttribute(geometry.positions.slice(), 3);
    const index = new BufferAttribute(geometry.indices.slice(), 1);
    try {
      if (gpu) {
        wg.createAttribute(position);
        wg.createIndexAttribute(index);
      } else {
        gl.createAttribute(position);
        gl.createIndexAttribute(index);
      }
      for (const x of [geometry.positions[0], 3]) {
        if (x === 3) {
          geometry.positions[0] = x;
          geometry.markDirty();
          position.array[0] = x;
          position.addUpdateRange(0, 1);
          if (gpu) wg.updateAttribute(position);
          else gl.updateAttribute(position);
        }
        const record = cache.acquire(geometry);
        if (record.count !== index.count) throw Error("index count");
        for (const [attribute, buffer, source] of [
          [position, record.positionBuffer, geometry.positions],
          [index, record.indexBuffer, geometry.indices],
        ]) {
          const bytes = gpu
            ? await wg.getArrayBufferAsync(attribute)
            : await gl.getArrayBufferAsync(attribute);
          const typed = new source.constructor(bytes);
          if (typed.join() !== source.join())
            throw Error("reference geometry data");
          if (gpu) {
            // Native vertex and index streams are draw-only. Their payloads were tested by the draw above.
            const usage =
              attribute === index
                ? GPUBufferUsage.INDEX
                : GPUBufferUsage.VERTEX;
            if (!(buffer.usage & usage) || buffer.size !== bytes.byteLength)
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
      if (gpu) {
        wg.destroyAttribute(position);
        wg.destroyAttribute(index);
      } else {
        gl.destroyAttribute(position);
        gl.destroyAttribute(index);
      }
    }
    if (gpu) {
      const commands = new IndirectStorageBufferAttribute(
        new Uint32Array([2, 3, 1]),
        1,
      );
      const indirect = native.createComputeBuffer({
        data: commands.array,
        indirect: true,
      });
      try {
        wg.createIndirectStorageAttribute(commands);
        const ours = new Uint32Array(await native.readComputeBuffer(indirect));
        const theirs = new Uint32Array(await wg.getArrayBufferAsync(commands));
        if (ours.join() !== theirs.join() || ours.join() !== "2,3,1")
          throw Error("indirect commands");
      } finally {
        indirect.dispose();
        wg.destroyAttribute(commands);
      }
      const attribute = new BufferAttribute(new Uint32Array([4, 8, 12, 16]), 1);
      const buffer = native.createComputeBuffer({ data: attribute.array });
      wg.createStorageAttribute(attribute);
      try {
        for (let i = 0; i < 2; i++) {
          const ours = new Uint32Array(await native.readComputeBuffer(buffer));
          const theirs = new Uint32Array(
            await wg.getArrayBufferAsync(attribute),
          );
          if (
            ours.join() !== theirs.join() ||
            ours.join() !== attribute.array.join()
          )
            throw Error("storage readback");
          attribute.array[1] = 17;
          attribute.addUpdateRange(1, 1);
          wg.updateAttribute(attribute);
          native.writeComputeBuffer(buffer, new Uint32Array([17]), 4);
        }
      } finally {
        buffer.dispose();
        wg.destroyAttribute(attribute);
      }
      for (const device of [wg.device, native.nativeDevice]) {
        const error = await device.popErrorScope();
        if (error) throw Error(error.message);
      }
    } else if (context.getError() !== context.NO_ERROR)
      throw Error("WebGL error");
    return result;
  } finally {
    geometry.dispose();
    material.dispose();
    refGeometry.dispose();
    refMaterial.dispose();
    snapshot.dispose();
    refSnapshot.dispose();
    surface.dispose();
    target.dispose();
    rt.dispose();
    await ref.dispose();
    native.dispose();
  }
};
window.backendProbe = (gpu) =>
  observe(
    gpu
      ? {
          NodeBuilder: "getUniformBufferLimit buildAsync",
          Backend:
            "delete get getBufferAttribute getOcclusionData getTimestampUID updateTimeStampUID",
          Lighting: "beginRender finishRender getNode",
          Renderer: "getOutputRenderTarget",
          WGSLNodeBuilder:
            "buildCode getDeclarationName getFunctionOperator getPropertyName getScopedArrays getStructs getUniformFromNode getUniforms getVar getVars isAvailable",
          WebGPUBackend:
            "addBundle beginBundle createBindings createNodeBuilder createProgram createRenderPipeline createUniformBuffer deleteBindGroupData destroyCanvasTarget destroyProgram destroyUniformBuffer dispose draw finishBundle getRenderCacheKey init needsRenderUpdate updateBinding updateSize",
        }
      : {
          NodeBuilder: "getUniformBufferLimit buildAsync",
          Backend:
            "delete get getBufferAttribute getOcclusionData getTimestampUID has set updateTimeStampUID",
          GLSLNodeBuilder:
            "buildCode getPropertyName getStructs getTransforms getUniformFromNode getUniforms isAvailable",
          Lighting: "beginRender finishRender getNode",
          Renderer: "getOutputRenderTarget",
          WebGLBackend:
            "createBindings createNodeBuilder createProgram createRenderPipeline createUniformBuffer deleteVertexState destroyPipeline destroyProgram destroyUniformBuffer dispose draw getRenderCacheKey init initRenderTarget needsRenderUpdate updateBinding updateBindings",
        },
    () => runProbe(gpu),
  );
document.body.dataset.backendProbe = "ready";
