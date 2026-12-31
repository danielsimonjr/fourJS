import { expect, it } from "vitest";
import * as F from "../src/compat/three.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

const samples = [
  [0, 0],
  [1, 0],
  [0, 1],
  [0.31, 0.69],
];
// Compare the UVs that the r187 draw uniforms produce with the packed affine
// rows read by the native standard shaders. The rows are relative to identity.
function expectTransform(native, uvs) {
  const rows = native.textureTransformRows ?? new Float32Array(8);
  for (const [i, [u, v]] of samples.entries()) {
    expect(u + u * rows[0] + v * rows[1] + rows[2]).toBeCloseTo(uvs[i][0], 6);
    expect(v + u * rows[4] + v * rows[5] + rows[6]).toBeCloseTo(uvs[i][1], 6);
  }
}

for (const Material of [F.MeshStandardMaterial, F.MeshPhysicalMaterial]) {
  it(
    Material.name +
      " refreshes automatically centered UVs and explicit matrices on successive draws",
    () => {
      const r187 = recording.inOrder(Material.name);
      const map = new F.DataTexture(new Uint8Array(16), 2, 2);
      const material = new Material({ map });
      const mesh = new F.Mesh(new F.BoxGeometry(), material);
      const native = mesh.native.material;
      expect(native.textureTransformRows).toBeNull();
      map.offset.set(0.25, 0.4);
      map.repeat.set(-2, 3);
      map.center.set(0.35, 0.6);
      map.rotation = 0.78;
      mesh.syncResources();
      expectTransform(native, r187("uvs"));
      const version = native.version;
      mesh.syncResources();
      expect(native.version).toBe(version);
      const clone = material.clone();
      expectTransform(clone.native, r187("uvs"));
      map.matrixAutoUpdate = false;
      map.matrix.set(2, 0.45, 0.15, -0.22, -1, 0.1, 0, 0, 1);
      mesh.syncResources();
      expectTransform(native, r187("uvs"));
      expectTransform(clone.native, r187("uvs"));
      map.matrix.elements[6] = 0.9;
      mesh.syncResources();
      expectTransform(native, r187("uvs"));
      map.matrixAutoUpdate = true;
      mesh.syncResources();
      expectTransform(native, r187("uvs"));
      material.map = null;
      expect(native.textureTransformRows).toBeNull();
      expect(native.map).toBeNull();
      material.setValues({ map });
      expectTransform(native, r187("uvs"));
      const target = new F.WebGLRenderTarget(2, 2);
      material.map = target.texture;
      expect(native.textureTransformRows).toBeNull();
      expect(native.map).toBe(target.texture);
      expectTransform(clone.native, r187("uvs"));
      material.map = null;
      target.dispose();
      mesh.geometry.dispose();
      material.dispose();
      clone.dispose();
      map.dispose();
    },
  );
}
it("leaves the previous map and UV matrix intact after an invalid replacement", () => {
  const map = new F.DataTexture(new Uint8Array(4), 1, 1);
  map.offset.x = 0.5;
  const material = new F.MeshStandardMaterial({ map });
  const native = material.native;
  const bad = new F.DataTexture(new Uint8Array(4), 1, 1);
  bad.matrixAutoUpdate = false;
  bad.matrix.elements[5] = 2;
  expect(() => {
    material.map = bad;
  }).toThrow(/affine/);
  expect(material.map).toBe(map);
  expect(native.map).toBe(map.native);
  expect(native.textureTransformRows[2]).toBe(0.5);
  bad.mapping = F.EquirectangularReflectionMapping;
  expect(() => {
    material.map = bad;
  }).toThrow(/UV mapping/);
  expect(material.map).toBe(map);
  expect(native.map).toBe(map.native);
  expect(native.textureTransformRows[2]).toBe(0.5);
  bad.mapping = F.UVMapping;
  bad.dispose();
  expect(() => {
    material.map = bad;
  }).toThrow(/disposed/);
  expect(material.map).toBe(map);
  material.dispose();
  map.dispose();
});
