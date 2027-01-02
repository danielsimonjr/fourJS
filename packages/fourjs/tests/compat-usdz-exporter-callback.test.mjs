import { expect, it, vi } from "vitest";
import { BoxGeometry } from "../src/compat/geometry.js";
import { Mesh } from "../src/compat/mesh.js";
import { Scene } from "../src/compat/object3d.js";
import { MeshStandardMaterial } from "../src/compat/standard.js";
import { USDZExporter } from "../src/compat/addons/exporters/USDZExporter.js";
import { USDZLoader } from "../src/compat/addons/loaders/USDZLoader.js";
import { disposeCompatTree } from "../src/compat/addons/loaders/native-scene.js";

it("exports a hidden mesh only when visibility filtering is disabled", async () => {
  const scene = new Scene();
  const geometry = new BoxGeometry(2, 2, 2);
  const material = new MeshStandardMaterial();
  const visible = new Mesh(geometry, material);
  const hidden = new Mesh(geometry, material);
  hidden.visible = false;
  hidden.position.set(10, 0, 0);
  scene.add(visible, hidden);

  const exporter = new USDZExporter();
  try {
    for (const [options, expected] of [
      [undefined, [0]],
      [{ onlyVisible: false }, [0, 10]],
    ]) {
      const done = vi.fn();
      const fail = vi.fn();
      exporter.parse(scene, done, fail, options);
      expect(done).toHaveBeenCalledTimes(1);
      expect(fail).not.toHaveBeenCalled();
      const bytes = done.mock.calls[0][0];
      const restored = await new USDZLoader().parse(bytes);
      try {
        restored.updateMatrixWorld(true);
        const worldMeshCenters = [];
        restored.traverse((object) => {
          if (!object.isMesh) return;
          const source = object.geometry.getAttribute("position");
          const xs = [];
          for (let index = 0; index < source.count; index++)
            xs.push(source.getX(index));
          const center = (Math.min(...xs) + Math.max(...xs)) / 2;
          worldMeshCenters.push(center + object.matrixWorld.elements[12]);
        });
        expect(worldMeshCenters.sort((a, b) => a - b)).toEqual(expected);
      } finally {
        disposeCompatTree(restored);
      }
    }
  } finally {
    disposeCompatTree(scene);
  }
});

it("reports traversal errors through the callback and promise entry points", async () => {
  const exporter = new USDZExporter();
  const scene = new Scene();
  const failure = new Error("Unable to update the scene");
  const update = vi.spyOn(scene, "updateMatrixWorld").mockImplementation(() => {
    throw failure;
  });
  try {
    const done = vi.fn();
    const fail = vi.fn();
    exporter.parse(scene, done, fail);
    expect(done).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledExactlyOnceWith(failure);
    expect(() => exporter.parse(scene)).toThrow(failure);
    await expect(exporter.parseAsync(scene)).rejects.toBe(failure);
  } finally {
    update.mockRestore();
    scene.dispose();
  }
});
