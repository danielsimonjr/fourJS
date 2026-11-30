import { expect, it } from "vitest";
import * as Three from "three";
import {
  BufferGeometry,
  CpuMorphing,
  CpuSkinning,
  geometryPrimitiveRange,
} from "../src/index.js";

it.each(["skin", "morph"])(
  "updates %s pose draw intervals without changing vertex buffers",
  (kind) => {
    const positions = new Float32Array([
      -1, -1, 0, 1, -1, 0, 0, 1, 0, -1, -1, -1, 1, -1, -1, 0, 1, -1,
    ]);
    const indices = new Uint16Array([0, 1, 2, 3, 4, 5]);
    const source = new BufferGeometry({
      positions,
      positions1: positions.slice(),
      indices,
      joints: new Uint16Array(24),
      weights: Float32Array.from({ length: 24 }, (_, i) =>
        i % 4 === 0 ? 1 : 0,
      ),
    });
    const palette = Float32Array.from(new Three.Matrix4().elements);
    const skin = new CpuSkinning(source),
      morph = new CpuMorphing(source);
    const update = () =>
      kind === "skin"
        ? skin.update(palette)
        : morph.update(new Float32Array([0.5]));
    const ref = new Three.BufferGeometry()
      .setIndex(new Three.BufferAttribute(indices, 1))
      .setAttribute("position", new Three.BufferAttribute(positions, 3));
    const mesh = new Three.Mesh(ref, [
      new Three.MeshBasicMaterial(),
      new Three.MeshBasicMaterial(),
    ]);
    const ray = new Three.Raycaster(
      new Three.Vector3(0, 0, 2),
      new Three.Vector3(0, 0, -1),
    );
    for (const geometry of [source, ref]) {
      geometry.addGroup(3, 3, 1);
      geometry.addGroup(0, 3, 0);
      geometry.setDrawRange(3, 3);
    }
    source.drawRange.instanceCount = 2;
    const pose = update(),
      version = pose.version;
    function verify() {
      const actual = pose.groups
        .flatMap((group) => {
          const range = geometryPrimitiveRange(pose, group);
          return range.count ? [[range.start / 3, group.materialIndex]] : [];
        })
        .sort((a, b) => a[0] - b[0]);
      expect(actual).toEqual(
        ray
          .intersectObject(mesh)
          .map((hit) => [hit.faceIndex, hit.face!.materialIndex]),
      );
    }
    verify();
    expect(pose.groups[0]).not.toBe(source.groups[0]);
    expect(pose.drawRange.instanceCount).toBe(2);
    for (const geometry of [source, ref]) {
      geometry.clearGroups();
      geometry.addGroup(0, 3, 1);
      geometry.setDrawRange(0, Infinity);
    }
    delete source.drawRange.instanceCount;
    expect(update()).toBe(pose);
    expect(pose.version).toBe(version);
    expect(pose.drawRange.instanceCount).toBeUndefined();
    verify();
  },
);
