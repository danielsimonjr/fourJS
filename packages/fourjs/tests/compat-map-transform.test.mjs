import { expect, it } from "vitest";
import * as T from "three";
import { WebGLMaterials } from "three/src/renderers/webgl/WebGLMaterials.js";
import * as F from "../src/compat/three.js";

// Compare the r187 uniforms prepared for the draw with the packed affine
// rows read by the native standard shaders. The rows are relative to identity.
function expectTransform(native, reference) {
  const uniforms = T.UniformsUtils.clone(T.ShaderLib.physical.uniforms);
  WebGLMaterials({}, new WeakMap([[reference, {}]])).refreshMaterialUniforms(
    uniforms,
    reference,
    1,
    1,
  );
  expect(uniforms.map.value).toBe(reference.map);
  const rows = native.textureTransformRows ?? new Float32Array(8);
  for (const [u, v] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [0.31, 0.69],
  ]) {
    const uv = new T.Vector2(u, v).applyMatrix3(uniforms.mapTransform.value);
    expect(u + u * rows[0] + v * rows[1] + rows[2]).toBeCloseTo(uv.x, 6);
    expect(v + u * rows[4] + v * rows[5] + rows[6]).toBeCloseTo(uv.y, 6);
  }
}

for (const [Material, Reference] of [
  [F.MeshStandardMaterial, T.MeshStandardMaterial],
  [F.MeshPhysicalMaterial, T.MeshPhysicalMaterial],
]) {
  it(
    Material.name +
      " refreshes automatically centered UVs and explicit matrices on successive draws",
    () => {
      const map = new F.DataTexture(new Uint8Array(16), 2, 2);
      const expected = new T.DataTexture(new Uint8Array(16), 2, 2);
      const source = new Reference({ map: expected });
      const material = new Material({ map });
      const mesh = new F.Mesh(new F.BoxGeometry(), material);
      const native = mesh.native.material;
      expect(native.textureTransformRows).toBeNull();
      for (const texture of [map, expected]) {
        texture.offset.set(0.25, 0.4);
        texture.repeat.set(-2, 3);
        texture.center.set(0.35, 0.6);
        texture.rotation = 0.78;
      }
      mesh.syncResources();
      expectTransform(native, source);
      const version = native.version;
      mesh.syncResources();
      expect(native.version).toBe(version);
      const clone = material.clone();
      expectTransform(clone.native, source);
      for (const texture of [map, expected]) {
        texture.matrixAutoUpdate = false;
        texture.matrix.set(2, 0.45, 0.15, -0.22, -1, 0.1, 0, 0, 1);
      }
      mesh.syncResources();
      expectTransform(native, source);
      expectTransform(clone.native, source);
      map.matrix.elements[6] = expected.matrix.elements[6] = 0.9;
      mesh.syncResources();
      expectTransform(native, source);
      for (const texture of [map, expected]) texture.matrixAutoUpdate = true;
      mesh.syncResources();
      expectTransform(native, source);
      material.map = null;
      expect(native.textureTransformRows).toBeNull();
      expect(native.map).toBeNull();
      material.setValues({ map });
      expectTransform(native, source);
      const target = new F.WebGLRenderTarget(2, 2);
      material.map = target.texture;
      expect(native.textureTransformRows).toBeNull();
      expect(native.map).toBe(target.texture);
      expectTransform(clone.native, source);
      material.map = null;
      target.dispose();
      mesh.geometry.dispose();
      material.dispose();
      clone.dispose();
      source.dispose();
      map.dispose();
      expected.dispose();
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
  bad.dispose();
  expect(() => {
    material.map = bad;
  }).toThrow(/disposed/);
  expect(material.map).toBe(map);
  material.dispose();
  map.dispose();
});
