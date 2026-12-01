import { parseThreeTextureResources } from "fourJS";
import * as T from "three/webgpu";
import { cubeTexture, uniform, uv } from "three/tsl";

/** Compares each world-axis face using a different color in each quadrant. */
export async function cubeFaceFrames(view, readPreview, three, viewer, target) {
  const faceData = Array.from({ length: 6 }, (_, face) => {
    const pixels = Uint8Array.from(
      Array.from({ length: 4 }, (_, q) => [
        22 + 36 * face,
        34 + 60 * q,
        220 - 14 * face - 12 * q,
        255,
      ]).flat(),
    );
    return new T.DataTexture(pixels, 2, 2);
  });
  const cube = new T.CubeTexture(faceData);
  cube.minFilter = cube.magFilter = T.NearestFilter;
  cube.needsUpdate = true;
  const scene = new T.Scene();
  scene.background = cube;
  const resources = parseThreeTextureResources(scene.toJSON());
  const native = resources.resolveTexture(cube.uuid);
  const axis = uniform(new T.Vector3(1, 0, 0)),
    up = uniform(new T.Vector3(0, 1, 0)),
    right = uniform(new T.Vector3(0, 0, 1));
  const xy = uv().mul(2).sub(1);
  // QuadMesh UVs start at the top of the displayed image.
  const direction = axis.add(right.mul(xy.x)).sub(up.mul(xy.y));
  const { quad } = viewer.getCanvasDataByNode(three, {
    id: 275,
    getName: () => "Cube faces",
    callback: null,
    node: cubeTexture(cube, direction),
  });
  const frames = [];
  try {
    view.add("Cube", native);
    await view.select("Cube");
    const faceMenu = document.querySelector('#native [aria-label="Cube face"]');
    for (const [face, forward] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ].entries()) {
      axis.value.fromArray(forward);
      up.value.set(0, forward[1] === 0 ? 1 : 0, -forward[1]);
      right.value.crossVectors(axis.value, up.value);
      if (face === 3) {
        faceMenu.value = String(face);
        faceMenu.dispatchEvent(new Event("change"));
        await view.refresh();
      } else await view.setLayer(face);
      three.setRenderTarget(target);
      quad.render(three);
      const raw = await three.readRenderTargetPixelsAsync(target, 0, 0, 16, 16);
      // Compare canvas rows top to bottom. WebGL readPixels starts at the lower
      // left, while WebGPU copies its texture from the upper left.
      const expected = new Uint8Array(raw.length);
      for (let y = 0; y < 16; y++) {
        const from = three.backend.isWebGPUBackend ? y : 15 - y;
        expected.set(raw.subarray(64 * from, 64 * from + 64), 64 * y);
      }
      frames.push({
        face,
        actual: readPreview(),
        expected: Array.from(expected),
      });
    }
  } finally {
    view.remove("Cube");
    await view.refresh();
    resources.dispose();
    cube.dispose();
    for (const data of faceData) data.dispose();
  }
  return frames;
}
