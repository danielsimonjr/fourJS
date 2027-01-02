import { describe, expect, it } from "vitest";
import { Vector2 } from "@fourjs/math";
import {
  CameraRigWidget,
  MATERIAL_SWATCH_PRESETS,
  MaterialSwatchWidget,
  TexturePreviewWidget,
  focalLengthToVerticalFovDeg,
  verticalFovDegToFocalLength,
} from "../src/index.js";

describe("@fourjs/ui TexturePreviewWidget", () => {
  it("isolates channels, scales exposure, computes mip dimensions, and samples pixels", () => {
    const events: string[] = [];
    const widget = new TexturePreviewWidget({
      texture: {
        name: "albedo.ktx2",
        width: 512,
        height: 256,
        mipLevels: 4,
        format: "rgba8unorm",
        colorSpace: "srgb",
      },
      onChange: (e) => events.push(e.reason),
    });

    expect(widget.texture?.name).toBe("albedo.ktx2");
    expect(widget.channelMode).toBe("rgba");
    expect(widget.zoom).toBe(1);
    expect(widget.mipLevel).toBe(0);
    expect(widget.mipDimensions).toEqual({ width: 512, height: 256 });
    expect(widget.exposureEv).toBe(0);
    expect(widget.exposureGain).toBe(1);
    expect(widget.showCheckerboard).toBe(true);

    widget.setMipLevel(2);
    expect(widget.mipLevel).toBe(2);
    expect(widget.mipDimensions).toEqual({ width: 128, height: 64 });
    widget.setMipLevel(99);
    expect(widget.mipLevel).toBe(3);

    widget.setZoom(4);
    expect(widget.zoom).toBe(4);
    widget.zoomBy(0.5);
    expect(widget.zoom).toBe(2);
    widget.setZoom(100);
    expect(widget.zoom).toBe(32);

    widget.setPan(10, -20);
    widget.panBy(5, 8);
    expect(widget.pan).toEqual({ x: 15, y: -12 });

    // Still on mip 3 (64x32): fitting into 256x256 scales to 4x
    widget.fitToViewport(256, 256);
    expect(widget.zoom).toBeCloseTo(4, 5);
    expect(widget.pan).toEqual({ x: 0, y: 0 });

    // Back to base mip 0 (512x256): fitting into 256x256 scales to 0.5x
    widget.setMipLevel(0);
    widget.fitToViewport(256, 256);
    expect(widget.zoom).toBeCloseTo(0.5, 5);
    expect(widget.pan).toEqual({ x: 0, y: 0 });

    widget.setExposureEv(1);
    expect(widget.exposureGain).toBeCloseTo(2, 6);
    widget.setShowCheckerboard(false);
    expect(widget.showCheckerboard).toBe(false);

    // 2x2 RGBA8 pixel buffer
    const pixels = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255, 100, 100, 100, 255,
    ]);
    widget.setTexture({ name: "tiny.png", width: 2, height: 2, mipLevels: 1 });
    widget.setExposureEv(0);
    widget.setExposureEv(0); // no-op
    widget.setChannelMode("rgba"); // no-op
    widget.setMipLevel(0); // no-op
    widget.setShowCheckerboard(false); // no-op
    widget.zoomBy(-1); // invalid factor ignored
    widget.setPan(Number.NaN, 0); // non-finite ignored
    widget.fitToViewport(0, 100); // invalid viewport ignored
    const sampleR = widget.samplePixel(0, 0, pixels);
    expect(sampleR).not.toBeNull();
    expect(sampleR?.r).toBeCloseTo(1, 5);
    expect(sampleR?.luminance).toBeCloseTo(0.2126, 4);

    // Float32Array HDR sample
    const hdr = new Float32Array([
      2, 1, 0.5, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]);
    expect(widget.samplePixel(0, 0, hdr)?.r).toBeCloseTo(2, 5);

    widget.setChannelMode("r");
    expect(widget.samplePixel(0, 0, pixels)?.displayValue).toEqual([
      1, 1, 1, 1,
    ]);
    widget.setChannelMode("g");
    expect(widget.samplePixel(1, 0, pixels)?.displayValue[0]).toBeCloseTo(1, 5);
    widget.setChannelMode("b");
    expect(widget.samplePixel(0, 1, pixels)?.displayValue[0]).toBeCloseTo(1, 5);
    widget.setChannelMode("a");
    expect(widget.samplePixel(1, 0, pixels)?.displayValue[0]).toBeCloseTo(
      128 / 255,
      4,
    );
    widget.setChannelMode("rgb");
    expect(widget.samplePixel(1, 0, pixels)?.displayValue[3]).toBe(1);
    widget.setChannelMode("luminance");
    expect(widget.samplePixel(0, 0, pixels)?.displayValue[0]).toBeCloseTo(
      0.2126,
      4,
    );
    expect(widget.lastSample).not.toBeNull();
    expect(widget.samplePixel(-1, 0, pixels)).toBeNull();
    expect(widget.samplePixel(0, 0, new Uint8Array(2))).toBeNull();

    widget.resetView();
    expect(widget.zoom).toBe(1);
    expect(widget.channelMode).toBe("rgba");

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
    widget.setTexture(null);
    expect(widget.mipDimensions).toEqual({ width: 0, height: 0 });
    expect(widget.samplePixel(0, 0, pixels)).toBeNull();
    expect(events.length).toBeGreaterThan(5);
  });
});

