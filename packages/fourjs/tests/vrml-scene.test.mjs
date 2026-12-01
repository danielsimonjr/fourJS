import { expect, it } from "vitest";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import { createVrmlLoader } from "@fourjs/assets";
import { instantiateVrml } from "../src/vrml.js";

const header = "#VRML V2.0 utf8\n";
const text =
  header +
  `
DEF Clock TimeSensor { cycleInterval 2 }
DEF Spin OrientationInterpolator { key [0,1] keyValue [0 1 0 0, 0 1 0 3] }
WorldInfo { title "First" }
WorldInfo { title "Viewing rig" info ["Foreground", "Background"] }
DEF Rig Collision { collide FALSE proxy Shape { geometry Box {} } children [
 DEF Lens PerspectiveCamera { heightAngle 1.2 position 2 3 7 orientation 0 0 4 0.2 focalDistance 6 }
 DEF Plan OrthographicCamera { height 6 }
]}
DEF Link Anchor { url ["outside.wrl"] children [USE Rig] }
DEF Dusk Background {
 skyAngle [0.8, 2.1] skyColor [.25 .1 0, .8 .5 .2, .2 .4 1]
 groundAngle [.7, 1.4] groundColor [.02 .3 .1, .2 .4 .5, .7 .6 .4]
}
Group { children [USE Dusk] }
Background { skyColor [.5 .75 .25] }
ROUTE Clock.fraction_changed TO Spin.set_fraction`;

it("loads the same grouping, metadata, camera projections and gradient surfaces as r187", async () => {
  const ref = new VRMLLoader().parse(text, "");
  const loader = createVrmlLoader();
  const asset = loader.parse(text);
  expect(await loader.load(new Response(text), "world.wrl")).toEqual(asset);
  const native = instantiateVrml(asset);
  expect(native.scene.metadata.worldInfo).toEqual(ref.userData.worldInfo);
  const refCameras = [],
    refMeshes = [];
  ref.traverse((node) => {
    if (node.isCamera) refCameras.push(node);
    if (node.isMesh) refMeshes.push(node);
  });
  const names = (node) => [node.name, node.children.map(names)];
  expect(names(native.scene)).toEqual(names(ref));
  expect(native.cameras).toHaveLength(4);
  for (const [i, camera] of native.cameras.entries()) {
    const source = refCameras[i];
    expect(camera.transform.position.x).toBe(source.position.x);
    expect(camera.transform.position.y).toBe(source.position.y);
    expect(camera.transform.position.z).toBe(
      source.isPerspectiveCamera ? 7 : 0,
    );
    for (const key of ["x", "y", "z", "w"])
      expect(camera.transform.rotation[key]).toBeCloseTo(
        source.quaternion[key],
        10,
      );
    expect(camera.metadata.focalDistance).toBe(source.userData.focalDistance);
    expect(camera.near).toBe(source.near);
    expect(camera.far).toBe(source.far);
    if (source.isPerspectiveCamera) {
      expect(camera.fieldOfView).toBeCloseTo((source.fov * Math.PI) / 180, 12);
      expect(camera.focus).toBe(6);
    } else
      expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([
        source.left,
        source.right,
        source.top,
        source.bottom,
      ]);
  }
  expect(native.meshes).toHaveLength(5);
  expect(native.meshes.map((mesh) => mesh.renderLayer)).toEqual(
    Array.from({ length: 5 }, (_, i) => Number.MIN_SAFE_INTEGER + i),
  );
  for (const [i, mesh] of native.meshes.entries()) {
    const { geometry, material } = refMeshes[i];
    expect(mesh.geometry.positions).toEqual(geometry.attributes.position.array);
    expect(mesh.material.side).toBe("back");
    expect(mesh.material.unlit).toBe(true);
    expect(mesh.material.depthWrite).toBe(material.depthWrite);
    expect(mesh.material.depthTest).toBe(material.depthTest);
    expect(mesh.material.vertexColors).toBe(material.vertexColors);
    if (material.vertexColors) {
      const actual = mesh.geometry.colors,
        expected = geometry.attributes.color;
      let maxDifference = 0;
      for (const j of geometry.index.array) {
        for (let c = 0; c < 3; c++)
          maxDifference = Math.max(
            maxDifference,
            Math.abs(actual[4 * j + c] - expected.array[3 * j + c]),
          );
        expect(actual[4 * j + 3]).toBe(1);
      }
      expect(maxDifference).toBeLessThan(1e-6);
    } else {
      for (const [c, v] of material.color.toArray().entries())
        expect(mesh.material.baseColor[c]).toBeCloseTo(v, 9);
    }
  }
  expect(native.meshes[2].geometry).toBe(native.meshes[0].geometry);
  expect(native.meshes[3].material).toBe(native.meshes[1].material);
  native.dispose();
});

it("uses the target viewport aspect and supports uniform ground and coincident floating-point heights", () => {
  const asset = createVrmlLoader().parse(
    header +
      "PerspectiveCamera {} OrthographicCamera {} Background { groundColor [.4 .5 .6] skyAngle [1e-12] skyColor [1 0 0, 0 0 1] }",
  );
  const inst = instantiateVrml(asset, undefined, 2);
  expect(inst.cameras[0].aspect).toBe(2);
  expect(inst.cameras[0].fieldOfView).toBeCloseTo((50 * Math.PI) / 180);
  expect(inst.cameras[1].left).toBe(-2);
  expect(inst.cameras[1].right).toBe(2);
  expect(inst.meshes[1].material.vertexColors).toBe(false);
  expect(inst.meshes[0].geometry.colors.every(Number.isFinite)).toBe(true);
  expect(() => instantiateVrml(asset, undefined, 0)).toThrow(/aspect/);
  inst.dispose();
});
