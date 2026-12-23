import { Box3, Matrix4, Vector3 } from "@fourjs/math";
import { queryBoundsVisibility as glQuery } from "@fourjs/render-webgl";
import { queryBoundsVisibility as gpuQuery } from "@fourjs/render-webgpu";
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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/r187-sort-query-page.json" with { type: "json" };

const recorded = recordedPage(recording);

window.sortProbe = async (mode) => {
  const r187 = recorded.inOrder("sort " + mode);
  const gpu = mode === "gpu",
    classic = mode === "classic";
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 16, height: 16 });
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.set(0, 0, 3);
  const scene = new Scene();
  scene.add(camera);
  const geometry = planeGeometry({ width: 1, height: 2 });
  const resources = [target, geometry];
  const samples = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    if (!classic && target.format !== "rgba8")
      throw Error("output target type");
    for (const transparent of [false, true]) {
      for (const i of [1, 2]) {
        const mat = new UnlitMaterial({
          transparent,
          color: i === 1 ? [1, 0, 0, 1] : [0, 1, 0, 1],
        });
        resources.push(mat);
        const m = new Mesh(geometry, mat);
        m.position.set(transparent ? 0.5 : -0.5, 0, 0);
        m.renderOrder = i;
        scene.add(m);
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
      const ours = new Uint8Array(await native.readPixels(target));
      const theirs = r187("pixels");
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
  }
};

window.occlusionProbe = async (gpu) => {
  const r187 = recorded.inOrder("occlusion " + (gpu ? "webgpu" : "webgl"));
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 32, height: 32 });
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 10,
  });
  const scene = new Scene();
  const geometry = planeGeometry({ width: 1, height: 1 });
  const material = new UnlitMaterial();
  const wall = new Mesh(geometry, material);
  wall.position.set(0, 0, -2);
  scene.add(wall, camera);
  const boxes = [];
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
  }
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(scene);
    native.render(scene, [createFullscreenViewport(camera)], undefined, target);
    const projection = new Matrix4()
      .copy(camera.projectionMatrix)
      .multiply(camera.viewMatrix);
    const visible = await (gpu ? gpuQuery : glQuery)(
      native,
      target,
      projection,
      boxes,
    );
    const reported = r187("occluded");
    if (
      reported.length !== visible.length ||
      !reported.every((value, i) => value === !visible[i])
    )
      throw Error("occlusion: " + JSON.stringify({ visible, reported }));
    return visible;
  } finally {
    for (const resource of [geometry, material, target, native])
      resource.dispose();
  }
};

document.body.dataset.sortProbe = "ready";
