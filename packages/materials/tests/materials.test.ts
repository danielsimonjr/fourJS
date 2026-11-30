import { describe, expect, it } from "vitest";

import {
  LitMaterial,
  ShadowMaterial,
  Material,
  SpriteMaterial,
  StandardMaterial,
  UnlitMaterial,
  type BlendMode,
  type MaterialOptions,
  type SpriteTexture,
} from "../src/index.js";

it("selects hashed standard coverage independently from blending and alpha testing", () => {
  expect(new StandardMaterial().alphaHash).toBe(false);
  const material = new StandardMaterial({ alphaHash: true, alphaCutoff: 0.1 });
  expect(material.alphaHash).toBe(true);
  expect(material.transparent).toBe(false);
  expect(material.alphaCutoff).toBe(0.1);
});
describe("UnlitMaterial", () => {
  it("defaults to opaque white at version 0", () => {
    const material = new UnlitMaterial();

    expect(material.color).toEqual([1, 1, 1, 1]);
    expect(material.version).toBe(0);
    expect(material.disposed).toBe(false);
  });

  it('carries the "unlit" pipeline discriminant (§57, §64)', () => {
    expect(new UnlitMaterial().kind).toBe("unlit");
  });

  it("copies the supplied color instead of holding the caller's array", () => {
    const source: [number, number, number, number] = [0.25, 0.5, 0.75, 0.5];
    const material = new UnlitMaterial({ color: source });

    expect(material.color).toEqual(source);
    expect(material.color).not.toBe(source);

    source[0] = 1;
    expect(material.color[0]).toBe(0.25);
  });

  it("assigns monotonic, unique ids", () => {
    const first = new UnlitMaterial();
    const second = new UnlitMaterial();

    expect(first.id).toMatch(/^material-\d+$/);
    expect(second.id).not.toBe(first.id);

    const ordinal = (m: UnlitMaterial): number =>
      Number(m.id.slice("material-".length));
    expect(ordinal(second)).toBe(ordinal(first) + 1);
  });

  it("writes the color in place and bumps the version once", () => {
    const material = new UnlitMaterial();
    const color = material.color;

    expect(material.setColor(0.1, 0.2, 0.3, 0.4)).toBe(material);
    // The array instance is never replaced — a backend may hold a reference.
    expect(material.color).toBe(color);
    expect(material.color).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(material.version).toBe(1);
  });

  it("resets alpha to opaque when setColor is given three components", () => {
    const material = new UnlitMaterial({ color: [1, 1, 1, 0.2] });

    material.setColor(0, 0, 0);
    expect(material.color[3]).toBe(1);
  });

  it("announces in-place edits through markDirty", () => {
    const material = new UnlitMaterial();

    material.color[3] = 0.5;
    expect(material.version).toBe(0);

    material.markDirty();
    expect(material.version).toBe(1);
    expect(material.color[3]).toBe(0.5);
  });

  it("passes values outside 0…1 through unchanged", () => {
    const material = new UnlitMaterial({ color: [2, -1, 0.5, 1] });

    expect(material.color[0]).toBe(2);
    expect(material.color[1]).toBe(-1);

    material.setColor(4, 0, 0, 3);
    expect(material.color[0]).toBe(4);
    expect(material.color[3]).toBe(3);
  });

  it("rejects non-finite components (§85)", () => {
    expect(() => new UnlitMaterial({ color: [Number.NaN, 0, 0, 1] })).toThrow(
      RangeError,
    );
    expect(
      () => new UnlitMaterial({ color: [0, Number.POSITIVE_INFINITY, 0, 1] }),
    ).toThrow(/must be finite/);

    const material = new UnlitMaterial();
    expect(() => material.setColor(0.2, 0.3, Number.NaN)).toThrow(RangeError);
    expect(() => material.setColor(0, 0, 0, Number.NaN)).toThrow(RangeError);
    expect(material.version).toBe(0);
    // A rejected call is atomic (2026-08-04 review fix): nothing was written,
    // so the color is not torn — previously `[0.2, 0.3, 1, 1]` survived the
    // throw while the version stayed 0, splitting backend and CPU views.
    expect(material.color).toEqual([1, 1, 1, 1]);
  });

  it("disposes once, keeps the color, and bumps the version (§83)", () => {
    const material = new UnlitMaterial({ color: [0, 0.5, 1, 1] });

    material.dispose();
    expect(material.disposed).toBe(true);
    expect(material.version).toBe(1);
    expect(material.color).toEqual([0, 0.5, 1, 1]);

    material.dispose();
    expect(material.version).toBe(1);
  });
});

