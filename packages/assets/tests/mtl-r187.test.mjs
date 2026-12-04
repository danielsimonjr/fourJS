import { expect, it, vi } from "vitest";
import {
  ClampToEdgeWrapping,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { srgbToLinear } from "@fourjs/math";
import { createMtlLoader } from "../src/index.js";

/**
 * r187 `MTLLoader` builds its Map through `TextureLoader`, which needs a DOM
 * image. The comparison reads only the parsed mapping, so `load` records the
 * requested URL and returns a bare `Texture` instead of touching the network.
 */
function stubTextures() {
  const urls = [];
  const load = vi
    .spyOn(TextureLoader.prototype, "load")
    .mockImplementation((url) => {
      urls.push(url);
      const texture = new Texture();
      texture.name = url;
      return texture;
    });
  return { urls, restore: () => load.mockRestore() };
}

/**
 * r187 `ColorManagement.SRGBToLinear`, quoted from
 * `node_modules/three/src/math/ColorManagement.js`. Its seven-significant-digit
 * constants are what `MTLLoader` applies to `Kd`/`Ks`/`Ke`, so this is the
 * function the comparison must reproduce, not the exact IEC transfer curve.
 */
function r187SrgbToLinear(component) {
  return component < 0.04045
    ? component * 0.0773993808
    : Math.pow(component * 0.9478672986 + 0.0521327014, 2.4);
}

/** The exact IEC 61966-2-1 decode, which `@fourjs/math` implements. */
function exactSrgbToLinear(component) {
  const magnitude = Math.abs(component);
  const decoded =
    magnitude <= 0.04045
      ? magnitude / 12.92
      : Math.pow((magnitude + 0.055) / 1.055, 2.4);
  return component < 0 ? -decoded : decoded;
}
async function compare(text, options = {}) {
  const stub = stubTextures();
  try {
    const parser = new MTLLoader();
    if (Object.keys(options).length > 0) parser.setMaterialOptions(options);
    const creator = parser.parse(text, "m/");
    const material = creator.create("paint");
    const library = await createMtlLoader(options).load(
      new Response(text),
      "m/paint.mtl",
    );
    return {
      info: creator.materialsInfo.paint,
      material,
      four: library.get("paint"),
      urls: stub.urls.slice(),
    };
  } finally {
    stub.restore();
  }
}

const packet = `newmtl paint
Kd 0.9 0.2 0.1
Ks 1 1 1
Ns 32
map_Kd -s 2 3 -o -0.5 1 red.png
`;

it("matches r187 raw materialsInfo for diffuse and specular", async () => {
  const { info, four } = await compare(packet);
  expect(info.kd).toEqual([0.9, 0.2, 0.1]);
  expect(four.diffuse).toEqual(info.kd);
  expect(info.ks).toEqual([1, 1, 1]);
  expect(four.specular).toEqual(info.ks);
});

it("decodes diffuse and specular exactly as r187's MeshPhongMaterial does", async () => {
  const { info, material, four } = await compare(packet);
  // fourJS keeps the authored 0–1 sRGB channels; `instantiateObj` applies the
  // exact IEC sRGB decode on the way to a linear-light `StandardMaterial`
  // (`srgbToLinear` in `@fourjs/math`). r187 decodes inside `Color` through
  // `ColorManagement.colorSpaceToWorking(new Color().fromArray(value), SRGB)`.
  expect(material.color.toArray()).toEqual(info.kd.map(r187SrgbToLinear));
  expect(material.specular.toArray()).toEqual(info.ks.map(r187SrgbToLinear));
  // Away from 0.04045 the decoders differ only by r187's seven-significant-digit
  // constants (a few parts in 10^11). At exactly 0.04045, r187 uses `<` and the
  // IEC curve uses `<=`, which leaves a ~2.3e-9 gap; see the dedicated row below.
  four.diffuse.forEach((channel, index) => {
    expect(
      Math.abs(exactSrgbToLinear(channel) - material.color.toArray()[index]),
    ).toBeLessThan(1e-10);
    expect(Math.abs(material.color.toArray()[index] - channel)).toBeGreaterThan(
      0.05,
    );
  });
});

it("matches r187 specular and Ns, including the raw string r187 stores", async () => {
  const { info, material, four } = await compare(packet);
  // r187 stores every non-colour directive as the rest of the line, so the
  // exponent is the string "32" and is parsed only when the Phong material is
  // built. fourJS parses at read time; both agree on the number.
  expect(info.ns).toBe("32");
  expect(four.shininess).toBe(Number(info.ns));
  expect(material.shininess).toBe(32);
  expect(four.shininess).toBe(material.shininess);
  // A negative exponent passes both readers through unchanged.
  const negative = await compare("newmtl paint\nNs -5\n");
  expect(negative.material.shininess).toBe(-5);
  expect(negative.four.shininess).toBe(-5);
});

it("matches r187 diffuse map scale and colour space on the packet line", async () => {
  const { info, material, four } = await compare(packet);
  expect(material.map.repeat.toArray()).toEqual([2, 3]);
  expect(four.maps.diffuse.scale.slice(0, 2)).toEqual(
    material.map.repeat.toArray(),
  );
  expect(four.maps.diffuse.scale).toEqual([2, 3, 1]);
  expect(material.map.wrapS).toBe(RepeatWrapping);
  expect(material.map.wrapT).toBe(RepeatWrapping);
  expect(four.maps.diffuse.clamp).toBe(false);
  // r187 `setMapForType` tags `map` and `emissiveMap` SRGBColorSpace and leaves
  // every other slot empty; fourJS names the same split "srgb"/"linear". The
  // two sides are compared to each other, so the row fails if r187's constant
  // and the fourJS string ever disagree.
  expect(four.maps.diffuse.colorSpace).toBe(material.map.colorSpace);
  expect(material.map.colorSpace).toBe(SRGBColorSpace);
  expect(four.maps.diffuse.colorSpace).toBe("srgb");
  expect(info.map_kd).toBe("-s 2 3 -o -0.5 1 red.png");
});

it("keeps the filename on the packet's two-value offset, where r187 loses it", async () => {
  const { material, four, urls } = await compare(packet);
  // Divergence, r187 `MTLLoader.getTextureParams`:
  //
  //     pos = items.indexOf( '-o' );
  //     if ( pos >= 0 ) {
  //         texParams.offset.set( parseFloat( items[ pos + 1 ] ), parseFloat( items[ pos + 2 ] ) );
  //         items.splice( pos, 4 ); // we expect 3 parameters here!
  //     }
  //
  // The splice removes four tokens although Wavefront writes `-o u v w` with w
  // only when it is non-zero, so on this line it consumes the filename, leaves
  // texture.offset at (0, 0) and asks the texture loader for a name built from
  // the leftover numbers. fourJS reads the two written values and keeps
  // `red.png`. The same defect applies to a two-value `-s`.
  expect(four.maps.diffuse.offset).toEqual([-0.5, 1, 0]);
  expect(material.map.offset.toArray()).toEqual([0, 0]);
  expect(urls).toEqual(["m/-0.5 1 red.png"]);
  expect(four.maps.diffuse.uri).toBe("red.png");

  const twoValueScale = await compare("newmtl paint\nmap_Kd -s 2 3 red.png\n");
  expect(twoValueScale.four.maps.diffuse.scale).toEqual([2, 3, 1]);
  expect(twoValueScale.four.maps.diffuse.uri).toBe("red.png");
  expect(twoValueScale.urls).toEqual([""]);
});

it("matches r187 offset, scale and URL where the line carries all three values", async () => {
  const text = `newmtl paint
Ns 32
map_Kd -s 2 3 1 -o -0.5 1 0 red.png
map_Ks -o 0.25 -0.75 0 -s 4 5 1 spec.png
norm -s 1.5 0.5 1 normal.png
`;
  const { material, four, urls } = await compare(text);
  expect(material.map.repeat.toArray()).toEqual([2, 3]);
  expect(material.map.offset.toArray()).toEqual([-0.5, 1]);
  expect(four.maps.diffuse.scale).toEqual([2, 3, 1]);
  expect(four.maps.diffuse.offset).toEqual([-0.5, 1, 0]);
  expect(four.maps.diffuse.uri).toBe("red.png");
  expect(material.specularMap.repeat.toArray()).toEqual([4, 5]);
  expect(material.specularMap.offset.toArray()).toEqual([0.25, -0.75]);
  expect(four.maps.specular.scale).toEqual([4, 5, 1]);
  expect(four.maps.specular.offset).toEqual([0.25, -0.75, 0]);
  expect(four.maps.specular.uri).toBe("spec.png");
  expect(material.normalMap.repeat.toArray()).toEqual([1.5, 0.5]);
  expect(four.maps.normal.scale).toEqual([1.5, 0.5, 1]);
  expect(four.maps.normal.uri).toBe("normal.png");
  expect(urls).toEqual(["m/red.png", "m/spec.png", "m/normal.png"]);
  expect(material.specularMap.colorSpace).toBe("");
  expect(four.maps.specular.colorSpace).toBe("linear");
  expect(material.normalMap.colorSpace).toBe("");
  expect(four.maps.normal.colorSpace).toBe("linear");
});

it("keeps r187's RepeatWrapping and its -clamp misread as recorded divergences", async () => {
  const { material, four, urls } = await compare(
    "newmtl paint\nmap_Kd -clamp on red.png\n",
  );
  // r187 `getTextureParams` knows only -bm, -mm, -s and -o, so `-clamp on`
  // stays in the filename and the sampler keeps the loader-wide wrap.
  expect(material.map.wrapS).toBe(RepeatWrapping);
  expect(material.map.wrapT).toBe(RepeatWrapping);
  expect(urls).toEqual(["m/-clamp on red.png"]);
  expect(four.maps.diffuse.uri).toBe("red.png");
  expect(four.maps.diffuse.clamp).toBe(true);
  expect(ClampToEdgeWrapping).not.toBe(RepeatWrapping);
});

it("tags only the diffuse and emissive maps sRGB, as r187 does", async () => {
  const text = `newmtl paint
map_Kd albedo.png
map_Ks spec.png
map_ke glow.png
norm normal.png
bump bump.png
disp height.png
map_d mask.png
`;
  const { material, four } = await compare(text);
  for (const [slot, r187Slot] of [
    ["diffuse", "map"],
    ["emissive", "emissiveMap"],
    ["specular", "specularMap"],
    ["normal", "normalMap"],
    ["bump", "bumpMap"],
    ["displacement", "displacementMap"],
    ["alpha", "alphaMap"],
  ]) {
    // r187 `setMapForType` assigns SRGBColorSpace for `map` and `emissiveMap`
    // only; every other slot keeps the default empty colour space, which is
    // fourJS's "linear".
    const srgb = r187Slot === "map" || r187Slot === "emissiveMap";
    expect(four.maps[slot].colorSpace).toBe(srgb ? "srgb" : "linear");
    expect(material[r187Slot].colorSpace).toBe(srgb ? SRGBColorSpace : "");
  }
});

// ---------------------------------------------------------------------------
// Challenger additions (PR #1499 review). Each block below pins r187 behaviour
// that the packet rows above did not reach, and ties the decode oracle to the
// decoder fourJS actually ships.
// ---------------------------------------------------------------------------

it("pins the ~2.3e-9 gap at the 0.04045 sRGB breakpoint", async () => {
  const channel = 0.04045;
  const { material } = await compare(`newmtl paint\nKd ${channel} 0 0\n`);
  const r187Decoded = r187SrgbToLinear(channel);
  const iecDecoded = exactSrgbToLinear(channel);
  const gap = Math.abs(r187Decoded - iecDecoded);
  expect(gap).toBeGreaterThan(2e-9);
  expect(gap).toBeLessThan(3e-9);
  expect(material.color.toArray()[0]).toBe(r187Decoded);
  expect(srgbToLinear(channel)).toBe(iecDecoded);
});

it("decodes through @fourjs/math's own srgbToLinear, including the linear segment", async () => {
  // The packet colour sits in the power segment only. These channels are all
  // below the 0.04045 breakpoint, so both decoders take their linear branch:
  // r187 multiplies by 0.0773993808, the exact IEC curve divides by 12.92.
  const { info, material, four } = await compare(
    "newmtl paint\nKd 0.03 0.02 0.01\n",
  );
  expect(info.kd).toEqual([0.03, 0.02, 0.01]);
  expect(four.diffuse).toEqual(info.kd);
  // @fourjs/math's `srgbToLinear` is the decoder `instantiateObj` actually
  // applies to the authored channels this test stores in `four`; it must be
  // the exact IEC curve the comment above relies on, not an approximation.
  four.diffuse.forEach((channel, index) => {
    expect(srgbToLinear(channel)).toBe(exactSrgbToLinear(channel));
    const decoded = material.color.toArray()[index];
    expect(Math.abs(exactSrgbToLinear(channel) - decoded)).toBeLessThan(1e-10);
    // Dark channels still move by far more than the decoder disagreement.
    expect(Math.abs(decoded - channel)).toBeGreaterThan(0.001);
  });
});

it("matches r187's emissive decode and its raw Ke record", async () => {
  const { info, material, four } = await compare(
    "newmtl paint\nKe 0.8 0.6 0.4\n",
  );
  expect(info.ke).toEqual([0.8, 0.6, 0.4]);
  expect(four.emissive).toEqual(info.ke);
  expect(material.emissive.toArray()).toEqual(info.ke.map(r187SrgbToLinear));
  // r187 decodes Ke with the same colour management as Kd/Ks; fourJS's stored
  // channel, decoded exactly, must land inside the same tight window.
  four.emissive.forEach((channel, index) => {
    const decoded = material.emissive.toArray()[index];
    expect(srgbToLinear(channel)).toBe(exactSrgbToLinear(channel));
    expect(Math.abs(exactSrgbToLinear(channel) - decoded)).toBeLessThan(1e-10);
    expect(Math.abs(decoded - channel)).toBeGreaterThan(0.05);
  });
});

it("compares the bump multiplier and -mm base/gain with r187's material fields", async () => {
  const text = `newmtl paint
bump -bm 2.5 -mm 0.1 3 bump.png
disp -mm 0.25 4 disp.png
`;
  const { material, four, urls } = await compare(text);
  // r187 `getTextureParams` folds `-bm` into the material-level `bumpScale`
  // and `-mm` into `displacementBias`/`displacementScale`; the disp line runs
  // last, so its pair wins. fourJS records both per map slot.
  expect(material.bumpScale).toBe(2.5);
  expect(four.maps.bump.bumpMultiplier).toBe(material.bumpScale);
  expect(material.displacementBias).toBe(0.25);
  expect(material.displacementScale).toBe(4);
  expect(four.maps.displacement.range).toEqual([
    material.displacementBias,
    material.displacementScale,
  ]);
  expect(four.maps.bump.range).toEqual([0.1, 3]);
  expect(four.maps.bump.uri).toBe("bump.png");
  expect(four.maps.displacement.uri).toBe("disp.png");
  expect(urls).toEqual(["m/bump.png", "m/disp.png"]);
});

it("matches r187 dissolve and transparency handling, including the -halo misread", async () => {
  const dissolve = await compare("newmtl paint\nd 0.5\n");
  expect(dissolve.info.d).toBe("0.5");
  expect(dissolve.four.opacity).toBe(Number(dissolve.info.d));
  expect(dissolve.material.opacity).toBe(0.5);
  expect(dissolve.material.transparent).toBe(true);

  const tr = await compare("newmtl paint\ntr 0.3\n");
  expect(tr.four.opacity).toBe(0.7);
  expect(tr.material.opacity).toBe(0.7);
  expect(tr.material.transparent).toBe(true);

  // Recorded divergence, r187 `createMaterial_`: `case 'd'` parses the whole
  // remainder with `parseFloat`, so the documented `d -halo 0.5` variant
  // yields NaN, keeps opacity 1 and never turns the material transparent.
  // fourJS reads the value after `-halo`.
  const halo = await compare("newmtl paint\nd -halo 0.5\n");
  expect(halo.info.d).toBe("-halo 0.5");
  expect(halo.material.opacity).toBe(1);
  expect(halo.material.transparent).toBe(false);
  expect(halo.four.opacity).toBe(0.5);

  // r187 turns `map_d` into an alpha map and always sets `transparent`.
  const mask = await compare("newmtl paint\nmap_d mask.png\n");
  expect(mask.material.transparent).toBe(true);
  expect(mask.material.opacity).toBe(1);
  expect(mask.four.maps.alpha.uri).toBe("mask.png");
  expect(mask.four.maps.alpha.colorSpace).toBe("linear");
});

it("drops the ambient map the way r187's create does", async () => {
  // Recorded divergence: r187 `createMaterial_` has no case for `map_ka`, so
  // the ambient map is never loaded (no URL requested, no `aoMap`). fourJS
  // records it in its own ambient slot for a resolver to use.
  const { material, four, urls } = await compare(
    "newmtl paint\nmap_ka amb.png\n",
  );
  expect(material.aoMap).toBeNull();
  expect(material.map).toBeNull();
  expect(urls).toEqual([]);
  expect(four.maps.ambient.uri).toBe("amb.png");
  expect(four.maps.ambient.colorSpace).toBe("linear");
});

it("applies normalizeRGB and ignoreZeroRGBs exactly as r187's convert does", async () => {
  const { info, four } = await compare(
    `newmtl paint
Kd 0 0 0
Ks 230 51 26
`,
    { normalizeRGB: true, ignoreZeroRGBs: true },
  );
  // Both readers drop the all-zero diffuse record and normalise Ks by 255.
  expect(info.kd).toBeUndefined();
  expect(four.diffuse).toBeUndefined();
  expect(info.ks).toEqual([230 / 255, 51 / 255, 26 / 255]);
  expect(four.specular).toEqual(info.ks);
});
