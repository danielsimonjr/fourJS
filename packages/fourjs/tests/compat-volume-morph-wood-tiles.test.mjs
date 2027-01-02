import { resolveObjectURL } from "node:buffer";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { LiveWoodMaterial } from "@fourjs/render";
import { MorphWeights } from "@fourjs/scene";
import { describe, expect, it, vi } from "vitest";
import {
  BoxGeometry,
  BufferGeometry,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  RedFormat,
  RGBAFormat,
  RGFormat,
  Scene,
} from "../src/compat/three.js";
import { Volume } from "../src/compat/addons/misc/Volume.js";
import { VolumeSlice } from "../src/compat/addons/misc/VolumeSlice.js";
import { MorphAnimMesh } from "../src/compat/addons/misc/MorphAnimMesh.js";
import { MorphBlendMesh } from "../src/compat/addons/misc/MorphBlendMesh.js";
import { TileCreasedNormalsPlugin } from "../src/compat/addons/misc/TileCreasedNormalsPlugin.js";
import {
  Finishes,
  GetWoodPreset,
  WoodGenuses,
  WoodNodeMaterial,
} from "../src/compat/addons/materials/WoodNodeMaterial.js";
import { LDrawConditionalLineMaterial } from "../src/compat/addons/materials/LDrawConditionalLineMaterial.js";
import { LDrawConditionalLineMaterial as LDrawConditionalLineNodeMaterial } from "../src/compat/addons/materials/LDrawConditionalLineNodeMaterial.js";
import { decompress as decompressWebGL } from "../src/compat/addons/utils/WebGLTextureUtils.js";
import { decompress as decompressWebGPU } from "../src/compat/addons/utils/WebGPUTextureUtils.js";

