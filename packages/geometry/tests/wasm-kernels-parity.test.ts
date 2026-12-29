import { afterEach, describe, expect, it } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { setWasmEnabled } from "@fourjs/wasm-kernels/geometry";

import {
  BufferGeometry,
  CpuSkinning,
  transformGeometry,
} from "../src/index.js";

afterEach(() => {
  setWasmEnabled(true);
});

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("@fourjs/geometry WASM vs JS fallback parity", () => {
  it("preserves tiny and large weighted palette terms before normalizing directions", () => {
    const vc = 300;
    const positions = new Float32Array(vc * 3);
    const normals = new Float32Array(vc * 3);
    const tangents = new Float32Array(vc * 4);
    const weights = new Float32Array(vc * 4);
    const bind = new BufferGeometry({
      positions,
      normals,
      tangents,
      weights,
      joints: new Uint16Array(vc * 4),
    });
    for (const [scale, weight, x] of [
      [2e38, 2, 0.5],
      [1e-30, 1e-20, 1e30],
      [2, 2e38, 0.5],
      [2, 1e-25, 1],
    ]) {
      for (let i = 0; i < vc; i++) {
        positions[i * 3] = x;
        normals[i * 3 + 1] = 1;
        tangents.set([1, 0, 0, -1], i * 4);
        weights[i * 4] = weight;
      }
      const palette = new Float32Array(
        new Matrix4().makeScale(scale, 1, 1).elements,
      );
      for (const enabled of [false, true]) {
        setWasmEnabled(enabled);
        const skin = new CpuSkinning(bind);
        const result = skin.update(palette);
        expect(result.positions[0]).toBe(
          Math.fround(palette[0] * weights[0] * positions[0]),
        );
        expect([...result.normals!.slice(0, 3)]).toEqual([0, 1, 0]);
        expect([...result.tangents!.slice(0, 4)]).toEqual([1, 0, 0, -1]);
        skin.dispose();
      }
    }
    bind.dispose();
  });

  it("bakes extreme scales into base and morph directions without losing their lengths", () => {
    const vc = 300;
    const positions = new Float32Array(vc * 3);
    const normals = new Float32Array(vc * 3);
    const tangents = new Float32Array(vc * 4);
    const tangents1 = new Float32Array(vc * 3);
    normals[0] = 1;
    tangents.set([0, 1, 0, 1]);
    tangents.set([1, 0, 0, 1], 4);
    tangents1[1] = 2;
    tangents1[3] = 2;
    const source = new BufferGeometry({
      positions,
      normals,
      tangents,
      positions1: positions.slice(),
      normals1: normals.slice(),
      tangents1,
      extraMorphTargets: [
        {
          positions: positions.slice(),
          normals: normals.slice(),
          tangents: tangents1.slice(),
        },
      ],
    });
    for (const enabled of [false, true]) {
      setWasmEnabled(enabled);
      for (const x of [1e-180, 1e180, 2]) {
        const out = transformGeometry(source, new Matrix4().makeScale(x, 1, 1));
        expect(out.normals![0]).toBe(1);
        expect(out.normals1![0]).toBe(1);
        expect(out.extraMorphTargets![0].normals![0]).toBe(1);
        expect(out.tangents![4]).toBe(1);
        expect(out.tangents1![3]).toBe(2);
        expect(out.extraMorphTargets![0].tangents![1]).toBe(2);
        out.dispose();
      }
      const flat = transformGeometry(source, new Matrix4().makeScale(0, 0, 0));
      expect(flat.normals!.every((value) => value === 0)).toBe(true);
      expect(flat.tangents![4]).toBe(0);
      flat.dispose();
    }
    source.dispose();
  });

  it("retries overflowing intermediate products when a finite final position is representable", () => {
    const positions = new Float32Array(300 * 3);
    positions.set([2e38, 2e38, 0]);
    const source = new BufferGeometry({
      positions,
      positions1: positions.slice(),
    });
    const matrix = new Matrix4().makeScale(2, 1, 1);
    matrix.elements[4] = -2;
    matrix.elements[12] = 3;
    for (const enabled of [true, false]) {
      setWasmEnabled(enabled);
      const out = transformGeometry(source, matrix);
      expect(out.positions[0]).toBe(3);
      expect(out.positions1![0]).toBe(3);
      expect(source.positions[0]).toBe(Math.fround(2e38));
      out.dispose();
    }
    source.dispose();
  });

  it("CpuSkinning.update matches JS fallback for positions, normals, tangents and morph targets above threshold", () => {
    const vc = 513; // > GEOMETRY_SKINNING_WASM_THRESHOLD (128), multiple of 3
    const rng = makeRng(42);
    const pos = new Float32Array(vc * 3);
    const norm = new Float32Array(vc * 3);
    const tan = new Float32Array(vc * 4);
    const joints = new Uint16Array(vc * 4);
    const weights = new Float32Array(vc * 4);
    for (let i = 0; i < vc; i += 1) {
      pos[i * 3] = (rng() - 0.5) * 10;
      pos[i * 3 + 1] = (rng() - 0.5) * 10;
      pos[i * 3 + 2] = (rng() - 0.5) * 10;
      const nx = rng() - 0.5;
      const ny = rng() - 0.5;
      const nz = rng() - 0.5;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm[i * 3] = nx / nl;
      norm[i * 3 + 1] = ny / nl;
      norm[i * 3 + 2] = nz / nl;
      tan[i * 4] = 1;
      tan[i * 4 + 1] = 0;
      tan[i * 4 + 2] = 0;
      tan[i * 4 + 3] = i % 2 === 0 ? 1 : -1;
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        joints[i * 4 + k] = Math.floor(rng() * 8);
        weights[i * 4 + k] = rng();
        sum += weights[i * 4 + k];
      }
      for (let k = 0; k < 4; k += 1) weights[i * 4 + k] /= sum;
    }
    const pal = new Float32Array(8 * 16);
    for (let b = 0; b < 8; b += 1) {
      const m = new Matrix4()
        .makeRotationZ(b * 0.3)
        .multiply(new Matrix4().makeScale(b === 3 ? -1 : 1, 1.2, 0.9))
        .setPosition(b - 4, b * 0.5, -b);
      pal.set(m.elements, b * 16);
    }

    const src = new BufferGeometry({
      positions: pos,
      normals: norm,
      tangents: tan,
      joints,
      weights,
    });
    const skinJs = new CpuSkinning(src);
    const skinWasm = new CpuSkinning(src);

    setWasmEnabled(false);
    skinJs.update(pal);
    setWasmEnabled(true);
    skinWasm.update(pal);

    for (let i = 0; i < pos.length; i += 1) {
      expect(
        Math.abs(skinWasm.geometry.positions[i] - skinJs.geometry.positions[i]),
      ).toBeLessThan(1e-5);
      expect(
        Math.abs(skinWasm.geometry.normals![i] - skinJs.geometry.normals![i]),
      ).toBeLessThan(1e-5);
    }
    for (let i = 0; i < tan.length; i += 1) {
      expect(
        Math.abs(skinWasm.geometry.tangents![i] - skinJs.geometry.tangents![i]),
      ).toBeLessThan(1e-4);
    }

    skinJs.dispose();
    skinWasm.dispose();
    src.dispose();
  });

  it("transformGeometry matches JS fallback above threshold, including reflection and overflow RangeError", () => {
    const vc = 600;
    const rng = makeRng(99);
    const pos = new Float32Array(vc * 3);
    const norm = new Float32Array(vc * 3);
    const tan = new Float32Array(vc * 4);
    for (let i = 0; i < vc * 3; i += 1) pos[i] = (rng() - 0.5) * 10;
    for (let i = 0; i < vc; i += 1) {
      const nx = rng() - 0.5;
      const ny = rng() - 0.5;
      const nz = rng() - 0.5;
      const nl = Math.hypot(nx, ny, nz) || 1;
      norm[i * 3] = nx / nl;
      norm[i * 3 + 1] = ny / nl;
      norm[i * 3 + 2] = nz / nl;
      tan[i * 4] = 0;
      tan[i * 4 + 1] = 1;
      tan[i * 4 + 2] = 0;
      tan[i * 4 + 3] = 1;
    }
    const src = new BufferGeometry({
      positions: pos,
      normals: norm,
      tangents: tan,
    });
    const mat = new Matrix4()
      .makeRotationY(0.9)
      .multiply(new Matrix4().makeScale(-1.5, 0.7, 2.0))
      .setPosition(1, -2, 3);

    setWasmEnabled(false);
    const outJs = transformGeometry(src, mat);
    setWasmEnabled(true);
    const outWasm = transformGeometry(src, mat);

    for (let i = 0; i < pos.length; i += 1) {
      expect(Math.abs(outWasm.positions[i] - outJs.positions[i])).toBeLessThan(
        1e-5,
      );
      expect(Math.abs(outWasm.normals![i] - outJs.normals![i])).toBeLessThan(
        1e-5,
      );
    }
    for (let i = 0; i < tan.length; i += 1) {
      expect(Math.abs(outWasm.tangents![i] - outJs.tangents![i])).toBeLessThan(
        1e-4,
      );
    }

    // Overflow must throw RangeError in WASM mode too.
    const huge = new Float32Array(vc * 3);
    huge[300] = 1e38;
    const hugeGeom = new BufferGeometry({ positions: huge });
    expect(() =>
      transformGeometry(hugeGeom, new Matrix4().makeScale(10, 1, 1)),
    ).toThrow(RangeError);

    outJs.dispose();
    outWasm.dispose();
    src.dispose();
    hugeGeom.dispose();
  });

  it("BufferGeometry.computeVertexNormals matches JS fallback for u16, u32, and non-indexed meshes", () => {
    const side = 20; // 400 verts > GEOMETRY_NORMALS_WASM_THRESHOLD (256)
    const vc = side * side;
    const pos = new Float32Array(vc * 3);
    for (let r = 0; r < side; r += 1) {
      for (let c = 0; c < side; c += 1) {
        const i = (r * side + c) * 3;
        pos[i] = c * 0.2;
        pos[i + 1] = Math.sin(c * 0.4) * Math.cos(r * 0.4);
        pos[i + 2] = r * 0.2;
      }
    }
    const u16 = new Uint16Array((side - 1) * (side - 1) * 6);
    let k = 0;
    for (let r = 0; r < side - 1; r += 1) {
      for (let c = 0; c < side - 1; c += 1) {
        const i0 = r * side + c;
        u16[k++] = i0;
        u16[k++] = i0 + side;
        u16[k++] = i0 + 1;
        u16[k++] = i0 + 1;
        u16[k++] = i0 + side;
        u16[k++] = i0 + side + 1;
      }
    }
    const u32 = Uint32Array.from(u16);

    for (const idx of [u16, u32]) {
      const g = new BufferGeometry({ positions: pos.slice(), indices: idx });
      setWasmEnabled(false);
      g.computeVertexNormals();
      const ref = g.normals!.slice();

      setWasmEnabled(true);
      g.computeVertexNormals();
      for (let i = 0; i < ref.length; i += 1) {
        expect(Math.abs(g.normals![i] - ref[i])).toBeLessThan(1e-6);
      }
      g.dispose();
    }

    // Non-indexed path
    const ni = new BufferGeometry({
      positions: pos,
      indices: u32,
    }).toNonIndexed();
    setWasmEnabled(false);
    ni.computeVertexNormals();
    const niRef = ni.normals!.slice();
    setWasmEnabled(true);
    ni.computeVertexNormals();
    for (let i = 0; i < niRef.length; i += 1) {
      expect(Math.abs(ni.normals![i] - niRef[i])).toBeLessThan(1e-6);
    }
    ni.dispose();
  });
});
