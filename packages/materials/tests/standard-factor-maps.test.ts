import { expect, it } from "vitest";
import { StandardMaterial, type MaterialTexture } from "../src/index.js";

function image(
  id: string,
  values: number[],
  options: Partial<MaterialTexture> = {},
) {
  return {
    id,
    width: 2,
    height: 1,
    version: 0,
    disposed: false,
    data: Uint8Array.from(values),
    ...options,
  };
}

it("derives sampler state from the full image, repacks revised channels and releases only its generated binding", () => {
  const rough = image("rough", [1, 18], { width: 1, format: "rg8unorm" });
  const metal = image("metal", [1, 2, 30, 255, 4, 5, 60, 255], {
    filter: "nearest",
    minFilter: "nearest-mipmap-linear",
    mipmaps: true,
    wrapS: "repeat",
    wrapT: "mirrored-repeat",
    anisotropy: 2,
  });
  const mat = new StandardMaterial({
    roughnessMap: rough,
    metalnessMap: metal,
  });
  const view = mat.metalRoughnessMap!;
  expect(view).toMatchObject({
    width: 2,
    height: 1,
    filter: metal.filter,
    minFilter: metal.minFilter,
    mipmaps: true,
    wrapS: metal.wrapS,
    wrapT: metal.wrapT,
    anisotropy: 2,
  });
  const bytes = view.data!;
  expect([...bytes]).toEqual([0, 18, 30, 255, 0, 18, 60, 255]);
  metal.data![2] = 90;
  metal.version++;
  expect(view.data).toBe(bytes);
  expect(bytes[2]).toBe(90);
  mat.setMetalRoughnessMaps(rough, metal);
  expect(mat.metalRoughnessMap).toBe(view);
  mat.roughnessMap = metal;
  expect(mat.metalRoughnessMap).toBe(metal);
  expect(view.disposed).toBe(true);
  expect(view.data).toBeNull();
  mat.metalnessMap = null;
  mat.metalRoughnessMap = rough;
  expect(mat.roughnessMap).toBeNull();
  expect(mat.metalnessMap).toBeNull();
  mat.dispose();
  expect(rough.disposed || metal.disposed).toBe(false);
});

it("uses zero for absent texture channels and recovers after matching source sizes change", () => {
  const rough = image("rough", [17, 21], { format: "r8unorm" });
  const metal = image("metal", [1, 2, 3, 4], { format: "rg8unorm" });
  const mat = new StandardMaterial({
    roughnessMap: rough,
    metalnessMap: metal,
  });
  const view = mat.metalRoughnessMap!;
  expect([...view.data!]).toEqual([0, 0, 0, 255, 0, 0, 0, 255]);
  rough.width = 3;
  rough.data = Uint8Array.of(1, 2, 3);
  rough.version++;
  expect(view.disposed).toBe(true);
  expect(view.data).toBeNull();
  metal.width = 3;
  metal.data = Uint8Array.of(1, 2, 3, 4, 5, 6);
  metal.version++;
  expect(view.disposed).toBe(false);
  expect(view.data).toHaveLength(12);
  mat.dispose();
  expect(view.data).toBeNull();
});

it("rejects incompatible source revisions without replacing the last valid material binding", () => {
  const a = image("rough", [1, 2, 3, 4, 5, 6, 7, 8], {
    format: "rgba8unorm",
    wrap: "repeat",
  });
  const b = image("metal", [9, 10, 11, 12], { width: 1 });
  const mat = new StandardMaterial({ roughnessMap: a, metalnessMap: b });
  const view = mat.metalRoughnessMap!;
  expect(view.wrapS).toBe("repeat");
  expect(view.wrapT).toBe("repeat");
  expect([...view.data!]).toEqual([0, 2, 11, 255, 0, 6, 11, 255]);
  const changes: Partial<MaterialTexture>[] = [
    { disposed: true },
    { dimension: "cube" },
    { colorSpace: "srgb" },
    { format: "rgba16float" },
    { data: null },
    { width: 4, data: new Uint8Array(16) },
    { width: 1, height: 2 },
    { filter: "nearest" },
    { minFilter: "nearest" },
    { mipmaps: true },
    { wrapS: "clamp-to-edge" },
    { wrapT: "mirrored-repeat" },
    { anisotropy: 2 },
  ];
  for (const change of changes) {
    expect(
      () => (mat.metalnessMap = { ...a, id: "edited", ...change }),
    ).toThrow(/sampler/);
    expect(mat.metalRoughnessMap).toBe(view);
  }
  mat.dispose();
});

it("retains independent normal scales and explicit physical factors", () => {
  const options = {
    normalScale: 0.2,
    normalScaleY: 0.4,
    clearcoatNormalScale: 0.3,
    clearcoatNormalScaleY: 0.6,
    anisotropy: 0.5,
    anisotropyRotation: 0.25,
    iridescence: 0.75,
    iridescenceIOR: 1.4,
    iridescenceThicknessRange: [110, 250] as const,
    sheenRoughness: 0.6,
    diffuseTransmission: 0.2,
    diffuseRoughness: 0.4,
    specularIntensity: 0.7,
    attenuationDistance: 2,
  };
  const material = new StandardMaterial(options);
  expect(material).toMatchObject(options);
  expect(material.iridescenceThicknessRange).not.toBe(
    options.iridescenceThicknessRange,
  );
  material.dispose();
});
