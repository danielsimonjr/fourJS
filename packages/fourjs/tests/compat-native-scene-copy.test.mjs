import { expect, it, vi } from "vitest";
import { boxGeometry, liveGeometryCount } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, Texture, liveTextureCount } from "@fourjs/render";
import {
  Bone,
  DirectionalLight,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  SpotLight,
} from "@fourjs/scene";
import {
  convertNativeScene,
  disposeCompatTree,
} from "../src/compat/addons/loaders/native-scene.js";

it("copies shared geometry, material and texture data and disposes each shared copy once", () => {
  const before = [liveGeometryCount(), liveTextureCount()];
  const scene = new Group();
  const geometry = boxGeometry();
  const pixels = Uint8Array.of(12, 34, 56, 255);
  const map = new Texture({ width: 1, height: 1, data: pixels });
  const unlit = new UnlitMaterial({
    color: [0.25, 0.5, 1, 0.5],
    opacity: 0.5,
    side: "back",
    map,
  });
  const standard = new StandardMaterial({
    roughness: 0.25,
    metalness: 0.75,
    side: "double",
    map,
  });
  scene.add(new Mesh(geometry, unlit));
  scene.add(new Mesh(geometry, unlit));
  scene.add(new Mesh(geometry, standard));
  const copy = convertNativeScene(scene);
  try {
    const [first, second, third] = copy.children;
    expect(first.geometry).toBe(second.geometry);
    expect(first.geometry).toBe(third.geometry);
    expect(first.material).toBe(second.material);
    expect(first.material.opacity).toBe(0.25);
    expect(first.material.transparent).toBe(true);
    expect(first.material.side).toBe(1);
    expect(third.material.side).toBe(2);
    expect(third.material.roughness).toBe(0.25);
    expect(third.material.metalness).toBe(0.75);
    expect(first.material.map).toBe(third.material.map);
    pixels[0] = 99;
    expect(Array.from(first.material.map.image.data)).toEqual([
      12, 34, 56, 255,
    ]);
    const gpuBuffer = vi.spyOn(first.geometry, "dispose");
    const copiedMap = vi.spyOn(first.material.map, "dispose");
    disposeCompatTree(copy);
    expect(gpuBuffer).toHaveBeenCalledTimes(1);
    expect(copiedMap).toHaveBeenCalledTimes(1);
  } finally {
    geometry.dispose();
    map.dispose();
    unlit.dispose();
    standard.dispose();
  }
  expect([liveGeometryCount(), liveTextureCount()]).toEqual(before);
});

it("copies native cameras, lights and bones with their named hierarchy", () => {
  const scene = new Group();
  const bone = new Bone();
  bone.name = "Joint";
  bone.position.set(2, 3, 5);
  scene.add(bone);
  const perspective = new PerspectiveCamera({
    fov: Math.PI / 4,
    aspect: 2,
    near: 1,
    far: 16,
  });
  const orthographic = new OrthographicCamera({
    left: -4,
    right: 4,
    top: 2,
    bottom: -2,
    near: 1,
    far: 16,
  });
  bone.add(perspective);
  bone.add(orthographic);
  scene.add(new DirectionalLight({ intensity: 2 }));
  scene.add(new PointLight({ intensity: 3, range: 8 }));
  scene.add(
    new SpotLight({
      intensity: 4,
      range: 16,
      innerConeAngle: Math.PI / 8,
      outerConeAngle: Math.PI / 4,
    }),
  );
  const converted = convertNativeScene(scene);
  try {
    const [joint, directional, point, spot] = converted.children;
    expect(joint.type).toBe("Bone");
    expect(joint.name).toBe("Joint");
    expect(joint.position.toArray()).toEqual([2, 3, 5]);
    expect(joint.children.map((camera) => camera.type)).toEqual([
      "PerspectiveCamera",
      "OrthographicCamera",
    ]);
    expect([joint.children[0].aspect, joint.children[1].left]).toEqual([2, -4]);
    expect([directional.intensity, point.distance, spot.distance]).toEqual([
      2, 8, 16,
    ]);
    expect(spot.penumbra).toBe(0.5);
  } finally {
    disposeCompatTree(converted);
  }
});
