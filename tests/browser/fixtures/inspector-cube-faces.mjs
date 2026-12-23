import { parseThreeTextureResources } from "fourJS";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/inspector-cube-faces.json" with { type: "json" };

/** Compares each world-axis face using a different color in each quadrant. */
export async function cubeFaceFrames(view, readPreview, useGpu) {
  const r187 = recordedPage(recording).inOrder(useGpu ? "webgpu" : "webgl");
  const source = r187("scene");
  const resources = parseThreeTextureResources(source.json);
  const native = resources.resolveTexture(source.cube);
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
      if (face === 3) {
        faceMenu.value = String(face);
        faceMenu.dispatchEvent(new Event("change"));
        await view.refresh();
      } else await view.setLayer(face);
      // Canvas rows from top to bottom.
      const expected = r187(`face ${face}`);
      frames.push({
        face,
        actual: readPreview(),
        expected,
      });
    }
  } finally {
    view.remove("Cube");
    await view.refresh();
    resources.dispose();
  }
  return frames;
}
