import { expect, it } from "vitest";
import * as THREE from "three";
import { Vector3 } from "@fourjs/math";
import { Group, PerspectiveCamera } from "@fourjs/scene";
import { instantiateScene, serializeScene } from "@fourjs/serialization";
import { cloneSceneNode, copySceneNode } from "../src/scene-node-copy.js";
import { registerSceneNodeTypes } from "../src/scene-serializers.js";
import { writeThreeCamera } from "../src/three-camera-writer.js";
import { parseThreeObject } from "../src/three-object.js";
import { writeThreeObject } from "../src/three-scene-writer.js";

function compareAim(native, reference, target) {
  reference.lookAt(new THREE.Vector3(...target));
  native.lookAt(new Vector3(...target));
  const { x, y, z, w } = native.rotation;
  expect(
    Math.abs(reference.quaternion.dot(new THREE.Quaternion(x, y, z, w))),
  ).toBeCloseTo(1, 12);
}

it.each([THREE.PerspectiveCamera, THREE.OrthographicCamera])(
  "preserves the r187 %p roll after copying and reloading a parented camera",
  (CameraClass) => {
    const rig = new THREE.Group();
    rig.position.set(-1.5, 2, 0.25);
    rig.rotation.set(0.2, -0.6, 0.4);
    const camera = new CameraClass();
    rig.add(camera);
    camera.position.set(0.75, 3, -2);
    camera.up.set(0.25, 0, 2);
    camera.lookAt(new THREE.Vector3(1, -2, -3));

    const source = parseThreeObject(rig.toJSON());
    const native = source.nodes.get(camera.uuid);
    compareAim(native, camera, [2, 4.5, -3]);
    const copiedRig = cloneSceneNode(source.root);
    expect(copiedRig.children[0].up).not.toBe(native.up);
    compareAim(copiedRig.children[0], camera, [-3, 1, 5]);
    const io = registerSceneNodeTypes();
    const restored = instantiateScene(
      serializeScene(source.root, io.components, io.write),
      io.components,
      io.read,
    );
    compareAim(restored.children[0], camera, [2, -4, 3]);

    const json = writeThreeObject(restored);
    expect(json.object.up).toEqual([0, 1, 0]);
    expect(json.object.children[0].up).toEqual([0.25, 0, 2]);
    const reloaded = new THREE.ObjectLoader().parse(json);
    compareAim(native, reloaded.children[0], [-5, 4, -2]);

    const standalone = cloneSceneNode(native);
    const standaloneReference = new THREE.ObjectLoader().parse(
      writeThreeCamera(standalone),
    );
    expect(standaloneReference.up.toArray()).toEqual(camera.up.toArray());
    compareAim(standalone, standaloneReference, [2, 1, -6]);
    source.dispose();
  },
);

it("resets an existing copy to +Y and rejects malformed authored scene directions", () => {
  const target = new PerspectiveCamera();
  const retained = target.up;
  retained.set(2, 3, 4);
  copySceneNode(target, new PerspectiveCamera());
  expect(target.up).toBe(retained);
  expect(target.hasCustomUp).toBe(false);

  const record = new THREE.Group().toJSON();
  delete record.object.up;
  expect(parseThreeObject(record).root.hasCustomUp).toBe(false);
  for (const up of [
    [1, 0],
    [0, Infinity, 0],
  ])
    expect(() =>
      parseThreeObject({ ...record, object: { ...record.object, up } }),
    ).toThrow();
  const invalid = new Group();
  invalid.up.x = NaN;
  expect(() => writeThreeObject(invalid)).toThrow(/finite/);
});
