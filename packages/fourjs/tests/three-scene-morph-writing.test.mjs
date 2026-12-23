import { expect, it } from "vitest";
import { AnimationMixer, SceneAnimationTarget } from "@fourjs/animation";
import { BufferGeometry, Float16BufferAttribute } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { MorphWeights } from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";
import { numberIds } from "./numbered-ids.mjs";

const reference = recorded(import.meta.url);

it.each([
  [true, true],
  [true, false],
  [false, true],
])(
  "preserves color poses, per-mesh aliases and shared animation for relative=%s and positional=%s",
  (relative, positional) => {
    // Two r187 meshes sharing one morphed geometry
    const name = `relative ${relative}, positional ${positional}`;
    const doc = reference(name);
    const imported = parseThreeObject(doc);
    try {
      const document = numberIds(writeThreeObject(imported.root));
      const data = document.geometries[0].data;
      expect(Object.keys(data.attributes)).toEqual(["position", "color"]);
      expect(data.morphTargetsRelative).toBe(relative);
      // `influences` holds both meshes' values at 0.5 and 1.5 seconds of the
      // left mesh's clip.
      const { sharedGeometry, dictionaries, color, position, influences } =
        readByThree(reference, `${name} export`, document);
      const again = parseThreeObject(document);
      try {
        expect(sharedGeometry).toBe(true);
        expect(dictionaries[0]).toEqual({ smile: 0, grin: 0 });
        expect(dictionaries[1]).toEqual({ dim: 0 });
        expect(color.array).toEqual(
          Int8Array.of(32, -16, 64, 16, 32, 64, 16, -32, 64),
        );
        expect(color.normalized).toBe(true);
        if (positional)
          expect(position).toEqual(
            Float32Array.of(0.125, 0, 0, 0, 0.25, 0, 0, 0, 0.5),
          );
        const [nativeLeft, nativeRight] = again.root.children;
        const originalWeight = nativeRight.morphTargetWeights[0];
        const action = new AnimationMixer(
          again.animationTarget(nativeLeft),
        ).play(again.nodeAnimations.get(nativeLeft)[0]);
        for (const [i, time] of [0.5, 1.5].entries()) {
          action.seek(time);
          expect(nativeLeft.morphTargetWeights[0]).toBeCloseTo(time / 2);
          expect(nativeLeft.morphTargetWeights[0]).toBeCloseTo(
            influences[i][0],
          );
          expect(nativeRight.morphTargetWeights[0]).toBe(originalWeight);
          expect(influences[i][1]).toBeCloseTo(originalWeight);
        }
      } finally {
        again.dispose();
      }
      const malformed = structuredClone(document);
      malformed.object.children[0].morphTargetDictionary = { wrong: 1 };
      expect(() => parseThreeObject(malformed)).toThrow(/morph target index/);
    } finally {
      imported.dispose();
    }
  },
);

it("emits native target names and half-float shader attributes as numeric Three channels", () => {
  const geo = new BufferGeometry({
    positions: new Float32Array(9),
    positions1: new Float32Array(9),
  });
  const mat = new UnlitMaterial(),
    mesh = new Mesh(geo, mat);
  const weights = new MorphWeights([0.25], ["blink"]);
  mesh.addComponent(weights);
  const half = new Float16BufferAttribute(
    new Uint16Array([0x3800, 0xc000, 0x3e00]),
    1,
  );
  geo.setAttribute("temperature", half);
  try {
    const document = numberIds(writeThreeObject(mesh));
    const ref = readByThree(reference, "blink export", document);
    expect(ref.morphTargetDictionary).toEqual({ blink: 0 });
    expect(ref.morphTargetInfluences).toEqual([0.25]);
    expect(ref.temperature).toEqual(new Float32Array([0.5, -2, 1.5]));
    const binding = new SceneAnimationTarget(mesh);
    // An r187 group with a clip that raises .morphTargetInfluences[blink]
    const doc = reference("blink clip");
    const imported = parseThreeObject(doc);
    try {
      new AnimationMixer(binding)
        .play(imported.animations.get(doc.animations[0].uuid))
        .seek(0.5);
      expect(weights.weights[0]).toBeCloseTo(0.5);
    } finally {
      imported.dispose();
    }
  } finally {
    mesh.dispose();
    geo.dispose();
    mat.dispose();
  }
});

it("resolves numeric Three aliases before falling back to the raw influence index", () => {
  const loaded = parseThreeObject(reference("numeric alias"));
  try {
    const document = numberIds(writeThreeObject(loaded.root));
    // r187's influences after half a second of the reloaded clip
    const target = readByThree(reference, "numeric alias export", document);
    new AnimationMixer(loaded.animationTarget())
      .play(loaded.nodeAnimations.get(loaded.root)[0])
      .seek(0.5);
    expect(target.morphTargetInfluences).toEqual([0, 0.5]);
    expect(Array.from(loaded.root.morphTargetWeights)).toEqual(
      target.morphTargetInfluences,
    );
  } finally {
    loaded.dispose();
  }
});

it.each([true, false])(
  "retains shared geometry target names and first-stream order with colorsFirst=%s",
  (colorsFirst) => {
    const semantics = colorsFirst
      ? ["color", "position"]
      : ["position", "color"];
    // The left mesh has no saved dictionary, so r187 names its targets from the
    // geometry. Its influences are read after half a second of its clip.
    const { input, influences, dictionaries } = reference(
      `colors first ${colorsFirst}`,
    );
    const imported = parseThreeObject(input);
    try {
      const [a, b] = imported.root.children;
      expect(a.geometry).toBe(b.geometry);
      new AnimationMixer(imported.animationTarget(a))
        .play(imported.nodeAnimations.get(a)[0])
        .seek(0.5);
      expect(Array.from(a.morphTargetWeights)).toEqual(influences);
      expect(Array.from(b.morphTargetWeights)).toEqual([0, 0, 0]);
      const output = numberIds(writeThreeObject(imported.root));
      expect(
        output.object.children.map((child) => child.morphTargetDictionary),
      ).toEqual(dictionaries);
      const morphs = output.geometries[0].data.morphAttributes;
      expect(Object.keys(morphs)).toEqual(semantics);
      for (const semantic of semantics)
        expect(morphs[semantic].map((pose) => pose.name ?? "")).toEqual([
          semantic + "First",
          "",
          semantic + "Last",
        ]);
      delete output.object.children[0].morphTargetDictionary;
      const again = readByThree(
        reference,
        `colors first ${colorsFirst} export`,
        output,
      );
      expect(again.morphTargetDictionary).toEqual(dictionaries[0]);
      expect(again.sharedGeometry).toBe(true);
    } finally {
      imported.dispose();
    }
  },
);