describe("@fourjs/ui TexturePreviewWidget color space", () => {
  // Byte 188 is 0.737 encoded and 0.503 in linear light.
  const gray = new Uint8Array([188, 188, 188, 255]);
  const texture = { name: "gray.png", width: 1, height: 1, mipLevels: 1 };

  it("applies exposure and luminance to sRGB pixels in linear light", () => {
    const widget = new TexturePreviewWidget({
      texture: { ...texture, colorSpace: "srgb" },
    });
    const neutral = widget.samplePixel(0, 0, gray);
    expect(neutral?.r).toBeCloseTo(188 / 255, 6);
    expect(neutral?.luminance).toBeCloseTo(0.503, 3);
    expect(neutral?.displayValue[0]).toBeCloseTo(188 / 255, 5);

    widget.setExposureEv(-1);
    const darker = widget.samplePixel(0, 0, gray);
    expect(darker?.luminance).toBeCloseTo(0.2515, 3);
    expect(darker?.displayValue[0]).toBeCloseTo(0.5385, 3);
  });

  it("leaves linear pixels unconverted", () => {
    const widget = new TexturePreviewWidget({
      texture: { ...texture, colorSpace: "linear" },
      exposureEv: -1,
    });
    const sample = widget.samplePixel(0, 0, gray);
    expect(sample?.luminance).toBeCloseTo(94 / 255, 5);
    expect(sample?.displayValue[0]).toBeCloseTo(94 / 255, 5);
  });
});

describe("@fourjs/ui MaterialSwatchWidget import validation", () => {
  it.each([
    ["metalness", "0.5"],
    ["roughness", null],
    ["baseColor", 5],
    ["baseColor", [1, 0]],
    ["emissive", [0, "1", 0]],
    ["alphaMode", "additive"],
    ["doubleSided", "false"],
  ])("rejects %s = %j and keeps the current material", (key, value) => {
    const reasons: string[] = [];
    const widget = new MaterialSwatchWidget({
      name: "Paint",
      initial: { metalness: 0.9, baseColor: [0.8, 0.1, 0.05] },
      onChange: (e) => reasons.push(e.reason),
    });
    const before = widget.parameters;
    expect(() =>
      widget.fromJson(
        JSON.stringify({ name: "Other", parameters: { [key]: value } }),
      ),
    ).toThrow(key);
    expect(widget.parameters).toEqual(before);
    expect(widget.materialName).toBe("Paint");
    expect(reasons).toEqual([]);
  });
});

