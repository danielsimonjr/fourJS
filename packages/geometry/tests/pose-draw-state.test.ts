import { expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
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
    const palette = Float32Array.from(new Matrix4().elements);
    const skin = new CpuSkinning(source),
      morph = new CpuMorphing(source);
    const update = () =>
      kind === "skin"
        ? skin.update(palette)
        : morph.update(new Float32Array([0.5]));
    source.addGroup(3, 3, 1);
    source.addGroup(0, 3, 0);
    source.setDrawRange(3, 3);
    source.drawRange.instanceCount = 2;
    const pose = update(),
      version = pose.version;
    // Face and material pairs that an r187 raycast hits in the same draw state.
    function verify(expected: number[][]) {
      const actual = pose.groups
        .flatMap((group) => {
          const range = geometryPrimitiveRange(pose, group);
          return range.count ? [[range.start / 3, group.materialIndex]] : [];
        })
        .sort((a, b) => a[0] - b[0]);
      expect(actual).toEqual(expected);
    }
    verify([[1, 1]]);
    expect(pose.groups[0]).not.toBe(source.groups[0]);
    expect(pose.drawRange.instanceCount).toBe(2);
    source.clearGroups();
    source.addGroup(0, 3, 1);
    source.setDrawRange(0, Infinity);
    delete source.drawRange.instanceCount;
    expect(update()).toBe(pose);
    expect(pose.version).toBe(version);
    expect(pose.drawRange.instanceCount).toBeUndefined();
    verify([[0, 1]]);
  },
);
