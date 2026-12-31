import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  RGBAFormat,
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
    animMesh.playAnimation("nonexistent", 10);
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
    expect(GetWoodPreset("cherry", "matte").roughness).toBeGreaterThan(0.5);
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
});