describe("@fourjs/ui MaterialSwatchWidget", () => {
  it("edits PBR parameters, applies presets, tracks dirty keys, and serializes safely", () => {
    const reasons: string[] = [];
    const widget = new MaterialSwatchWidget({
      name: "CarPaint",
      onChange: (e) => reasons.push(e.reason),
    });

    expect(widget.materialName).toBe("CarPaint");
    expect(widget.isDirty).toBe(false);
    expect(widget.modifiedKeys()).toEqual([]);

    widget.setBaseColor(0.8, 0.1, 0.05);
    widget.setParameter("metalness", 0.9);
    widget.setParameter("roughness", 0.2);
    widget.setParameter("clearcoat", 1.5); // clamped to 1
    widget.setParameter("ior", 0.5); // clamped to 1
    widget.setParameter("alphaMode", "blend");
    widget.setParameter("doubleSided", true);
    widget.setEmissive(0.1, 0.2, 0.3);
    widget.setParameter("emissiveIntensity", 2.5);

    expect(widget.parameters.clearcoat).toBe(1);
    expect(widget.parameters.ior).toBe(1);
    expect(widget.parameters.alphaMode).toBe("blend");
    expect(widget.parameters.doubleSided).toBe(true);
    expect(widget.isDirty).toBe(true);
    expect(widget.modifiedKeys()).toContain("metalness");
    expect(widget.modifiedKeys()).toContain("baseColor");

    const json = widget.toJson();
    widget.applyPreset("glass");
    expect(widget.parameters.transmission).toBe(
      MATERIAL_SWATCH_PRESETS.glass.transmission,
    );
    expect(widget.parameters.ior).toBeCloseTo(1.5, 5);

    widget.fromJson(json);
    expect(widget.parameters.metalness).toBeCloseTo(0.9, 5);
    expect(widget.parameters.baseColor[0]).toBeCloseTo(0.8, 5);

    // Flat JSON payload without nested parameters wrapper
    widget.fromJson(
      JSON.stringify({
        roughness: 0.4,
        alphaMode: "mask",
        alphaCutoff: 0.25,
        clearcoatRoughness: 0.3,
        opacity: 0.75,
        transmission: 0.2,
      }),
    );
    expect(widget.parameters.alphaMode).toBe("mask");
    expect(widget.modifiedKeys()).toContain("alphaCutoff");
    expect(widget.modifiedKeys()).toContain("clearcoatRoughness");
    expect(widget.modifiedKeys()).toContain("opacity");
    expect(widget.modifiedKeys()).toContain("transmission");
    expect(widget.modifiedKeys()).toContain("emissive");
    expect(widget.modifiedKeys()).toContain("emissiveIntensity");
    expect(widget.modifiedKeys()).toContain("doubleSided");

    widget.reset();
    expect(widget.isDirty).toBe(false);
    expect(widget.modifiedKeys()).toEqual([]);

    expect(() => widget.fromJson("{bad")).toThrow();
    expect(() => widget.fromJson("[]")).toThrow();

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
    expect(reasons).toContain("preset");
    expect(reasons).toContain("reset");
  });
});

