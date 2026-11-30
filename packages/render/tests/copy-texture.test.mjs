import { expect, it } from "vitest";
import * as THREE from "three";
import {
  ArrayTexture,
  Texture,
  RenderTarget,
  cloneDataTexture,
  copyTextureSource,
  cloneRenderTarget,
} from "../src/index.js";

it("matches r187 shared image data and independent sampling and disposal for a volume clone", () => {
  const data = Uint8Array.of(4, 8, 16, 32, 2, 4, 8, 16);
  const ref = new THREE.Data3DTexture(data, 2, 2, 2),
    reference = ref.clone();
  const texture = new Texture({
    dimension: "3d",
    depth: 2,
    width: 2,
    height: 2,
    format: "r8unorm",
    data,
    wrapR: "repeat",
  });
  const clone = cloneDataTexture(texture.source),
    isolated = cloneDataTexture(texture.source, true);
  try {
    expect(reference.image.data).toBe(ref.image.data);
    expect(clone.data).toBe(texture.data);
    expect([clone.width, clone.height, clone.depth]).toEqual([
      reference.width,
      reference.height,
      reference.depth,
    ]);
    expect(clone.source).not.toBe(texture.source);
    expect(clone.id).not.toBe(texture.id);
    clone.source = { ...clone.source, wrapR: "mirrored-repeat" };
    expect(texture.wrapR).toBe("repeat");
    const before = clone.version;
    data[0] = 255;
    clone.markDirty();
    expect(clone.version).toBe(before + 1);
    expect(isolated.data[0]).toBe(4);
    texture.dispose();
    expect(clone.data[0]).toBe(255);
  } finally {
    clone.dispose();
    texture.dispose();
    isolated.dispose();
    ref.dispose();
    reference.dispose();
  }
});

it("keeps authored mip inventories independent, retains array updates, and supports copying into existing storage", () => {
  const layer = Uint8Array.of(3, 9),
    arr = cloneDataTexture({
      width: 1,
      height: 1,
      depth: 2,
      dimension: "array",
      format: "r8unorm",
      data: layer,
    });
  const target = new Texture({ width: 1, height: 1 });
  const radianceMips = [new Uint8Array(48)];
  const levels = [new Uint8Array(16), new Uint8Array(16)];
  try {
    expect(arr).toBeInstanceOf(ArrayTexture);
    arr.addLayerUpdate(1);
    expect([...arr.getDirtyLayers(0).get(1)]).toEqual([9]);
    const descriptor = {
      width: 4,
      height: 4,
      format: "bc7-rgba-unorm",
      levels,
    };
    const previous = target.id;
    target.source = copyTextureSource(descriptor);
    expect(target.id).toBe(previous);
    expect(target.version).toBe(1);
    expect(target.levels).not.toBe(levels);
    expect(target.levels[0]).toBe(levels[0]);
    expect(copyTextureSource(descriptor, true).levels[0]).not.toBe(levels[0]);
    const radiant = {
      dimension: "cube",
      width: 2,
      height: 2,
      format: "rgba16float",
      mipmaps: true,
      data: new Uint8Array(192),
      radianceMips,
    };
    const captured = {
      ...radiant,
      radianceMips: undefined,
      cubeMips: radianceMips,
    };
    const shared = copyTextureSource(captured);
    expect(shared.cubeMips).not.toBe(radianceMips);
    expect(shared.cubeMips[0]).toBe(radianceMips[0]);
    expect(copyTextureSource(captured, true).cubeMips[0]).not.toBe(
      radianceMips[0],
    );
    const independent = cloneDataTexture(radiant, true);
    try {
      expect(independent.radianceMips[0]).not.toBe(radianceMips[0]);
    } finally {
      independent.dispose();
    }
  } finally {
    arr.dispose();
    target.dispose();
  }
});

it("clones attachments structurally with distinct owners as Three.RenderTarget does", () => {
  for (const options of [
    { depthTexture: true },
    { stencil: true, samples: 4 },
    { depth: false, format: "rgba16float" },
  ]) {
    const rt = new RenderTarget({ width: 8, height: 4, ...options }),
      clone = cloneRenderTarget(rt);
    const ref = new THREE.RenderTarget(8, 4, {
        depthBuffer: rt.depth,
        stencilBuffer: rt.stencil,
        samples: rt.samples,
      }),
      other = ref.clone();
    try {
      expect([
        clone.width,
        clone.height,
        clone.depth,
        clone.stencil,
        clone.samples,
      ]).toEqual([
        other.width,
        other.height,
        other.depthBuffer,
        other.stencilBuffer,
        other.samples,
      ]);
      expect(clone.depthTexture).toBe(rt.depthTexture);
      expect(clone.format).toBe(rt.format);
      expect(clone.colorTexture).not.toBe(rt.colorTexture);
      rt.dispose();
      expect(clone.disposed).toBe(false);
      expect(() => cloneRenderTarget(rt)).toThrow(/disposed/);
    } finally {
      rt.dispose();
      clone.dispose();
      ref.dispose();
      other.dispose();
    }
  }
});
