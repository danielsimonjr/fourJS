import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { queryBoundsVisibility as glQuery } from "@fourjs/render-webgl";
import { queryBoundsVisibility as gpuQuery } from "@fourjs/render-webgpu";
import { observe } from "./observe-renderer.mjs";

import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, RenderListSorting } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { WebGLRenderer, WebGLRenderTarget } from "three";
import {
  StandardNodeLibrary,
  Renderer,
  WebGLBackend,
  WebGPUBackend,
  RenderTarget as RefTarget,
  Mesh as RefMesh,
  MeshBasicMaterial,
  OrthographicCamera as RefCamera,
  PlaneGeometry,
  Scene as RefScene,
  UnsignedByteType,
  LinearSRGBColorSpace,
} from "three/webgpu";

function classicSortHost() {
  const ref = new WebGLRenderer();
  return {
    ref,
    initializeOutput: (rt) => ref.setRenderTarget(rt),
    setSort(opaque, transparent) {
      ref.setOpaqueSort(opaque);
      ref.setTransparentSort(transparent);
    },
  };
}

function commonSortHost(gpu) {
  const ref = new Renderer(gpu ? new WebGPUBackend() : new WebGLBackend(), {
    outputBufferType: UnsignedByteType,
  });
  ref.library = new StandardNodeLibrary();
  ref.outputColorSpace = LinearSRGBColorSpace;
  return {
    ref,
    async initializeOutput(rt, target) {
      await ref.init();
      ref.setOutputRenderTarget(rt);
      if (
        ref.getOutputRenderTarget() !== rt ||
        target.format !== "rgba8" ||
        ref.getOutputBufferType() !== rt.texture.type ||
        ref.getColorBufferType() !== UnsignedByteType
      )
        throw Error("output target type");
    },
    setSort(opaque, transparent) {
      ref.setOpaqueSort(opaque);
      ref.setTransparentSort(transparent);
      // The explicit output target and sort callbacks survive GL state resets.
      if (!gpu) ref.resetState();
    },
  };
}

window.sortProbe = (mode) =>
  observe(mode === "gl" ? { WebGLBackend: "resetState" } : {}, async () => {
    const gpu = mode === "gpu",
      classic = mode === "classic";
    const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
    const { ref, setSort, initializeOutput } = classic
      ? classicSortHost()
      : commonSortHost(gpu);
    const target = new RenderTarget({ width: 16, height: 16 });
    const rt = classic ? new WebGLRenderTarget(16, 16) : new RefTarget(16, 16);
    const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
    const rc = new RefCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.set(0, 0, 3);
    rc.position.z = 3;
    const scene = new Scene(),
      rs = new RefScene();
    scene.add(camera);
    const geometry = planeGeometry({ width: 1, height: 2 }),
      rg = new PlaneGeometry(1, 2);
    const resources = [target, rt, geometry, rg];
    const samples = [];
    try {
      await native.initialize({ canvas: document.createElement("canvas") });
      await initializeOutput(rt, target);
      for (const transparent of [false, true]) {
        for (const [i, color] of [
          [1, 0xff0000],
          [2, 0x00ff00],
        ]) {
          const mat = new UnlitMaterial({
            transparent,
            color: i === 1 ? [1, 0, 0, 1] : [0, 1, 0, 1],
          });
          const rm = new MeshBasicMaterial({ transparent, color });
          resources.push(mat, rm);
          const m = new Mesh(geometry, mat),
            r = new RefMesh(rg, rm);
          m.position.set(transparent ? 0.5 : -0.5, 0, 0);
          r.position.x = transparent ? 0.5 : -0.5;
          m.renderOrder = r.renderOrder = i;
          scene.add(m);
          rs.add(r);
        }
      }
      resolveWorldTransforms(scene);
      const reverse = (a, b) => b.renderOrder - a.renderOrder;
      const view = createFullscreenViewport(camera);
      for (const [opaqueSort, transparentSort] of [
        [reverse, null],
        [null, reverse],
        [null, null],
      ]) {
        setSort(opaqueSort, transparentSort);
        native.render(
          scene,
          [
            {
              ...view,
              sorting: new RenderListSorting(opaqueSort, transparentSort),
            },
          ],
          undefined,
          target,
        );
        ref.render(rs, rc);
        const ours = new Uint8Array(await native.readPixels(target));
        const theirs = await ref.readRenderTargetPixelsAsync(
          rt,
          0,
          0,
          16,
          16,
          ...(classic ? [new Uint8Array(1024)] : []),
        );
        if (
          ours.length !== 1024 ||
          theirs.length !== 1024 ||
          !ours.every((v, i) => v === theirs[i])
        )
          throw Error(
            "sort " +
              samples.length +
              " " +
              ours.slice(24, 40) +
              " vs " +
              theirs.slice(24, 40),
          );
        samples.push([ours[0], ours[32]]);
      }
      return samples;
    } finally {
      for (const resource of resources) resource.dispose();
      native.dispose();
      ref.dispose();
    }
  });