describe("@fourjs/ui CameraRigWidget", () => {
  it("converts focal length / FOV, validates clip planes, and manages view bookmarks", () => {
    const fov50 = focalLengthToVerticalFovDeg(50, 24);
    expect(fov50).toBeCloseTo(26.99146656, 4);
    expect(verticalFovDegToFocalLength(fov50, 24)).toBeCloseTo(50, 4);

    const reasons: string[] = [];
    const widget = new CameraRigWidget({
      fovDeg: 50,
      near: 0.1,
      far: 500,
      onChange: (e) => reasons.push(e.reason),
    });

    expect(widget.projection).toBe("perspective");
    expect(widget.fovDeg).toBe(50);
    expect(widget.focalLengthMm).toBeCloseTo(
      verticalFovDegToFocalLength(50, 24),
      4,
    );

    widget.setFocalLengthMm(35);
    expect(widget.focalLengthMm).toBeCloseTo(35, 4);
    expect(widget.fovDeg).toBeCloseTo(focalLengthToVerticalFovDeg(35, 24), 4);

    widget.setSensorHeightMm(36);
    expect(widget.sensorHeightMm).toBe(36);

    widget.setFovDeg(60);
    expect(widget.fovDeg).toBe(60);

    widget.setClipPlanes(0.25, 2000);
    expect(widget.near).toBe(0.25);
    expect(widget.far).toBe(2000);
    expect(() => widget.setClipPlanes(10, 5)).toThrow();
    expect(() => widget.setClipPlanes(0, 100)).toThrow();
    expect(() => new CameraRigWidget({ near: Number.NaN })).toThrow(RangeError);
    expect(() => new CameraRigWidget({ near: 10, far: 5 })).toThrow(RangeError);

    widget.setProjection("orthographic");
    widget.setOrthoHeight(12);
    expect(widget.projection).toBe("orthographic");
    expect(widget.orthoHeight).toBe(12);

    widget.setAspectPreset("2.39:1");
    expect(widget.aspectPreset).toBe("2.39:1");
    expect(widget.aspectRatio).toBeCloseTo(2.39, 5);
    widget.setAspectPreset("free");
    expect(widget.aspectRatio).toBeNull();

    const bm = widget.saveBookmark({
      id: "hero",
      name: "Hero Shot",
      position: [4, 2, 6],
      target: [0, 1, 0],
    });
    expect(bm.id).toBe("hero");
    expect(widget.listBookmarks().length).toBe(1);

    widget.setProjection("perspective");
    widget.setProjection("perspective"); // no-op
    widget.setFovDeg(35);
    widget.setFovDeg(35); // no-op
    widget.setFocalLengthMm(-5); // invalid ignored
    widget.setSensorHeightMm(36); // no-op
    widget.setOrthoHeight(12); // no-op
    widget.setAspectPreset("free"); // no-op
    expect(() =>
      widget.saveBookmark({
        id: "   ",
        name: "Bad",
        position: [0, 0, 0],
        target: [0, 0, 0],
      }),
    ).toThrow();
    const recalled = widget.recallBookmark("hero");
    expect(recalled?.name).toBe("Hero Shot");
    expect(widget.projection).toBe("orthographic");
    expect(widget.orthoHeight).toBe(12);
    expect(widget.activeBookmarkId).toBe("hero");
    expect(widget.recallBookmark("missing")).toBeNull();

    expect(widget.removeBookmark("hero")).toBe(true);
    expect(widget.activeBookmarkId).toBeNull();
    expect(widget.removeBookmark("hero")).toBe(false);

    const size = new Vector2();
    widget.measureIntrinsic(size);
    expect(size.x).toBeGreaterThan(0);
    expect(size.y).toBeGreaterThan(0);

    const unsub = widget.onChange(() => {});
    unsub();
    expect(reasons).toContain("bookmark-recall");
    expect(reasons).toContain("lens");
  });
});