describe("compat Volume, VolumeSlice, Morph meshes, WoodNodeMaterial, LDraw, TileCreasedNormalsPlugin, and TextureUtils", () => {
  it("Volume and VolumeSlice index, map, computeMinMax, slice along x/y/z, and repaint", () => {
    const data = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const vol = new Volume(2, 2, 3, "float32", data);
    expect(vol.access(1, 0, 2)).toBe(1 + 2 * 0 + 4 * 2);
    expect(vol.reverseAccess(9)).toEqual([1, 0, 2]);
    expect(vol.getData(1, 0, 2)).toBe(10);
    expect(vol.computeMinMax()).toEqual([1, 12]);

    vol.map((v) => v * 2);
    expect(vol.getData(0, 0, 0)).toBe(2);
    expect(vol.computeMinMax()).toEqual([2, 24]);

    const planeX = vol.extractPerpendicularPlane("x", 0);
    const planeY = vol.extractPerpendicularPlane("y", 1);
    const planeZ = vol.extractPerpendicularPlane("z", 1);
    // Rotated about Y, the plane width runs along -Z and the height along Y.
    expect(planeX.iLength).toBe(3);
    expect(planeX.jLength).toBe(2);
    expect(planeX.sliceAccess(0, 0)).toBe(vol.access(0, 0, 2));
    expect(planeX.sliceAccess(2, 1)).toBe(vol.access(0, 1, 0));
    vol.spacing = [1, 2, 5];
    const spaced = vol.extractPerpendicularPlane("x", 0);
    expect([spaced.planeWidth, spaced.planeHeight]).toEqual([15, 4]);
    vol.spacing = [1, 1, 1];
    expect(planeY.iLength).toBe(2);
    expect(planeY.jLength).toBe(3);
    expect(planeZ.iLength).toBe(2);
    expect(planeZ.jLength).toBe(2);

    const sliceX = vol.extractSlice("x", 0);
    const sliceY = vol.extractSlice("y", 0);
    const sliceZ = vol.extractSlice("z", 1);
    expect(sliceX).toBeInstanceOf(VolumeSlice);
    expect(sliceX.mesh.isMesh).toBe(true);
    expect(sliceY.mesh.isMesh).toBe(true);
    expect(sliceZ.mesh.isMesh).toBe(true);
    expect(vol.sliceList.length).toBe(3);

    sliceZ.index = 2;
    sliceZ.updateGeometry();
    sliceZ.repaint();
    vol.windowLow = 4;
    vol.windowHigh = 20;
    vol.lowerThreshold = 10;
    vol.upperThreshold = 20;
    vol.repaintAllSlices();

    const bufVols = [
      new Volume(2, 1, 1, "uint8", new Uint8Array([1, 2]).buffer),
      new Volume(2, 1, 1, "int16", new Int16Array([1, 2]).buffer),
      new Volume(2, 1, 1, "uint16", new Uint16Array([1, 2]).buffer),
      new Volume(2, 1, 1, "float64", new Float64Array([1, 2]).buffer),
      new Volume(2, 1, 1, "float32", new Float32Array([1, 2]).buffer),
    ];
    expect(bufVols.every((v) => v.getData(1, 0, 0) === 2)).toBe(true);

    const emptyVol = new Volume();
    expect(emptyVol.xLength).toBe(1);
    expect(emptyVol.computeMinMax()).toEqual([Infinity, -Infinity]);
  });

  it("MorphAnimMesh and MorphBlendMesh play, reverse, blend, and copy morph weight animations", () => {
    const geom = new BoxGeometry(1, 1, 1);
    geom.userData.morphTargetNames = [
      "walk_0",
      "walk_1",
      "walk_2",
      "run_0",
      "run_1",
    ];
    const mat = new MeshBasicMaterial();

    const animMesh = new MorphAnimMesh(geom, mat);
    animMesh.morphTargetInfluences = [0, 0, 0, 0, 0];
    animMesh.morphTargetDictionary = {
      walk_0: 0,
      walk_1: 1,
      walk_2: 2,
      run_0: 3,
      run_1: 4,
    };
    animMesh.playAnimation("walk", 10);
    animMesh.updateAnimation(0.05);
    expect(
      animMesh.morphTargetInfluences[0] +
        animMesh.morphTargetInfluences[1] +
        animMesh.morphTargetInfluences[2],
    ).toBeGreaterThan(0);

    animMesh.setDirectionBackward();
    expect(animMesh.direction).toBe(-1);
    animMesh.updateAnimation(0.05);
    animMesh.setDirectionForward();
    expect(animMesh.direction).toBe(1);

    const copied = new MorphAnimMesh(geom, mat).copy(animMesh);
    expect(copied.direction).toBe(1);

    const dictGeom = new BoxGeometry(1, 1, 1);
    const dictAnim = new MorphAnimMesh(dictGeom, mat);
    dictAnim.morphTargetInfluences = [0, 0];
    dictAnim.morphTargetDictionary = { idle_0: 0, idle_1: 1 };
    dictAnim.playAnimation("idle", 10);
    dictAnim.updateAnimation(0.05);
    expect(
      dictAnim.morphTargetInfluences[0] + dictAnim.morphTargetInfluences[1],
    ).toBeGreaterThan(0);

    const dictBlend = new MorphBlendMesh(dictGeom, mat);
    dictBlend.morphTargetInfluences = [0, 0];
    dictBlend.morphTargetDictionary = { idle_0: 0, idle_1: 1 };
    dictBlend.autoCreateAnimations(10);
    dictBlend.playAnimation("idle");
    dictBlend.update(0.05);
    expect(
      dictBlend.morphTargetInfluences[0] + dictBlend.morphTargetInfluences[1],
    ).toBeGreaterThan(0);

    const blendMesh = new MorphBlendMesh(geom, mat);
    blendMesh.morphTargetInfluences = [0, 0, 0, 0, 0];
    blendMesh.autoCreateAnimations(10);
    blendMesh.playAnimation("walk");
    blendMesh.setAnimationWeight("walk", 0.8);
    blendMesh.setAnimationFPS("walk", 20);
    expect(blendMesh.getAnimationDuration("walk")).toBeCloseTo(2 / 20, 5);
    blendMesh.setAnimationDuration("walk", 1.0);
    expect(blendMesh.getAnimationDuration("walk")).toBeCloseTo(1.0, 5);
    blendMesh.setAnimationTime("walk", 0.25);
    expect(blendMesh.getAnimationTime("walk")).toBeCloseTo(0.25, 5);
    blendMesh.update(0.1);
    expect(blendMesh.getAnimationTime("walk")).toBeCloseTo(0.35, 5);
    blendMesh.setAnimationDirectionBackward("walk");
    blendMesh.update(0.05);
    blendMesh.setAnimationDirectionForward("walk");
    blendMesh.stopAnimation("walk");

    // Missing animation no-ops
    expect(() => animMesh.playAnimation("nonexistent", 10)).toThrow(
      /nonexistent/,
    );
    animMesh.updateAnimation(0.05);
    blendMesh.playAnimation("nonexistent");
    blendMesh.setAnimationWeight("nonexistent", 0.5);
    blendMesh.setAnimationDuration("nonexistent", 2);
    expect(blendMesh.getAnimationDuration("nonexistent")).toBe(0);
    blendMesh.setAnimationTime("nonexistent", 0.5);
    expect(blendMesh.getAnimationTime("nonexistent")).toBe(0);
    blendMesh.setAnimationDirectionForward("nonexistent");
    blendMesh.setAnimationDirectionBackward("nonexistent");
    blendMesh.stopAnimation("nonexistent");

    blendMesh.createAnimation("custom", 3, 4, 10);
    blendMesh.playAnimation("custom");
    blendMesh.update(0.05);
    expect(
      blendMesh.morphTargetInfluences[3] + blendMesh.morphTargetInfluences[4],
    ).toBeGreaterThan(0);
  });

  it("WoodNodeMaterial, presets, and LDrawConditionalLineMaterial wrap native wood and line shading", () => {
    expect(WoodGenuses).toContain("teak");
    expect(WoodGenuses).toContain("walnut");
    expect(WoodGenuses.length).toBe(10);
    expect(Finishes).toEqual(["raw", "matte", "semigloss", "gloss"]);

    const preset = GetWoodPreset("walnut", "gloss");
    expect(preset.darkGrainColor).toBe("#311e13");
    expect(preset.clearcoat).toBeGreaterThan(0);
    expect(GetWoodPreset("maple", "raw").clearcoat).toBe(0);
    expect(GetWoodPreset("cherry", "matte").clearcoatRoughness).toBe(1);
    expect(GetWoodPreset("pine", "semigloss").clearcoat).toBeGreaterThan(0);

    const wood = WoodNodeMaterial.fromPreset("white_oak", "semigloss");
    expect(WoodNodeMaterial.type).toBe("WoodNodeMaterial");
    expect(wood.isWoodNodeMaterial).toBe(true);
    expect(wood.genus).toBe("white_oak");
    expect(wood.finish).toBe("semigloss");
    const sampled = wood.sampleColor(0.2, 0.3, 0.4, 2);
    expect(sampled.every((c) => Number.isFinite(c) && c >= 0)).toBe(true);
    wood.dispose();

    const ldrawMat = new LDrawConditionalLineMaterial({
      color: 0xff2244,
      opacity: 0.75,
    });
    expect(LDrawConditionalLineMaterial.type).toBe(
      "LDrawConditionalLineMaterial",
    );
    expect(ldrawMat.isLDrawConditionalLineMaterial).toBe(true);
    expect(ldrawMat.opacity).toBeCloseTo(0.75, 5);
    expect(LDrawConditionalLineNodeMaterial).toBe(LDrawConditionalLineMaterial);
    ldrawMat.dispose();
  });

  it("TileCreasedNormalsPlugin wraps native creased normal processing and disposal", async () => {
    const defaultPlugin = new TileCreasedNormalsPlugin();
    expect(defaultPlugin.creaseAngle).toBeGreaterThan(0);
    defaultPlugin.dispose();
    const plugin = new TileCreasedNormalsPlugin({ creaseAngle: Math.PI / 4 });
    expect(plugin.creaseAngle).toBeCloseTo(Math.PI / 4, 6);
    plugin.creaseAngle = Math.PI / 6;
    expect(plugin.creaseAngle).toBeCloseTo(Math.PI / 6, 6);
    const scene = new Scene();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    scene.add(box);
    plugin.dispose();
    await expect(plugin.processTileModel(scene)).rejects.toThrow(/disposed/i);
  });

  it("WebGLTextureUtils and WebGPUTextureUtils decompress textures to readable RGBA8 DataTextures", async () => {
    const pixels = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
    ]);
    const src = new DataTexture(pixels, 2, 2, RGBAFormat);

    const glOut = decompressWebGL(src, 2);
    expect(glOut.image.width).toBe(2);
    expect(glOut.image.height).toBe(2);
    expect(glOut.image.data[0]).toBe(255);
    expect(glOut.image.data[5]).toBe(255);

    const resized = decompressWebGL(src, 1);
    expect(resized.image.width).toBe(1);
    expect(resized.image.height).toBe(1);

    // Default maxTextureSize=Infinity, image.data fallback, and empty-image fallback
    const defaultOut = decompressWebGL(src);
    expect(defaultOut.image.width).toBe(2);
    const fromImg = decompressWebGL({
      image: { width: 1, height: 1, data: [10, 20, 30, 255] },
      native: { width: 1, height: 1, data: null },
      colorSpace: src.colorSpace,
      wrapS: src.wrapS,
      wrapT: src.wrapT,
      minFilter: src.minFilter,
      magFilter: src.magFilter,
      flipY: src.flipY,
    });
    expect(fromImg.image.data[1]).toBe(20);
    const fromEmpty = decompressWebGL({
      image: null,
      native: { width: 1, height: 1, data: null },
      colorSpace: src.colorSpace,
      wrapS: src.wrapS,
      wrapT: src.wrapT,
      minFilter: src.minFilter,
      magFilter: src.magFilter,
      flipY: src.flipY,
    });
    expect(fromEmpty.image.data.length).toBe(4);

    const gpuOut = await decompressWebGPU(src, 2);
    expect(gpuOut.image.width).toBe(2);
    expect(gpuOut.image.height).toBe(2);
    expect(gpuOut.image.data[10]).toBe(255);

    defaultOut.dispose();
    fromImg.dispose();
    fromEmpty.dispose();
    glOut.dispose();
    resized.dispose();
    gpuOut.dispose();
    src.dispose();
  });

  const morphGeometry = (names) => {
    const stream = (y) => new Float32Array([0, y, 0, 1, y, 0, 0, y, 1]);
    const geometry = new BufferGeometry(
      new NativeGeometry({
        positions: stream(0),
        positions1: stream(1),
        extraMorphTargets: [2, 3, 4].map((y) => ({ positions: stream(y) })),
      }),
    );
    geometry.userData.morphTargetNames = names;
    return geometry;
  };
  const clips = ["walk_0", "walk_1", "run_0", "run_1"];

  it("plays morph clips on the weights that the renderer reads", () => {
    const anim = new MorphAnimMesh(morphGeometry(clips));
    const weights = anim.native.getComponent(MorphWeights).weights;
    expect(anim.morphTargetInfluences).toBe(weights);
    expect(anim.morphTargetDictionary.run_1).toBe(3);

    weights[0] = 0.25;
    anim.playAnimation("walk", 10);
    anim.updateAnimation(0.02);
    expect(weights[0]).toBe(1);
    anim.playAnimation("run", 10);
    anim.updateAnimation(0.02);
    expect([...weights]).toEqual([0.25, 0, 1, 0]);
    expect(() => anim.playAnimation("run", 0)).toThrow(RangeError);

    const copy = anim.clone();
    expect([...copy.morphTargetInfluences]).toEqual([0.25, 0, 0, 0]);
    expect(copy.native.getComponent(MorphWeights).weights).toBe(
      copy.morphTargetInfluences,
    );
    copy.updateAnimation(0.06);
    expect([...copy.morphTargetInfluences]).toEqual([0.25, 0, 0, 0]);
    expect(() => (anim.morphTargetInfluences = [1])).toThrow(RangeError);

    const blend = new MorphBlendMesh(morphGeometry(clips));
    blend.autoCreateAnimations(10);
    blend.playAnimation("run");
    blend.update(0.02);
    expect(blend.native.getComponent(MorphWeights).weights[2]).toBe(1);

    const unnamed = new MorphBlendMesh(morphGeometry());
    expect(unnamed.morphTargetDictionary).toEqual({ 0: 0, 1: 1, 2: 2, 3: 3 });
  });

  it("draws the wood grain and applies grain changes", () => {
    const wood = new WoodNodeMaterial({
      genus: "walnut",
      finish: "gloss",
      ringThickness: 0.05,
      name: "desk",
    });
    const live = wood.native;
    expect(live).toBeInstanceOf(LiveWoodMaterial);
    expect(live.blendMode).toBe("source-over");
    expect([wood.clearcoat, wood.clearcoatRoughness]).toEqual([1, 0.1]);
    expect(wood.woodParameters.ringThickness).toBe(0.05);

    wood.clearcoat = 0.5;
    const before = live.map.data.slice();
    const color = wood.sampleColor(0.2, 0.3, 0.4);
    expect(wood.setGrain({ lightGrainColor: "#00ff00" })).toBe(wood);
    expect(live.map.data).not.toEqual(before);
    expect(wood.sampleColor(0.2, 0.3, 0.4)).not.toEqual(color);
    expect(wood.woodParameters.ringThickness).toBe(0.05);
    expect(wood.clearcoat).toBe(0.5);

    const copy = wood.clone();
    expect(copy).toBeInstanceOf(WoodNodeMaterial);
    expect(copy.native).not.toBe(live);
    expect(copy.native.map.data).toEqual(live.map.data);
    expect([copy.genus, copy.finish, copy.name, copy.clearcoat]).toEqual([
      "walnut",
      "gloss",
      "desk",
      0.5,
    ]);
    expect(wood.map).toBeNull();
    expect(() => {
      wood.map = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
    }).toThrow(/grain/);
    copy.dispose();
    wood.dispose();
  });

  it("keeps creased tile geometry on the compatibility meshes", async () => {
    // Runs the worker script of the plugin in this thread.
    vi.stubGlobal(
      "Worker",
      class extends EventTarget {
        #source;
        constructor(url) {
          super();
          this.#source = resolveObjectURL(url).text();
        }
        async postMessage(data) {
          const script = await this.#source;
          const reply = (result) => {
            const event = new MessageEvent("message", { data: result });
            this.onmessage?.(event);
            this.dispatchEvent(event);
          };
          const handler = new Function(
            "postMessage",
            `let onmessage; ${script}; return onmessage;`,
          )(reply);
          handler({ data });
        }
        terminate() {}
      },
    );
    const plugin = new TileCreasedNormalsPlugin();
    try {
      const shared = new BoxGeometry(1, 1, 1);
      const scene = new Scene();
      const a = new Mesh(shared, new MeshBasicMaterial());
      const b = new Mesh(shared, new MeshBasicMaterial());
      scene.add(a, b);
      await plugin.processTileModel(scene);
      const creased = a.native.geometry;
      expect(creased).not.toBe(shared.native);
      expect(a.geometry).not.toBe(shared);
      expect(b.geometry).toBe(a.geometry);
      a.syncResources();
      expect(a.native.geometry).toBe(creased);
      expect(a.geometry.getAttribute("normal").count).toBe(36);

      const native = new Mesh(new BoxGeometry(1, 1, 1)).native;
      const original = native.geometry;
      await plugin.processTileModel(native);
      expect(native.geometry).not.toBe(original);
    } finally {
      plugin.dispose();
      vi.unstubAllGlobals();
    }
  });

  it("reads every r187 scalar type name and rejects 64-bit integers", () => {
    for (const [type, values] of [
      ["int8", new Int8Array([-1, 2, 3])],
      ["signed char", new Int8Array([-1])],
      ["uchar", new Uint8Array([200])],
      ["short", new Int16Array([-300])],
      ["ushort", new Uint16Array([60000])],
      ["int32", new Int32Array([-70000, 2])],
      ["uint32", new Uint32Array([4000000000, 2])],
      ["Float32", new Float32Array([1.5])],
      [undefined, new Float32Array([1.5])],
      ["double", new Float64Array([0.1])],
    ]) {
      const volume = new Volume(values.length, 1, 1, type, values.buffer);
      expect([...volume.data], type).toEqual(Array.from(values));
    }
    expect(() => new Volume(1, 1, 1, "int64", new ArrayBuffer(8))).toThrow(
      /int64/,
    );
  });

  it("rejects volume data whose element count differs from the dimensions", () => {
    const mismatch = /does not match/;
    // Too short, too long, and a byte count that matches while the element count does not.
    expect(() => new Volume(2, 1, 1, "uint8", new ArrayBuffer(1))).toThrow(
      mismatch,
    );
    expect(() => new Volume(2, 1, 1, "uint8", new ArrayBuffer(3))).toThrow(
      mismatch,
    );
    expect(() => new Volume(2, 2, 1, "int16", new ArrayBuffer(4))).toThrow(
      mismatch,
    );
    expect(() => new Volume(2, 1, 1, "float32", new Float32Array([1]))).toThrow(
      mismatch,
    );
    expect(() => new Volume(1, 1, 1, "uint8", new ArrayBuffer(0))).toThrow(
      mismatch,
    );
    // A volume without data stays valid: the caller assigns the data later.
    expect(new Volume(2, 1, 1).data.length).toBe(0);
  });

  it("expands red and red-green textures and keeps their row order", async () => {
    const red = new DataTexture(new Uint8Array([10, 20]), 1, 2, RedFormat);
    const redGreen = new DataTexture(
      new Uint8Array([10, 20, 30, 40]),
      1,
      2,
      RGFormat,
    );
    const top = [10, 0, 0, 255];
    const bottom = [20, 0, 0, 255];
    expect([...decompressWebGL(red).native.data]).toEqual([...top, ...bottom]);
    expect([...decompressWebGL(redGreen).native.data]).toEqual([
      10, 20, 0, 255, 30, 40, 0, 255,
    ]);
    for (const flipY of [false, true]) {
      const source = new DataTexture(
        new Uint8Array([...top, ...bottom]),
        1,
        2,
        RGBAFormat,
      );
      source.flipY = flipY;
      source.needsUpdate = true;
      expect(decompressWebGL(source).native.data).toEqual(source.native.data);
    }
    const disposed = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
    disposed.dispose();
    const pending = decompressWebGPU(disposed);
    await expect(pending).rejects.toThrow(/disposed/);
  });
});