it("defaults shadow-only receivers to black source-over RGBA without depth writes", () => {
  const m = new ShadowMaterial();
  expect(m.color).toEqual([0, 0, 0, 1]);
  expect(m.kind).toBe("lit");
  expect(m.shadowOnly).toBe(true);
  expect(new LitMaterial().shadowOnly).toBe(false);
  expect(m.transparent).toBe(true);
  expect(m.depthWrite).toBe(false);
  expect(m.depthTest).toBe(true);
  expect(m.blendMode).toBe("source-over");
});
describe("LitMaterial", () => {
  it("defaults to opaque white at version 0", () => {
    const material = new LitMaterial();

    expect(material.color).toEqual([1, 1, 1, 1]);
    expect(material.version).toBe(0);
    expect(material.disposed).toBe(false);
  });

  it('carries the "lit" pipeline discriminant (§57, §64, §68)', () => {
    expect(new LitMaterial().kind).toBe("lit");
  });

  it("copies the supplied color instead of holding the caller's array", () => {
    const source: [number, number, number, number] = [0.25, 0.5, 0.75, 0.5];
    const material = new LitMaterial({ color: source });

    expect(material.color).toEqual(source);
    expect(material.color).not.toBe(source);

    source[0] = 1;
    expect(material.color[0]).toBe(0.25);
  });

  it("assigns monotonic ids in an id space of its own", () => {
    const first = new LitMaterial();
    const second = new LitMaterial();
    const unlit = new UnlitMaterial();

    expect(first.id).toMatch(/^lit-material-\d+$/);
    // Distinct prefixes, so the two counters cannot mint a colliding cache key.
    expect(unlit.id).not.toMatch(/^lit-material-/);

    const ordinal = (m: LitMaterial): number =>
      Number(m.id.slice("lit-material-".length));
    expect(ordinal(second)).toBe(ordinal(first) + 1);
  });

  it("writes the color in place and bumps the version once", () => {
    const material = new LitMaterial();
    const color = material.color;

    expect(material.setColor(0.1, 0.2, 0.3, 0.4)).toBe(material);
    // The array instance is never replaced — a backend may hold a reference.
    expect(material.color).toBe(color);
    expect(material.color).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(material.version).toBe(1);
  });

  it("resets alpha to opaque when setColor is given three components", () => {
    const material = new LitMaterial({ color: [1, 1, 1, 0.2] });

    material.setColor(0, 0, 0);
    expect(material.color[3]).toBe(1);
  });

  it("announces in-place edits through markDirty", () => {
    const material = new LitMaterial();

    material.color[3] = 0.5;
    expect(material.version).toBe(0);

    material.markDirty();
    expect(material.version).toBe(1);
    expect(material.color[3]).toBe(0.5);
  });

  it("passes values outside 0…1 through unchanged (§60a deferral)", () => {
    const material = new LitMaterial({ color: [2, -1, 0.5, 1] });

    expect(material.color[0]).toBe(2);
    expect(material.color[1]).toBe(-1);

    material.setColor(4, 0, 0, 3);
    expect(material.color[0]).toBe(4);
    expect(material.color[3]).toBe(3);
  });

  it("rejects non-finite components (§85)", () => {
    expect(() => new LitMaterial({ color: [Number.NaN, 0, 0, 1] })).toThrow(
      RangeError,
    );
    expect(
      () => new LitMaterial({ color: [0, Number.POSITIVE_INFINITY, 0, 1] }),
    ).toThrow(/must be finite/);

    const material = new LitMaterial();
    expect(() => material.setColor(0, 0, Number.NaN)).toThrow(RangeError);
    expect(() => material.setColor(0, 0, 0, Number.NaN)).toThrow(RangeError);
    expect(material.version).toBe(0);
  });

  it("disposes once, keeps the color, and bumps the version (§83)", () => {
    const material = new LitMaterial({ color: [0, 0.5, 1, 1] });

    material.dispose();
    expect(material.disposed).toBe(true);
    expect(material.version).toBe(1);
    expect(material.color).toEqual([0, 0.5, 1, 1]);

    material.dispose();
    expect(material.version).toBe(1);
  });
});

/**
 * A `SpriteTexture` built by hand.
 *
 * `@fourjs/materials` sits *below* `@fourjs/render` in the frozen dependency matrix
 * (plan §3.1), so the concrete `Texture` class is not importable here — which is
 * the whole point of the `SpriteTexture` structural contract this package
 * declares. Building one by hand is therefore not a shortcut but the exact thing
 * under test: anything that satisfies the interface must work as a texture, and
 * a plain object literal is the smallest proof of that.
 */
function fakeTexture(id = "texture-test-1"): SpriteTexture {
  return {
    id,
    version: 0,
    width: 2,
    height: 2,
    data: new Uint8Array(16),
    disposed: false,
  };
}

