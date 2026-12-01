import { expect, it } from "vitest";
import * as T from "three";
import { AnimationMixer, SceneAnimationTarget } from "@fourjs/animation";
import { BufferGeometry, Float16BufferAttribute } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { MorphWeights } from "@fourjs/scene";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";

it.each([
  [true, true],
  [true, false],
  [false, true],
])(
  "preserves color poses, per-mesh aliases and shared animation for relative=%s and positional=%s",
  (relative, positional) => {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.Float32BufferAttribute([1, 0, 0, 0, 2, 0, 0, 0, 3], 3),
    );
    geometry.setAttribute(
      "color",
      new T.Float32BufferAttribute(
        [0.2, 0.5, 0.4, 0.3, 0.6, 0.5, 0.5, 0.4, 0.2],
        3,
      ),
    );
    const pose = new T.Int8BufferAttribute(
      [32, -16, 64, 16, 32, 64, 16, -32, 64],
      3,
      true,
    );
    geometry.morphAttributes.color = [pose];
    if (positional)
      geometry.morphAttributes.position = [
        new T.Float32BufferAttribute([0.125, 0, 0, 0, 0.25, 0, 0, 0, 0.5], 3),
      ];
    geometry.morphTargetsRelative = relative;
    const a = new T.Mesh(
        geometry,
        new T.MeshBasicMaterial({ vertexColors: true }),
      ),
      b = new T.Mesh(geometry, a.material);
    a.morphTargetDictionary = { smile: 0, grin: 0 };
    b.morphTargetDictionary = { dim: 0 };
    a.morphTargetInfluences[0] = 0.2;
    b.morphTargetInfluences[0] = 0.8;
    a.animations = [
      new T.AnimationClip("expression", 2, [
        new T.NumberKeyframeTrack(
          ".morphTargetInfluences[grin]",
          [0, 2],
          [0, 1],
        ),
      ]),
    ];
    const scene = new T.Scene();
    scene.add(a, b);
    const imported = parseThreeObject(scene.toJSON());
    try {
      const document = writeThreeObject(imported.root);
      const data = document.geometries[0].data;
      expect(Object.keys(data.attributes)).toEqual(["position", "color"]);
      expect(data.morphTargetsRelative).toBe(relative);
      const ref = new T.ObjectLoader().parse(document),
        again = parseThreeObject(document);
      try {
        const [left, right] = ref.children;
        expect(left.geometry).toBe(right.geometry);
        expect(left.morphTargetDictionary).toEqual(a.morphTargetDictionary);
        expect(right.morphTargetDictionary).toEqual(b.morphTargetDictionary);
        expect(left.geometry.morphAttributes.color[0].array).toEqual(
          pose.array,
        );
        expect(left.geometry.morphAttributes.color[0].normalized).toBe(true);
        if (positional)
          expect(left.geometry.morphAttributes.position[0].array).toEqual(
            geometry.morphAttributes.position[0].array,
          );
        const [nativeLeft, nativeRight] = again.root.children;
        const originalWeight = nativeRight.morphTargetWeights[0];
        const mixer = new T.AnimationMixer(left);
        mixer.clipAction(left.animations[0]).play();
        const action = new AnimationMixer(
          again.animationTarget(nativeLeft),
        ).play(again.nodeAnimations.get(nativeLeft)[0]);
        for (const time of [0.5, 1.5]) {
          mixer.setTime(time);
          action.seek(time);
          expect(nativeLeft.morphTargetWeights[0]).toBeCloseTo(time / 2);
          expect(nativeLeft.morphTargetWeights[0]).toBeCloseTo(
            left.morphTargetInfluences[0],
          );
          expect(nativeRight.morphTargetWeights[0]).toBe(originalWeight);
          expect(right.morphTargetInfluences[0]).toBeCloseTo(originalWeight);
        }
      } finally {
        again.dispose();
      }
      const malformed = structuredClone(document);
      malformed.object.children[0].morphTargetDictionary = { wrong: 1 };
      expect(() => parseThreeObject(malformed)).toThrow(/morph target index/);
    } finally {
      imported.dispose();
      geometry.dispose();
      a.material.dispose();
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
    const document = writeThreeObject(mesh);
    const ref = new T.ObjectLoader().parse(document);
    expect(ref.morphTargetDictionary).toEqual({ blink: 0 });
    expect(ref.morphTargetInfluences).toEqual([0.25]);
    expect(ref.geometry.attributes.temperature.array).toEqual(
      new Float32Array([0.5, -2, 1.5]),
    );
    const binding = new SceneAnimationTarget(mesh);
    const clip = new T.AnimationClip("blink", 1, [
      new T.NumberKeyframeTrack(
        ".morphTargetInfluences[blink]",
        [0, 1],
        [0.25, 0.75],
      ),
    ]);
    const tree = new T.Group();
    tree.animations = [clip];
    const imported = parseThreeObject(tree.toJSON());
    try {
      new AnimationMixer(binding)
        .play(imported.animations.get(clip.uuid))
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
  const geometry = new T.BufferGeometry();
  const base = new T.Float32BufferAttribute(new Float32Array(9), 3);
  geometry.setAttribute("position", base);
  geometry.morphAttributes.position = [base.clone(), base.clone()];
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial());
  mesh.morphTargetDictionary = { 0: 1 };
  mesh.animations = [
    new T.AnimationClip("numeric alias", 1, [
      new T.NumberKeyframeTrack(".morphTargetInfluences[0]", [0, 1], [0, 1]),
    ]),
  ];
  const loaded = parseThreeObject(mesh.toJSON());
  try {
    const target = new T.ObjectLoader().parse(writeThreeObject(loaded.root));
    const oracle = new T.AnimationMixer(target);
    oracle.clipAction(target.animations[0]).play();
    oracle.setTime(0.5);
    new AnimationMixer(loaded.animationTarget())
      .play(loaded.nodeAnimations.get(loaded.root)[0])
      .seek(0.5);
    expect(target.morphTargetInfluences).toEqual([0, 0.5]);
    expect(Array.from(loaded.root.morphTargetWeights)).toEqual(
      target.morphTargetInfluences,
    );
    target.geometry.dispose();
    target.material.dispose();
  } finally {
    loaded.dispose();
    geometry.dispose();
    mesh.material.dispose();
  }
});