describe("compat slices, morph replay and wood copy after a state change", () => {
  const morphMesh = (names) => {
    const geometry = new BufferGeometry();
    geometry.userData.morphTargetNames = names;
    return geometry;
  };

  it("repaints a slice whose index or axis changed", () => {
    const volume = new Volume(
      2,
      2,
      2,
      "uint8",
      new Uint8Array([0, 0, 0, 0, 255, 255, 255, 255]),
    );
    const slice = volume.extractSlice("z", 0);
    expect(slice.texture.image.data[0]).toBe(0);
    const geometry = slice.geometry;
    slice.index = 1;
    volume.repaintAllSlices();
    expect(slice.texture.image.data[0]).toBe(255);
    expect(slice.mesh.position.z).toBe(0.5);
    expect(slice.geometry).toBe(geometry);

    const wide = new Volume(3, 2, 1, "uint8", new Uint8Array(6));
    const turned = wide.extractSlice("z", 0);
    turned.axis = "x";
    turned.repaint();
    expect([turned.texture.image.width, turned.texture.image.height]).toEqual([
      1, 2,
    ]);
    expect(turned.texture.image.data.length).toBe(8);
  });

  it("drops the old frame weights when a blend clip is replayed", () => {
    const mesh = new MorphBlendMesh(
      morphMesh(["idle0", "walk0", "walk1", "walk2"]),
      new MeshBasicMaterial(),
    );
    mesh.morphTargetInfluences[0] = 0.25;
    mesh.createAnimation("walk", 1, 3, 2);
    mesh.playAnimation("walk");
    mesh.update(0.5);
    mesh.playAnimation("walk");
    mesh.update(0);
    expect(mesh.morphTargetInfluences[0]).toBe(0.25);
    expect([...mesh.morphTargetInfluences].slice(2)).toEqual([0, 0]);
  });

  it("accepts animation calls on a blend mesh without morph targets", () => {
    const mesh = new MorphBlendMesh(new BoxGeometry(), new MeshBasicMaterial());
    expect(() => {
      mesh.autoCreateAnimations(10);
      mesh.update(0.1);
    }).not.toThrow();
  });

  it("copies the grain and species of another wood material", () => {
    const walnut = new WoodNodeMaterial({ genus: "walnut", finish: "gloss" });
    const pine = new WoodNodeMaterial({ genus: "pine", ringThickness: 0.07 });
    walnut.copy(pine);
    expect([walnut.genus, walnut.finish]).toEqual(["pine", "raw"]);
    expect(walnut.woodParameters).toEqual(pine.woodParameters);
    expect(walnut.native.map.data).toEqual(pine.native.map.data);
    walnut.dispose();
    pine.dispose();
  });
});