describe("SpriteMaterial", () => {
  it("combines cutoff and hash edits while preserving valid state after a rejected cutoff", () => {
    const material = new SpriteMaterial({
      texture: fakeTexture(),
      alphaHash: true,
      alphaCutoff: 0.4,
    });
    expect(material.alphaMask).toBe(-1.4);
    expect(() => {
      material.alphaCutoff = NaN;
    }).toThrow(RangeError);
    expect(material.alphaCutoff).toBe(0.4);
    material.alphaCutoff = null;
    expect(material.alphaMask).toBe(-1);
    material.alphaHash = false;
    expect(material.alphaMask).toBe(0);
    material.dispose();
  });
  it("defaults to an opaque white tint at version 0", () => {
    const texture = fakeTexture();
    const material = new SpriteMaterial({ texture });

    expect(material.texture).toBe(texture);
    expect(material.tint).toEqual([1, 1, 1, 1]);
    expect(material.version).toBe(0);
    expect(material.disposed).toBe(false);
  });

  it("copies the supplied tint instead of holding the caller's array", () => {
    const source: [number, number, number, number] = [0.25, 0.5, 0.75, 0.5];
    const material = new SpriteMaterial({
      texture: fakeTexture(),
      tint: source,
    });

    expect(material.tint).toEqual(source);
    expect(material.tint).not.toBe(source);

    source[0] = 1;
    expect(material.tint[0]).toBe(0.25);
  });

  it("assigns monotonic ids in an id space of its own", () => {
    const first = new SpriteMaterial({ texture: fakeTexture() });
    const second = new SpriteMaterial({ texture: fakeTexture() });
    const unlit = new UnlitMaterial();

    expect(first.id).toMatch(/^sprite-material-\d+$/);
    // Distinct prefixes, so the two counters cannot mint a colliding cache key.
    expect(unlit.id).not.toMatch(/^sprite-material-/);

    const ordinal = (m: SpriteMaterial): number =>
      Number(m.id.slice("sprite-material-".length));
    expect(ordinal(second)).toBe(ordinal(first) + 1);
  });

  it("writes the tint in place and bumps the version once", () => {
    const material = new SpriteMaterial({ texture: fakeTexture() });
    const tint = material.tint;

    expect(material.setTint(0.1, 0.2, 0.3, 0.4)).toBe(material);
    // The array instance is never replaced — a backend may hold a reference.
    expect(material.tint).toBe(tint);
    expect(material.tint).toEqual([0.1, 0.2, 0.3, 0.4]);
    expect(material.version).toBe(1);
  });

  it("resets alpha to opaque when setTint is given three components", () => {
    const material = new SpriteMaterial({
      texture: fakeTexture(),
      tint: [1, 1, 1, 0.2],
    });

    material.setTint(0, 0, 0);
    expect(material.tint[3]).toBe(1);
  });

  it("announces in-place tint edits through markDirty", () => {
    const material = new SpriteMaterial({ texture: fakeTexture() });

    material.tint[3] = 0.5;
    expect(material.version).toBe(0);

    material.markDirty();
    expect(material.version).toBe(1);
  });

  it("rejects non-finite tint components (§85)", () => {
    expect(
      () =>
        new SpriteMaterial({
          texture: fakeTexture(),
          tint: [Number.NaN, 0, 0, 1],
        }),
    ).toThrow(/must be finite/);

    const material = new SpriteMaterial({ texture: fakeTexture() });
    expect(() => material.setTint(0, 0, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
    expect(material.version).toBe(0);
  });

  it("bumps the version when the texture is swapped, without disposing the old one", () => {
    const first = fakeTexture("texture-test-a");
    const second = fakeTexture("texture-test-b");
    const material = new SpriteMaterial({ texture: first });

    material.texture = second;

    expect(material.texture).toBe(second);
    expect(material.version).toBe(1);
    expect(first.disposed).toBe(false);
  });

  it("does not follow the texture's own version", () => {
    const texture = fakeTexture();
    const material = new SpriteMaterial({ texture });

    // A texel edit bumps the *texture*'s version; the material is unchanged,
    // and a backend validates its upload against the texture's counter.
    const edited: SpriteTexture = { ...texture, version: 7 };
    expect(material.version).toBe(0);
    expect(edited.version).toBe(7);
  });

  it("disposes once, keeps the tint, and never disposes the texture (§83)", () => {
    const texture = fakeTexture();
    const material = new SpriteMaterial({ texture, tint: [0, 0.5, 1, 1] });

    material.dispose();
    expect(material.disposed).toBe(true);
    expect(material.version).toBe(1);
    expect(material.tint).toEqual([0, 0.5, 1, 1]);
    // The texture is shared: whoever created it disposes it.
    expect(material.texture.disposed).toBe(false);

    material.dispose();
    expect(material.version).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// §57's abstract base (`material.ts`, 2026-08-06) — the render state every
// family member shares, and the defaults that make it a no-op for scenes
// authored before it existed.
// ---------------------------------------------------------------------------

/**
 * The three shipped family members, each built with its own required
 * arguments, so every assertion below runs against all of them: §57 puts this
 * state on the *base*, and a subclass that forgot to pass its options through
 * would be a silent hole in that promise.
 */
const familyMembers: readonly {
  readonly name: string;
  readonly make: (options?: MaterialOptions) => Material;
}[] = [
  { name: "UnlitMaterial", make: (options) => new UnlitMaterial(options) },
  { name: "LitMaterial", make: (options) => new LitMaterial(options) },
  {
    name: "SpriteMaterial",
    make: (options) =>
      new SpriteMaterial({ texture: fakeTexture(), ...options }),
  },
];

describe("Material — §57's shared render state", () => {
  for (const { name, make } of familyMembers) {
    describe(name, () => {
      it("defaults to the state the backend drew with before the base existed", () => {
        const material = make();

        expect(material.opacity).toBe(1);
        expect(material.transparent).toBe(false);
        expect(material.blendMode).toBe("normal");
        expect(material.depthTest).toBe(true);
        expect(material.depthWrite).toBe(true);
        expect(material.colorWrite).toBe(true);
      });

      it("takes every §57 field from its options", () => {
        const material = make({
          opacity: 0.25,
          transparent: true,
          blendMode: "additive",
          depthTest: false,
          depthWrite: false,
          colorWrite: false,
        });

        expect(material.opacity).toBe(0.25);
        expect(material.transparent).toBe(true);
        expect(material.blendMode).toBe("additive");
        expect(material.depthTest).toBe(false);
        expect(material.depthWrite).toBe(false);
        expect(material.colorWrite).toBe(false);
      });

      it("rejects a non-finite opacity (§85)", () => {
        expect(() => make({ opacity: Number.NaN })).toThrow(RangeError);
        expect(() => make({ opacity: Number.POSITIVE_INFINITY })).toThrow(
          RangeError,
        );
      });

      it("rejects a non-finite opacity on assignment too, without tearing (F14)", () => {
        // The defect this closes: the constructor validated and then handed
        // out a writable field, so `material.opacity = NaN` reached the
        // backend's `uniform4fv` and painted the scene black.
        const material = make({ opacity: 0.25 });

        expect(() => {
          material.opacity = Number.NaN;
        }).toThrow(RangeError);
        expect(() => {
          material.opacity = Number.NEGATIVE_INFINITY;
        }).toThrow(RangeError);

        // A rejected write leaves the previous value, as `setColor` does.
        expect(material.opacity).toBe(0.25);
        // Out of range still passes: only non-finite is rejected (WP-3.3).
        material.opacity = 2.5;
        expect(material.opacity).toBe(2.5);
        material.opacity = -1;
        expect(material.opacity).toBe(-1);
        expect(material.version).toBe(0);
      });

      it("rejects a blend mode outside §57's four, however it arrives (F14)", () => {
        const bogus = "burn" as BlendMode;

        expect(() => make({ blendMode: bogus })).toThrow(RangeError);

        const material = make({ blendMode: "screen" });
        expect(() => {
          material.blendMode = bogus;
        }).toThrow(RangeError);
        expect(material.blendMode).toBe("screen");

        for (const mode of [
          "normal",
          "additive",
          "multiply",
          "screen",
        ] as const) {
          material.blendMode = mode;
          expect(material.blendMode).toBe(mode);
        }
        expect(material.version).toBe(0);
      });

      it("does not bump the version for a render-state write", () => {
        const material = make();

        material.opacity = 0.5;
        material.transparent = true;
        material.blendMode = "multiply";
        material.depthWrite = false;

        // Render state is read per draw, never cached — there is nothing to
        // invalidate, so nothing is announced (see `material.ts`).
        expect(material.version).toBe(0);
      });

      it("is a Material, and disposes through the base (§83)", () => {
        const material = make();

        expect(material).toBeInstanceOf(Material);
        material.dispose();
        material.dispose();

        expect(material.disposed).toBe(true);
        expect(material.version).toBe(1);
      });
    });
  }

  it("mints ids from one counter, behind one prefix per family member", () => {
    const unlit = new UnlitMaterial();
    const lit = new LitMaterial();
    const sprite = new SpriteMaterial({ texture: fakeTexture() });

    expect(unlit.id).toMatch(/^material-\d+$/);
    expect(lit.id).toMatch(/^lit-material-\d+$/);
    expect(sprite.id).toMatch(/^sprite-material-\d+$/);

    // One counter: three consecutive constructions take three consecutive
    // ordinals, whatever family member each one is. Distinct prefixes are what
    // keep the ids themselves from colliding (§33, §83 cache keys).
    const ordinal = (material: Material): number =>
      Number(material.id.slice(material.id.lastIndexOf("-") + 1));
    expect(ordinal(lit)).toBe(ordinal(unlit) + 1);
    expect(ordinal(sprite)).toBe(ordinal(lit) + 1);
  });

  it("gives each family member the pipeline discriminant a render list reads", () => {
    expect(new UnlitMaterial().kind).toBe("unlit");
    expect(new LitMaterial().kind).toBe("lit");
    expect(new SpriteMaterial({ texture: fakeTexture() }).kind).toBe("sprite");
  });

  it("accepts a consumer's own family member, with no edit to this package", () => {
    // The extensibility R-12 was about: a fourth material, declared outside
    // `@fourjs/materials`, carrying the shared state and its own discriminant.
    class GlowMaterial extends Material {
      readonly kind = "glow" as const;

      constructor(options: MaterialOptions = {}) {
        super("glow-material", {
          transparent: true,
          blendMode: "additive",
          ...options,
        });
      }
    }

    const material = new GlowMaterial();
    expect(material.id).toMatch(/^glow-material-\d+$/);
    expect(material.kind).toBe("glow");
    expect(material.transparent).toBe(true);
    expect(material.blendMode).toBe("additive");
    expect(new GlowMaterial({ blendMode: "screen" }).blendMode).toBe("screen");
  });
});

describe("UnlitMaterial.map and .vertexColors (§53, §57; R-19)", () => {
  it("default to no texture and no per-vertex colour", () => {
    const material = new UnlitMaterial();

    expect(material.map).toBeNull();
    expect(material.vertexColors).toBe(false);
    expect(material.version).toBe(0);
  });

  it("accept a texture at construction, held by reference", () => {
    const texture = fakeTexture();
    const material = new UnlitMaterial({ map: texture, color: [1, 0, 0, 1] });

    expect(material.map).toBe(texture);
    // Construction is not a mutation.
    expect(material.version).toBe(0);
  });

  it("bump the version on assignment, so a backend re-binds and re-switches", () => {
    const material = new UnlitMaterial();
    const texture = fakeTexture();

    material.map = texture;
    expect(material.map).toBe(texture);
    expect(material.version).toBe(1);

    material.vertexColors = true;
    expect(material.vertexColors).toBe(true);
    expect(material.version).toBe(2);

    // Dropping the texture is a mutation too — the backend has to stop binding.
    material.map = null;
    expect(material.map).toBeNull();
    expect(material.version).toBe(3);
  });

  it("does not dispose the texture it points at (§83)", () => {
    // Ownership is upwards and explicit: one atlas backs many materials, so
    // disposing a material must not take the texture with it.
    const texture = fakeTexture();
    const material = new UnlitMaterial({ map: texture });

    material.dispose();

    expect(material.disposed).toBe(true);
    expect(texture.disposed).toBe(false);
    expect(material.map).toBe(texture);
  });

  it("accepts vertexColors at construction without a texture", () => {
    // The §113 debug-draw overlay's material (R-35): colours come from the
    // geometry, so there is nothing to bind.
    const material = new UnlitMaterial({ vertexColors: true });

    expect(material.vertexColors).toBe(true);
    expect(material.map).toBeNull();
  });
});

describe("LitMaterial.map (§53, §57, §59; R-19)", () => {
  it("defaults to no texture", () => {
    expect(new LitMaterial().map).toBeNull();
  });

  it("accepts an albedo texture at construction and by assignment", () => {
    const first = fakeTexture("texture-test-a");
    const second = fakeTexture("texture-test-b");
    const material = new LitMaterial({ map: first });

    expect(material.map).toBe(first);
    expect(material.version).toBe(0);

    material.map = second;
    expect(material.map).toBe(second);
    expect(material.version).toBe(1);
    // The old texture is neither disposed nor adopted (§83).
    expect(first.disposed).toBe(false);
  });

  it("has no vertexColors switch — §57 puts that on the unlit member", () => {
    const material = new LitMaterial({ map: fakeTexture() });

    expect("vertexColors" in material).toBe(false);
  });
});

describe("material texture-coordinate transforms", () => {
  it("packs offset, repeat and rotation per slot and restores identity independently", () => {
    const material = new StandardMaterial({
      textureTransforms: {
        map: { offset: [0.2, 0.3], repeat: [2, 3], rotation: Math.PI / 2 },
      },
    });
    const rows = material.textureTransformRows!;
    expect(rows[0]).toBeCloseTo(-1);
    expect(rows[1]).toBeCloseTo(-3);
    expect(rows[2]).toBeCloseTo(0.2);
    expect(rows[4]).toBeCloseTo(2);
    expect(rows[5]).toBeCloseTo(-1);
    expect(rows[6]).toBeCloseTo(0.3);
    const version = material.version;
    material.setTextureTransform("normalMap", { repeat: [-1, 1] });
    expect(material.version).toBe(version + 1);
    expect(rows[24]).toBe(-2);
    material.setTextureTransform("map", null);
    expect(material.textureTransformRows).toBe(rows);
    material.setTextureTransform("normalMap", {});
    expect(material.textureTransformRows).toBeNull();
    expect(() =>
      material.setTextureTransform("map", { rotation: Infinity }),
    ).toThrow(RangeError);
    expect(() =>
      material.setTextureTransform("invalid" as "map", null),
    ).toThrow(RangeError);
    expect(material.textureTransformRows).toBeNull();
  });
});

describe("StandardMaterial — §59's metallic-roughness workflow (R-13)", () => {
  it("defaults to a fully rough white dielectric that emits nothing", () => {
    const material = new StandardMaterial();

    expect(material.kind).toBe("standard");
    expect(material.baseColor).toEqual([1, 1, 1, 1]);
    expect(material.metalness).toBe(0);
    expect(material.roughness).toBe(1);
    expect(material.emissive).toEqual([0, 0, 0]);
    expect(material.map).toBeNull();
    expect(material.metalRoughnessMap).toBeNull();
    expect(material.emissiveMap).toBeNull();
    expect(material.version).toBe(0);
    expect(material.disposed).toBe(false);
    // §57's shared render state, at the base's documented defaults.
    expect(material.opacity).toBe(1);
    expect(material.transparent).toBe(false);
    expect(material.blendMode).toBe("normal");
    expect(material.id.startsWith("standard-material-")).toBe(true);
  });

  it("takes §59's own parameters at construction", () => {
    const texture = fakeTexture("texture-standard-1");
    const material = new StandardMaterial({
      baseColor: [0.9, 0.7, 0.3, 0.5],
      metalness: 1,
      roughness: 0.25,
      emissive: [0, 0, 0.5],
      map: texture,
      metalRoughnessMap: texture,
      emissiveMap: texture,
      transparent: true,
      blendMode: "additive",
    });

    expect(material.baseColor).toEqual([0.9, 0.7, 0.3, 0.5]);
    expect(material.metalness).toBe(1);
    expect(material.roughness).toBe(0.25);
    expect(material.emissive).toEqual([0, 0, 0.5]);
    expect(material.map).toBe(texture);
    expect(material.metalRoughnessMap).toBe(texture);
    expect(material.emissiveMap).toBe(texture);
    expect(material.transparent).toBe(true);
    expect(material.blendMode).toBe("additive");
  });

  it("copies the colour arrays rather than adopting them", () => {
    const baseColor: [number, number, number, number] = [1, 0, 0, 1];
    const emissive: [number, number, number] = [0, 1, 0];
    const material = new StandardMaterial({ baseColor, emissive });

    baseColor[0] = 0;
    emissive[1] = 0;
    expect(material.baseColor).toEqual([1, 0, 0, 1]);
    expect(material.emissive).toEqual([0, 1, 0]);
  });

  it("announces a base-colour write once, and defaults alpha back to opaque", () => {
    const material = new StandardMaterial({ baseColor: [1, 1, 1, 0.25] });

    expect(material.setBaseColor(0, 0.6, 1)).toBe(material);
    expect(material.baseColor).toEqual([0, 0.6, 1, 1]);
    expect(material.version).toBe(1);

    material.setBaseColor(1, 1, 1, 0.5);
    expect(material.baseColor[3]).toBe(0.5);
    expect(material.version).toBe(2);
  });

  it("announces an emissive write once", () => {
    const material = new StandardMaterial();

    expect(material.setEmissive(4, 2, 1)).toBe(material);
    expect(material.emissive).toEqual([4, 2, 1]);
    expect(material.version).toBe(1);
  });

  it("bumps the version when a surface parameter or the map changes", () => {
    const material = new StandardMaterial();

    material.metalness = 1;
    expect(material.metalness).toBe(1);
    expect(material.version).toBe(1);

    material.roughness = 0.1;
    expect(material.roughness).toBe(0.1);
    expect(material.version).toBe(2);

    const texture = fakeTexture("texture-standard-2");
    material.map = texture;
    expect(material.map).toBe(texture);
    expect(material.version).toBe(3);

    material.map = null;
    expect(material.map).toBeNull();
    expect(material.version).toBe(4);

    material.metalRoughnessMap = texture;
    expect(material.metalRoughnessMap).toBe(texture);
    expect(material.version).toBe(5);

    material.metalRoughnessMap = null;
    expect(material.metalRoughnessMap).toBeNull();
    expect(material.version).toBe(6);

    material.emissiveMap = texture;
    expect(material.emissiveMap).toBe(texture);
    expect(material.version).toBe(7);

    material.emissiveMap = null;
    expect(material.emissiveMap).toBeNull();
    expect(material.version).toBe(8);
  });

  it("passes values outside 0…1 through rather than clamping (WP-3.3)", () => {
    // The material never rewrites authored data; the *shader* applies the one
    // floor a GGX denominator cannot survive without.
    const material = new StandardMaterial({
      metalness: -0.5,
      roughness: 2,
      baseColor: [4, 0, 0, 1],
      emissive: [8, 4, 2],
    });

    expect(material.metalness).toBe(-0.5);
    expect(material.roughness).toBe(2);
    expect(material.baseColor[0]).toBe(4);
    expect(material.emissive).toEqual([8, 4, 2]);
  });

  it("rejects a non-finite scalar at construction and on assignment (§85, F14)", () => {
    expect(() => new StandardMaterial({ metalness: Number.NaN })).toThrow(
      RangeError,
    );
    expect(
      () => new StandardMaterial({ roughness: Number.POSITIVE_INFINITY }),
    ).toThrow(RangeError);

    const material = new StandardMaterial({ metalness: 0.5, roughness: 0.5 });
    expect(() => {
      material.metalness = Number.NaN;
    }).toThrow(/must be finite/);
    expect(() => {
      material.roughness = Number.NEGATIVE_INFINITY;
    }).toThrow(/must be finite/);
    // A rejected write leaves the previous value and the version alone.
    expect(material.metalness).toBe(0.5);
    expect(material.roughness).toBe(0.5);
    expect(material.version).toBe(0);
  });

  it("rejects a non-finite colour component, leaving the colour untorn", () => {
    expect(
      () => new StandardMaterial({ baseColor: [Number.NaN, 0, 0, 1] }),
    ).toThrow(RangeError);
    expect(
      () => new StandardMaterial({ emissive: [0, Number.NaN, 0] }),
    ).toThrow(RangeError);

    const material = new StandardMaterial({ baseColor: [0.2, 0.4, 0.6, 1] });
    expect(() => material.setBaseColor(1, Number.NaN, 1)).toThrow(RangeError);
    expect(material.baseColor).toEqual([0.2, 0.4, 0.6, 1]);
    expect(() => material.setEmissive(0, 0, Number.NaN)).toThrow(RangeError);
    expect(material.emissive).toEqual([0, 0, 0]);
    expect(material.version).toBe(0);
  });

  it("is a §57 family member: shared, disposable, and version-keyed", () => {
    const material = new StandardMaterial();
    expect(material).toBeInstanceOf(Material);

    material.dispose();
    expect(material.disposed).toBe(true);
    expect(material.version).toBe(1);
    material.dispose();
    expect(material.version).toBe(1);
  });
});

describe("StandardMaterial data maps", () => {
  it("defaults to absent maps and preserves shared texture ownership", () => {
    const material = new StandardMaterial();
    expect(material.normalMap).toBeNull();
    expect(material.occlusionMap).toBeNull();
    const texture = fakeTexture("normal-ao");
    const mapped = new StandardMaterial({
      normalMap: texture,
      occlusionMap: texture,
    });
    expect(mapped.normalMap).toBe(texture);
    expect(mapped.occlusionMap).toBe(texture);
    expect(mapped.version).toBe(0);
    material.normalMap = texture;
    material.occlusionMap = texture;
    expect(material.version).toBe(2);
    expect(material.normalMap).toBe(texture);
    expect(material.occlusionMap).toBe(texture);
    material.normalMap = null;
    material.occlusionMap = null;
    expect(material.version).toBe(4);
    expect(material.normalMap).toBeNull();
    expect(material.occlusionMap).toBeNull();
  });
});

it("versions and validates normal scale and occlusion strength", () => {
  const material = new StandardMaterial();
  expect(material.normalScale).toBe(1);
  expect(material.occlusionStrength).toBe(1);
  material.normalScale = 0.5;
  material.occlusionStrength = 0.25;
  expect(material.normalScale).toBe(0.5);
  expect(material.occlusionStrength).toBe(0.25);
  expect(material.version).toBe(2);
  expect(() => {
    material.normalScale = NaN;
  }).toThrow(/finite/);
  expect(() => {
    material.occlusionStrength = Infinity;
  }).toThrow(/finite/);
  expect(material.version).toBe(2);
  const authored = new StandardMaterial({
    normalScale: 0,
    occlusionStrength: 0,
  });
  expect(authored.normalScale).toBe(0);
  expect(authored.occlusionStrength).toBe(0);
});

describe("StandardMaterial alpha cutoffs", () => {
  it("invalidates a material when switching between unlit and lit shading", () => {
    const material = new StandardMaterial({ unlit: true });
    const version = material.version;
    expect(material.unlit).toBe(true);
    material.unlit = false;
    expect(material.unlit).toBe(false);
    expect(material.version).toBe(version + 1);
  });

  it("supports a binary mask with a finite non-negative threshold or disables it", () => {
    const material = new StandardMaterial();
    expect(material.alphaCutoff).toBeNull();
    const version = material.version;
    material.alphaCutoff = 0;
    expect(material.version).toBe(version + 1);
    expect(material.alphaCutoff).toBe(0);
    expect(() => {
      material.alphaCutoff = -1;
    }).toThrow(RangeError);
    expect(material.alphaCutoff).toBe(0);
    expect(() => new StandardMaterial({ alphaCutoff: NaN })).toThrow(
      RangeError,
    );
    material.alphaCutoff = null;
    expect(material.alphaCutoff).toBeNull();
    material.dispose();
  });
});

it("tracks changes to standard vertex colours", () => {
  const material = new StandardMaterial({ vertexColors: true });
  const version = material.version;
  expect(material.vertexColors).toBe(true);
  material.vertexColors = false;
  expect(material.version).toBe(version + 1);
  expect(material.vertexColors).toBe(false);
  expect(new StandardMaterial().vertexColors).toBe(false);
});

it("derives normal-incidence reflectance from a validated dielectric IOR", () => {
  const material = new StandardMaterial();
  expect(material.dielectricReflectance).toBe(0.04);
  expect(new StandardMaterial({ ior: 0 }).dielectricReflectance).toBe(1);
  material.ior = 1;
  expect(material.dielectricReflectance).toBe(0);
  material.ior = 2;
  expect(material.dielectricReflectance).toBeCloseTo(1 / 9);
  expect(material.version).toBe(2);
  expect(() => {
    material.ior = Infinity;
  }).toThrow(RangeError);
  expect(material.ior).toBe(2);
  expect(() => new StandardMaterial({ ior: 0.5 })).toThrow(RangeError);
});

it("validates dielectric clearcoat and dirties modified surfaces", () => {
  const material = new StandardMaterial();
  expect([material.clearcoat, material.clearcoatRoughness]).toEqual([0, 0]);
  material.clearcoat = 0.8;
  material.clearcoatRoughness = 0.2;
  expect(material.version).toBe(2);
  expect(() => {
    material.clearcoat = 2;
  }).toThrow(RangeError);
  expect(() => {
    material.clearcoatRoughness = NaN;
  }).toThrow(RangeError);
  expect([material.clearcoat, material.clearcoatRoughness]).toEqual([0.8, 0.2]);
});

it("validates dielectric reflection strength and preserves unclamped nonnegative tint", () => {
  const m = new StandardMaterial();
  expect(m.specularIntensity).toBe(1);
  expect(m.specularColor).toEqual([1, 1, 1]);
  m.specularIntensity = 0.5;
  m.setSpecularColor(2, 0.2, 0);
  expect(m.specularColor).toEqual([2, 0.2, 0]);
  expect(() => m.setSpecularColor(1, -0.2, 3)).toThrow(RangeError);
  expect(m.specularColor).toEqual([2, 0.2, 0]);
  expect(() => {
    m.specularIntensity = 1.1;
  }).toThrow(RangeError);
  expect(
    () => new StandardMaterial({ specularColor: [Infinity, 0, 0] }),
  ).toThrow(RangeError);
});

it("updates the three independent clearcoat maps and validates tangent-space scale", () => {
  const m = new StandardMaterial();
  const t = fakeTexture();
  for (const slot of [
    "clearcoatMap",
    "clearcoatRoughnessMap",
    "clearcoatNormalMap",
  ] as const) {
    expect(m[slot]).toBeNull();
    const before = m.version;
    m[slot] = t;
    expect(m.version).toBeGreaterThan(before);
    expect(m[slot]).toBe(t);
    m[slot] = null;
  }
  expect(m.clearcoatNormalScale).toBe(1);
  m.clearcoatNormalScale = -0.5;
  expect(m.clearcoatNormalScale).toBe(-0.5);
  expect(() => {
    m.clearcoatNormalScale = Infinity;
  }).toThrow();
  m.dispose();
});

it("validates optical thickness and transmission and tracks their mutations", () => {
  const material = new StandardMaterial();
  expect([
    material.transmission,
    material.thickness,
    material.transmissionMap,
  ]).toEqual([0, 0, null]);
  const version = material.version;
  material.transmission = 0.75;
  material.thickness = 0.25;
  material.transmissionMap = null;
  expect(material.version).toBe(version + 3);
  expect(() => {
    material.transmission = 1.1;
  }).toThrow();
  for (const value of [-1, Infinity, NaN]) {
    expect(() => {
      material.thickness = value;
    }).toThrow();
    expect(() => new StandardMaterial({ thickness: value })).toThrow();
  }
  expect(material.thickness).toBe(0.25);
});

it("keeps sheen factor edits atomic, validates roughness and tracks both maps", () => {
  const tint: [number, number, number] = [0.25, 0.5, 1];
  const material = new StandardMaterial({ sheenColor: tint });
  tint[0] = 0;
  expect(material.sheenColor).toEqual([0.25, 0.5, 1]);
  expect([
    material.sheenRoughness,
    material.sheenColorMap,
    material.sheenRoughnessMap,
  ]).toEqual([0, null, null]);
  expect(() => material.setSheenColor(0, 0, 2)).toThrow();
  expect(material.sheenColor).toEqual([0.25, 0.5, 1]);
  expect(() => {
    material.sheenRoughness = -1;
  }).toThrow();
  material.sheenRoughness = 0.75;
  material.setSheenColor(1, 0, 0);
  material.sheenColorMap = null;
  material.sheenRoughnessMap = null;
  expect(material.version).toBe(4);
});

it("tracks and validates nonnegative chromatic dispersion", () => {
  const material = new StandardMaterial();
  expect(material.dispersion).toBe(0);
  const version = material.version;
  material.dispersion = 1.75;
  expect(material.version).toBeGreaterThan(version);
  for (const value of [-1, Infinity, NaN])
    expect(() => {
      material.dispersion = value;
    }).toThrow(/Dispersion/);
  expect(material.dispersion).toBe(1.75);
});

it("tracks diffuse roughness independently of microfacet roughness", () => {
  const m = new StandardMaterial({ roughness: 0.75 });
  expect(m.diffuseRoughness).toBe(0);
  m.diffuseRoughness = 0.5;
  expect(m.diffuseRoughness).toBe(0.5);
  expect(m.roughness).toBe(0.75);
  expect(() => {
    m.diffuseRoughness = 1.1;
  }).toThrow();
  m.diffuseRoughnessMap = null;
  expect(m.diffuseRoughnessMap).toBeNull();
});
it("validates diffuse transmission strength, linear tint and independent maps", () => {
  const m = new StandardMaterial();
  expect(m.diffuseTransmissionColor).toEqual([1, 1, 1]);
  expect(m.diffuseTransmission).toBe(0);
  m.diffuseTransmission = 0.4;
  m.setDiffuseTransmissionColor(0.5, 1, 0);
  expect(() => {
    m.diffuseTransmission = 2;
  }).toThrow();
  expect(() => m.setDiffuseTransmissionColor(0.4, 2, 0.3)).toThrow();
  expect(m.diffuseTransmissionColor).toEqual([0.5, 1, 0]);
  expect(m.diffuseTransmission).toBe(0.4);
  m.diffuseTransmissionMap = null;
  m.diffuseTransmissionColorMap = null;
  expect(m.diffuseTransmissionMap).toBeNull();
  expect(m.diffuseTransmissionColorMap).toBeNull();
});
it("validates optical volume tint and attenuation distance atomically", () => {
  const m = new StandardMaterial();
  expect(m.attenuationColor).toEqual([1, 1, 1]);
  expect(m.attenuationDistance).toBe(Infinity);
  m.setAttenuationColor(0, 0.5, 1);
  m.attenuationDistance = 2;
  m.thicknessMap = null;
  expect(() => m.setAttenuationColor(0.2, 1.1, 0)).toThrow();
  expect(m.attenuationColor).toEqual([0, 0.5, 1]);
  expect(m.thicknessMap).toBeNull();
  for (const distance of [0, -1, NaN])
    expect(() => {
      m.attenuationDistance = distance;
    }).toThrow();
  expect(m.attenuationDistance).toBe(2);
  expect(() => new StandardMaterial({ attenuationDistance: 0 })).toThrow();
});

it("validates film parameters and tracks independently mapped film strength and thickness", () => {
  const material = new StandardMaterial();
  expect(material.iridescence).toBe(0);
  expect(material.iridescenceIOR).toBe(1.3);
  expect(material.iridescenceThicknessRange).toEqual([100, 400]);
  const range: [number, number] = [0, 500];
  material.iridescenceThicknessRange = range;
  range[0] = 22;
  expect(material.iridescenceThicknessRange).toEqual([0, 500]);
  expect(Object.isFrozen(material.iridescenceThicknessRange)).toBe(true);
  material.iridescence = 0.4;
  material.iridescenceIOR = 2;
  expect(() => {
    material.iridescence = NaN;
  }).toThrow();
  expect(() => {
    material.iridescenceIOR = 0.5;
  }).toThrow();
  for (const range of [
    [2, 1],
    [-1, 1],
    [1, Infinity],
  ] as const)
    expect(() => {
      material.iridescenceThicknessRange = range;
    }).toThrow();
  const texture = fakeTexture();
  for (const slot of ["iridescenceMap", "iridescenceThicknessMap"] as const) {
    expect(material[slot]).toBeNull();
    const before = material.version;
    material[slot] = texture;
    expect(material[slot]).toBe(texture);
    expect(material.version).toBeGreaterThan(before);
  }
  material.dispose();
});

it("validates and dirties directional specular factors and the linear map", () => {
  const m = new StandardMaterial();
  expect([m.anisotropy, m.anisotropyRotation, m.anisotropyMap]).toEqual([
    0,
    0,
    null,
  ]);
  const v = m.version;
  m.anisotropy = 0.75;
  m.anisotropyRotation = -2 * Math.PI;
  m.anisotropyMap = fakeTexture();
  expect(m.version).toBeGreaterThan(v);
  expect(m.anisotropyMap).not.toBeNull();
  expect(() => {
    m.anisotropyRotation = NaN;
  }).toThrow();
  expect(() => {
    m.anisotropy = 1.1;
  }).toThrow();
  m.dispose();
});

it("tracks the green direction independently for the base and clearcoat normal maps", () => {
  const m = new StandardMaterial({ normalMapFlipY: true });
  expect(m.normalMapFlipY).toBe(true);
  expect(m.clearcoatNormalMapFlipY).toBe(false);
  const v = m.version;
  m.normalMapFlipY = false;
  m.clearcoatNormalMapFlipY = true;
  expect(m.normalMapFlipY).toBe(false);
  expect(m.clearcoatNormalMapFlipY).toBe(true);
  expect(m.version).toBeGreaterThan(v);
  m.dispose();
});

it("validates the depth function at construction and on live material changes", () => {
  const material = new LitMaterial({ depthFunc: "greater" });
  expect(material.depthFunc).toBe("greater");
  material.depthFunc = "equal";
  expect(material.depthFunc).toBe("equal");
  expect(() => {
    material.depthFunc = "invalid" as never;
  }).toThrow(RangeError);
  expect(material.depthFunc).toBe("equal");
  expect(() => new UnlitMaterial({ depthFunc: "invalid" as never })).toThrow(
    RangeError,
  );
  expect(new StandardMaterial().depthFunc).toBe("lequal");
});

it("snapshots polygon slope and signed depth units and accepts live removal", () => {
  const options = { factor: 1.5, units: -8 };
  const material = new UnlitMaterial({ polygonOffset: options });
  options.units = 5;
  expect(material.polygonOffset).toEqual({ factor: 1.5, units: -8 });
  for (const invalid of [
    { factor: 1e100, units: 0 },
    { factor: 0, units: 0.5 },
    { factor: 0, units: 2 ** 31 },
  ]) {
    expect(() => {
      material.polygonOffset = invalid;
    }).toThrow(RangeError);
  }
  expect(material.polygonOffset?.units).toBe(-8);
  material.polygonOffset = undefined;
  expect(material.polygonOffset).toBeUndefined();
});

it("tracks independently authored light-map coordinates and irradiance intensity", () => {
  const plain = new StandardMaterial();
  expect([
    plain.lightMap,
    plain.lightMapIntensity,
    plain.lightMapChannel,
  ]).toEqual([null, 1, 0]);
  const map = {} as NonNullable<StandardMaterial["lightMap"]>;
  const material = new StandardMaterial({
    lightMap: map,
    lightMapIntensity: 2,
    lightMapChannel: 1,
  });
  expect([
    material.lightMap,
    material.lightMapIntensity,
    material.lightMapChannel,
  ]).toEqual([map, 2, 1]);
  const version = material.version;
  material.lightMap = null;
  material.lightMapChannel = 0;
  material.lightMapIntensity = 0;
  expect(material.version).toBe(version + 3);
  expect(() => {
    material.lightMapIntensity = NaN;
  }).toThrow();
  expect(() => {
    material.lightMapChannel = 2 as 1;
  }).toThrow(/lightMapChannel/);
});

it("selects faceted PBR normals independently of the geometry and marks live changes", () => {
  const smooth = new StandardMaterial(),
    faceted = new StandardMaterial({ flatShading: true });
  expect(smooth.flatShading).toBe(false);
  expect(faceted.flatShading).toBe(true);
  const revision = faceted.version;
  faceted.flatShading = false;
  expect(faceted.flatShading).toBe(false);
  expect(faceted.version).toBeGreaterThan(revision);
});

it("updates the return-reflection weight and validates authored factors", () => {
  const material = new StandardMaterial({ retroreflectivity: 0.25 });
  expect(material.retroreflectivity).toBe(0.25);
  const version = material.version;
  material.retroreflectivity = 1;
  expect(material.version).toBeGreaterThan(version);
  expect(() => {
    material.retroreflectivity = 2;
  }).toThrow();
  expect(material.retroreflectivity).toBe(1);
});