describe("studio widget isolation", () => {
  it("keeps saved bookmarks apart from the returned copies", () => {
    const rig = new CameraRigWidget();
    const saved = rig.saveBookmark({
      id: "a",
      name: "A",
      position: [1, 2, 3],
      target: [0, 0, 0],
    });
    for (const copy of [
      saved,
      rig.recallBookmark("a"),
      rig.listBookmarks()[0],
    ]) {
      if (!copy) throw new Error("Expected a saved bookmark.");
      expect(Reflect.set(copy.position, "0", 99)).toBe(true);
      Object.assign(copy, { fovDeg: 1 });
    }
    const [stored] = rig.listBookmarks();
    expect(stored.position).toEqual([1, 2, 3]);
    expect(stored.fovDeg).toBe(50);
  });

  it("rejects a wrong wrapper or name and keeps the material", () => {
    const swatch = new MaterialSwatchWidget({ name: "Steel" });
    const before = swatch.toJson();
    for (const bad of [
      { name: "Other", parameters: [] },
      { name: "Other", parameters: null },
      { name: 5, parameters: {} },
    ]) {
      expect(() => swatch.fromJson(JSON.stringify(bad))).toThrow(TypeError);
    }
    expect(swatch.toJson()).toBe(before);
    swatch.fromJson('{"name":" ","metalness":1}');
    expect(swatch.materialName).toBe("Steel");
    expect(swatch.parameters.metalness).toBe(1);
  });

  it("returns no sample for a coordinate that is not a number", () => {
    const preview = new TexturePreviewWidget({
      texture: {
        name: "t",
        width: 1,
        height: 1,
        mipLevels: 1,
        format: "rgba8unorm",
        colorSpace: "linear",
      },
    });
    const pixels = new Uint8Array(4);
    expect(preview.samplePixel(Number.NaN, 0, pixels)).toBeNull();
    expect(preview.samplePixel(0, Number.NaN, pixels)).toBeNull();
    expect(preview.lastSample).toBeNull();
  });

  it("releases change listeners on dispose", () => {
    let calls = 0;
    const onChange = (): void => {
      calls++;
    };
    const rig = new CameraRigWidget({ onChange });
    const swatch = new MaterialSwatchWidget({ onChange });
    const preview = new TexturePreviewWidget({ onChange });
    for (const widget of [rig, swatch, preview]) widget.dispose();
    rig.setFovDeg(20);
    swatch.setBaseColor(0, 0, 0);
    preview.setZoom(2);
    expect(calls).toBe(0);
  });
});