it.each([true, false])(
  "retains shared geometry target names and first-stream order with colorsFirst=%s",
  (colorsFirst) => {
    const geometry = new T.BufferGeometry();
    const base = new T.Float32BufferAttribute(new Float32Array(9), 3);
    geometry.setAttribute("position", base);
    geometry.setAttribute("color", base.clone());
    const semantics = colorsFirst
      ? ["color", "position"]
      : ["position", "color"];
    for (const semantic of semantics) {
      const poses = [base.clone(), base.clone(), base.clone()];
      poses[0].name = semantic + "First";
      poses[2].name = semantic + "Last";
      geometry.morphAttributes[semantic] = poses;
    }
    const material = new T.MeshBasicMaterial({ vertexColors: true });
    const scene = new T.Group();
    const left = new T.Mesh(geometry, material);
    const right = new T.Mesh(geometry, material);
    right.morphTargetDictionary = { alias: 1 };
    left.animations = [
      new T.AnimationClip("fallback", 1, [
        new T.NumberKeyframeTrack(
          ".morphTargetInfluences[" + semantics[0] + "Last]",
          [0, 1],
          [0, 1],
        ),
      ]),
    ];
    scene.add(left, right);
    const input = scene.toJSON();
    delete input.object.children[0].morphTargetDictionary;
    const ref = new T.ObjectLoader().parse(input);
    const imported = parseThreeObject(input);
    try {
      const [a, b] = imported.root.children;
      expect(a.geometry).toBe(b.geometry);
      const mixer = new T.AnimationMixer(ref.children[0]);
      mixer.clipAction(ref.children[0].animations[0]).play();
      mixer.setTime(0.5);
      new AnimationMixer(imported.animationTarget(a))
        .play(imported.nodeAnimations.get(a)[0])
        .seek(0.5);
      expect(Array.from(a.morphTargetWeights)).toEqual(
        ref.children[0].morphTargetInfluences,
      );
      expect(Array.from(b.morphTargetWeights)).toEqual([0, 0, 0]);
      const output = writeThreeObject(imported.root);
      expect(
        output.object.children.map((child) => child.morphTargetDictionary),
      ).toEqual(ref.children.map((child) => child.morphTargetDictionary));
      const morphs = output.geometries[0].data.morphAttributes;
      expect(Object.keys(morphs)).toEqual(semantics);
      for (const semantic of semantics)
        expect(morphs[semantic].map((pose) => pose.name ?? "")).toEqual([
          semantic + "First",
          "",
          semantic + "Last",
        ]);
      delete output.object.children[0].morphTargetDictionary;
      const again = new T.ObjectLoader().parse(output);
      expect(again.children[0].morphTargetDictionary).toEqual(
        ref.children[0].morphTargetDictionary,
      );
      expect(again.children[0].geometry).toBe(again.children[1].geometry);
      again.children[0].geometry.dispose();
      again.children[0].material.dispose();
    } finally {
      imported.dispose();
      geometry.dispose();
      material.dispose();
      ref.children[0].geometry.dispose();
      ref.children[0].material.dispose();
    }
  },
);