window.occlusionProbe = (gpu) =>
  observe(
    { [gpu ? "WebGPUBackend" : "WebGLBackend"]: "resolveOccludedAsync" },
    async () => {
      const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
      const gl = new WebGLBackend(),
        wg = new WebGPUBackend();
      const ref = new Renderer(gpu ? wg : gl);
      ref.library = new StandardNodeLibrary();
      const target = new RenderTarget({ width: 32, height: 32 }),
        rt = new RefTarget(32, 32);
      const camera = new OrthographicCamera({
        left: -2,
        right: 2,
        top: 2,
        bottom: -2,
        near: 0.1,
        far: 10,
      });
      const rc = new RefCamera(-2, 2, 2, -2, 0.1, 10);
      const scene = new Scene(),
        rs = new RefScene();
      const geometry = planeGeometry({ width: 1, height: 1 }),
        rg = new PlaneGeometry(1, 1),
        probeGeometry = new PlaneGeometry(0.25, 0.25);
      const material = new UnlitMaterial(),
        rm = new MeshBasicMaterial();
      const wall = new Mesh(geometry, material),
        refWall = new RefMesh(rg, rm);
      wall.position.set(0, 0, -2);
      refWall.position.z = -2;
      scene.add(wall, camera);
      rs.add(refWall);
      const boxes = [],
        probes = [];
      for (const [x, z] of [
        [0, -3],
        [1, -3],
        [0, -1],
      ]) {
        boxes.push(
          new Box3(
            new Vector3(x - 0.125, -0.125, z),
            new Vector3(x + 0.125, 0.125, z),
          ),
        );
        const m = new RefMesh(probeGeometry, rm);
        m.position.set(x, 0, z);
        m.occlusionTest = true;
        m.renderOrder = 1;
        rs.add(m);
        probes.push(m);
      }
      try {
        await native.initialize({ canvas: document.createElement("canvas") });
        await ref.init();
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const projection = new Matrix4()
          .copy(camera.projectionMatrix)
          .multiply(camera.viewMatrix);
        const visible = await (gpu ? gpuQuery : glQuery)(
          native,
          target,
          projection,
          boxes,
        );
        ref.setRenderTarget(rt);
        let pass;
        refWall.onBeforeRender = () => {
          pass = ref._currentRenderContext;
        };
        ref.render(rs, rc);
        ref.render(rs, rc);
        for (let i = 0; i < 90; i++) {
          if (
            (gpu
              ? wg.isOccluded(pass, probes[0])
              : gl.isOccluded(pass, probes[0])) !== undefined
          )
            break;
          await new Promise(requestAnimationFrame);
        }
        const backend = probes.map((o) =>
          gpu ? wg.isOccluded(pass, o) : gl.isOccluded(pass, o),
        );
        let reported;
        refWall.onBeforeRender = () => {
          reported = probes.map((o) => ref.isOccluded(o));
        };
        ref.render(rs, rc);
        if (
          !reported?.every(
            (value, i) => value === backend[i] && value === !visible[i],
          )
        )
          throw Error(
            "occlusion: " + JSON.stringify({ visible, backend, reported }),
          );
        return visible;
      } finally {
        for (const resource of [
          geometry,
          rg,
          probeGeometry,
          material,
          rm,
          target,
          rt,
          native,
          ref,
        ])
          resource.dispose();
      }
    },
  );

document.body.dataset.sortProbe = "ready";