describe("studio widget regression coverage", () => {
  it("refreshes the sampled display and luminance with preview controls", () => {
    const preview = new TexturePreviewWidget({
      texture: { name: "map", width: 1, height: 1 },
    });
    preview.samplePixel(0, 0, new Float32Array([0.25, 0.5, 0, 0.5]));
    preview.setChannelMode("r");
    expect(preview.lastSample?.displayValue).toEqual([0.25, 0.25, 0.25, 1]);
    preview.setExposureEv(1);
    expect(preview.lastSample?.displayValue).toEqual([0.5, 0.5, 0.5, 1]);
    expect(preview.lastSample?.luminance).toBeCloseTo(0.8215);
    expect(preview.lastSample?.g).toBe(0.5);
    preview.dispose();
  });

  it("clears the readout when changing mip level", () => {
    const preview = new TexturePreviewWidget({
      texture: { name: "map", width: 2, height: 2, mipLevels: 2 },
    });
    expect(preview.samplePixel(1, 1, new Uint8Array(16))).not.toBeNull();
    preview.setMipLevel(1);
    expect(preview.lastSample).toBeNull();
    preview.dispose();
  });

  it("owns texture metadata assigned at construction and through setTexture", () => {
    const texture = { name: "map", width: 2, height: 2, mipLevels: 2 };
    const preview = new TexturePreviewWidget({ texture });
    const reasons: string[] = [];
    preview.onChange(({ reason }) => reasons.push(reason));
    preview.setMipLevel(1);
    texture.width = 16;
    expect(preview.mipDimensions.width).toBe(1);
    preview.setTexture(texture);
    const exposed = preview.texture;
    if (exposed) Reflect.set(exposed, "width", 4);
    texture.width = 8;
    expect(preview.texture?.width).toBe(16);
    expect(reasons).toEqual(["mip", "texture"]);
    preview.dispose();
  });

  it("rejects invalid texture dimensions and mip counts before changing state", () => {
    const texture = { name: "map", width: 2, height: 2, mipLevels: 2 };
    const preview = new TexturePreviewWidget({ texture });
    preview.setMipLevel(1);
    expect(() => preview.setTexture({ ...texture, width: Number.NaN })).toThrow(
      RangeError,
    );
    expect(
      () => new TexturePreviewWidget({ texture: { ...texture, mipLevels: 0 } }),
    ).toThrow(RangeError);
    expect(preview.texture).toEqual(texture);
    expect(preview.mipLevel).toBe(1);
    preview.dispose();
  });

  it("downsamples dimensions beyond the range of bitwise shifts", () => {
    const preview = new TexturePreviewWidget({
      texture: { name: "wide", width: 2 ** 32, height: 2 ** 31, mipLevels: 33 },
    });
    preview.setMipLevel(1);
    expect(preview.mipDimensions).toEqual({ width: 2 ** 31, height: 2 ** 30 });
    preview.setMipLevel(32);
    expect(preview.mipDimensions).toEqual({ width: 1, height: 1 });
    preview.dispose();
  });

  it("saturates large finite zoom multipliers at the maximum", () => {
    const preview = new TexturePreviewWidget({ zoom: 2 });
    preview.zoomBy(Number.MAX_VALUE);
    expect(preview.zoom).toBe(32);
    preview.dispose();
  });

  it("prevents changes to nested material presets and default swatches", () => {
    for (const preset of Object.values(MATERIAL_SWATCH_PRESETS)) {
      expect(Object.isFrozen(preset)).toBe(true);
      expect(Object.isFrozen(preset.baseColor)).toBe(true);
      expect(Object.isFrozen(preset.emissive)).toBe(true);
    }
    expect(
      Reflect.set(MATERIAL_SWATCH_PRESETS.matte.baseColor, "0", 0.01),
    ).toBe(false);
    const swatch = new MaterialSwatchWidget();
    expect(swatch.parameters.baseColor).toEqual([0.72, 0.72, 0.74]);
    swatch.dispose();
  });

  it("restores saved aspect, clip planes and sensor height in one recall event", () => {
    const reasons: string[] = [];
    const rig = new CameraRigWidget({
      aspectPreset: "16:9",
      near: 0.25,
      far: 500,
      sensorHeightMm: 36,
      onChange: ({ reason }) => reasons.push(reason),
    });
    rig.saveBookmark({
      id: "view",
      name: "View",
      position: [0, 0, 0],
      target: [0, 0, 1],
    });
    rig.setAspectPreset("1:1");
    rig.setClipPlanes(10, 12);
    rig.setSensorHeightMm(24);
    reasons.length = 0;
    rig.recallBookmark("view");
    expect(rig).toMatchObject({
      aspectPreset: "16:9",
      near: 0.25,
      far: 500,
      sensorHeightMm: 36,
    });
    expect(reasons).toEqual(["bookmark-recall"]);
    rig.dispose();
  });

  it.each([
    [2000, 24, 0.687541],
    [0.1, 24, 179.045093],
    [0.0002, 0.0004, 90],
  ])(
    "round-trips a %d mm lens on a %d mm sensor",
    (focalLength, sensor, degrees) => {
      const fov = focalLengthToVerticalFovDeg(focalLength, sensor);
      expect(fov).toBeCloseTo(degrees, 5);
      expect(verticalFovDegToFocalLength(fov, sensor)).toBeCloseTo(
        focalLength,
        8,
      );
      const rig = new CameraRigWidget({ sensorHeightMm: sensor });
      rig.setFocalLengthMm(focalLength);
      expect(rig.fovDeg).toBeGreaterThanOrEqual(1);
      expect(rig.fovDeg).toBeLessThanOrEqual(175);
      rig.dispose();
    },
  );

  it.each([
    ["texture preview", () => new TexturePreviewWidget()],
    ["material swatch", () => new MaterialSwatchWidget()],
    ["camera rig", () => new CameraRigWidget()],
  ] as const)("refuses new %s listeners after disposal", (_label, create) => {
    const widget = create();
    widget.dispose();
    let calls = 0;
    const unsubscribe = widget.onChange(() => calls++);
    if (widget instanceof TexturePreviewWidget) widget.setZoom(2);
    if (widget instanceof MaterialSwatchWidget) widget.setBaseColor(0, 0, 0);
    if (widget instanceof CameraRigWidget) widget.setFovDeg(20);
    expect(calls).toBe(0);
    unsubscribe();
  });
});
