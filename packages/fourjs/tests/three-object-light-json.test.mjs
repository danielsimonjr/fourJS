import { expect, it } from "vitest";
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  LightProbe,
  PointLight,
  RectAreaLight,
  Scene,
  SpotLight,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Matrix4, Vector3 } from "@fourjs/math";
import { parseThreeObject, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

const document = (object) => ({
  metadata: { version: 4.7, type: "Object" },
  object,
});

/** Round-trips a record through JSON exactly as a saved scene file would. */
function saved(object) {
  return JSON.parse(JSON.stringify(document(object)));
}

/**
 * fourJS stores Lambert's 1/π in punctual/ambient intensities, so one r187
 * round trip can move the last bit. The measured worst case over 2000 intensities
 * is 0.64 ulp; one full epsilon is that bound with margin, and it is a relative
 * bound, not a fixed window.
 */
function expectSameIntensity(actual, expected) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(
    Math.max(Math.abs(expected), Number.MIN_VALUE) * Number.EPSILON,
  );
}

function expectClose(actual, expected, digits = 12) {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++)
    expect(actual[i]).toBeCloseTo(expected[i], digits);
}

/** Imports a light record into fourJS and returns the single light it created. */
function imported(json) {
  const asset = parseThreeObject(JSON.parse(JSON.stringify(json)));
  const lights = [];
  asset.root.traverse((node) => {
    if (
      node instanceof DirectionalLight ||
      node instanceof HemisphereLight ||
      node instanceof LightProbe ||
      node instanceof PointLight ||
      node instanceof RectAreaLight ||
      node instanceof SpotLight
    )
      lights.push(node);
  });
  return { asset, light: lights[0], lights };
}

it("round-trips every r187 light type through fourJS and back into r187 ObjectLoader", () => {
  // An r187 scene, with the ground color, target position and directional and
  // spot directions r187 reads from it
  const { json, ...expected } = reference("every light");
  const [
    target,
    ambient,
    directional,
    point,
    spot,
    hemisphere,
    rectArea,
    probe,
  ] = json.object.children;
  const asset = parseThreeObject(json);
  try {
    const byUuid = (uuid) => {
      const nodes = [];
      asset.root.traverse((node) => {
        if (node.id === uuid) nodes.push(node);
      });
      return nodes[0];
    };

    const ambientNode = byUuid(ambient.uuid);
    const directionalNode = byUuid(directional.uuid);
    const pointNode = byUuid(point.uuid);
    const spotNode = byUuid(spot.uuid);
    const hemisphereNode = byUuid(hemisphere.uuid);
    const rectNode = byUuid(rectArea.uuid);
    const probeNode = byUuid(probe.uuid);

    expect(directionalNode).toBeInstanceOf(DirectionalLight);
    expect(pointNode).toBeInstanceOf(PointLight);
    expect(pointNode.lightType).toBe("point");
    expect(spotNode).toBeInstanceOf(SpotLight);
    expect(spotNode.lightType).toBe("spot");
    expect(hemisphereNode).toBeInstanceOf(HemisphereLight);
    expect(rectNode).toBeInstanceOf(RectAreaLight);
    expect(probeNode).toBeInstanceOf(LightProbe);
    expect(ambientNode).toBeInstanceOf(LightProbe);

    // Every record carries the r187 intensity convention: fourJS divides by π.
    expectSameIntensity(
      directionalNode.intensity * Math.PI,
      directional.intensity,
    );
    expectSameIntensity(pointNode.intensity * Math.PI, point.intensity);
    expectSameIntensity(spotNode.intensity * Math.PI, spot.intensity);
    expectSameIntensity(
      hemisphereNode.intensity * Math.PI,
      hemisphere.intensity,
    );
    // The ambient adapter stores its colour in the first SH band and rescales
    // to Lambert's 1/π, so the packed intensity carries that one scaling step.
    expect(ambientNode.intensity).toBeCloseTo(ambient.intensity / Math.PI, 12);
    expect(rectNode.intensity).toBe(rectArea.intensity);
    expect(probeNode.intensity).toBe(probe.intensity);

    // Punctual falloff.
    expect(pointNode.range).toBe(9);
    expect(pointNode.decay).toBe(1.5);
    expect(spotNode.range).toBe(7);
    expect(spotNode.decay).toBe(1.5);
    expect(spotNode.outerConeAngle).toBe(0.6);
    // penumbra = 1 − inner/outer, so inner = outer(1 − penumbra) = 0.45.
    expect(spotNode.innerConeAngle).toBeCloseTo(0.45, 15);

    // Colours, ground colour and rectangle extents.
    expect(rectNode.width).toBe(3);
    expect(rectNode.height).toBe(5);
    expect(hemisphereNode.groundColor).toHaveLength(3);
    // Colours cross the 8-bit sRGB packing both ways here, so nine digits —
    // 1/255-decoded — is the honest bound; the exact pack is pinned separately.
    for (let i = 0; i < 3; i++)
      expect(hemisphereNode.groundColor[i]).toBeCloseTo(
        expected.groundColor[i],
        9,
      );

    // All nine SH bands, not the first three RGB triples.
    expect(probe.sh).toHaveLength(27);
    const fourJsSh = probeNode.sh.toArray([]);
    expect(fourJsSh).toHaveLength(27);
    expect(fourJsSh).toEqual(probe.sh);

    // Directional/spot targets are live, shared and keep the authored position.
    expect(
      directionalNode.getWorldTargetPosition(new Vector3()).toArray(),
    ).toEqual(expected.target);
    expect(spotNode.getWorldTargetPosition(new Vector3()).toArray()).toEqual(
      expected.target,
    );
    expectClose(
      directionalNode.getWorldDirection(new Vector3()).toArray(),
      expected.directions[0],
    );
    expectClose(
      spotNode.getWorldDirection(new Vector3()).toArray(),
      expected.directions[1],
    );

    // All 16 local matrix elements, and the native transform in metres/radians.
    for (const node of [
      ambientNode,
      directionalNode,
      pointNode,
      spotNode,
      hemisphereNode,
      rectNode,
      probeNode,
    ]) {
      const record = json.object.children.find((c) => c.uuid === node.id);
      node.transform.updateLocalMatrix();
      const local = node.transform.localMatrix.elements;
      for (let i = 0; i < 16; i++)
        expect(local[i]).toBeCloseTo(record.matrix[i], 12);
    }

    // The writer reproduces every field for r187's own loader.
    const written = writeThreeObject(asset.root);
    const { lights, sharedTarget } = readByThree(
      reference,
      "every light export",
      written,
    );
    const reload = (uuid) => lights[uuid];

    const writtenDirectional = reload(directional.uuid);
    expect(writtenDirectional.type).toBe("DirectionalLight");
    expect(writtenDirectional.color).toBe(0xffe2b0);
    // r187's record is radiance; fourJS stores radiance for these too, so the
    // written intensity is the native one times π.
    expect(writtenDirectional.intensity).toBe(directional.intensity);
    expect(writtenDirectional.target.position).toEqual([1, -2, 0.5]);

    const writtenPoint = reload(point.uuid);
    expect(writtenPoint.type).toBe("PointLight");
    expect(writtenPoint.distance).toBe(9);
    expect(writtenPoint.decay).toBe(1.5);
    expect(writtenPoint.color).toBe(0x40ff80);

    const writtenSpot = reload(spot.uuid);
    expect(writtenSpot.type).toBe("SpotLight");
    expect(writtenSpot.angle).toBe(0.6);
    expect(writtenSpot.penumbra).toBe(0.25);
    expect(writtenSpot.distance).toBe(7);
    expect(writtenSpot.decay).toBe(1.5);
    // The shared target is restored as one object that both lights point at.
    expect(sharedTarget).toBe(true);
    expect(writtenSpot.target.position).toEqual([1, -2, 0.5]);
    expect(writtenSpot.target.name).toBe("aim");

    const writtenAmbient = reload(ambient.uuid);
    expect(writtenAmbient.type).toBe("AmbientLight");
    expect(writtenAmbient.color).toBe(0x8090ab);
    expect(writtenAmbient.intensity).toBeCloseTo(3, 12);

    const writtenHemisphere = reload(hemisphere.uuid);
    expect(writtenHemisphere.type).toBe("HemisphereLight");
    expect(writtenHemisphere.groundColor).toBe(0x445566);
    expect(writtenHemisphere.color).toBe(0x112233);
    expectSameIntensity(writtenHemisphere.intensity, hemisphere.intensity);

    const writtenRect = reload(rectArea.uuid);
    expect(writtenRect.type).toBe("RectAreaLight");
    expect(writtenRect.width).toBe(3);
    expect(writtenRect.height).toBe(5);
    expect(writtenRect.intensity).toBe(4);

    const writtenProbe = reload(probe.uuid);
    expect(writtenProbe.type).toBe("LightProbe");
    expect(writtenProbe.sh).toEqual(probe.sh);
    expect(writtenProbe.intensity).toBe(1.75);
  } finally {
    asset.dispose();
  }
});

it("keeps every coefficient of a nine-band light probe instead of truncating", () => {
  const json = reference("nine bands");
  expect(json.object.sh).toHaveLength(27);
  expect(json.object.sh.slice(24)).toEqual([9, 180, -1800]);

  const { asset, light } = imported(json);
  try {
    expect(light).toBeInstanceOf(LightProbe);
    expect(light.sh.toArray([])).toEqual(json.object.sh);
    expect(light.sh.coefficients[8].toArray()).toEqual([9, 180, -1800]);

    const written = writeThreeObject(asset.root);
    expect(written.object.sh).toHaveLength(27);
    expect(written.object.sh).toEqual(json.object.sh);
    const { sh } = readByThree(reference, "nine bands export", written);
    expect(sh).toEqual(json.object.sh);
    // A truncated export would still be 27 long in r187 (fromArray tolerates
    // nothing), so pin the tail band explicitly.
    expect(sh.slice(24)).toEqual([9, 180, -1800]);
  } finally {
    asset.dispose();
  }
});

it("matches r187 defaults when light fields are absent from the record", () => {
  for (const type of [
    "AmbientLight",
    "DirectionalLight",
    "PointLight",
    "SpotLight",
    "HemisphereLight",
    "RectAreaLight",
  ]) {
    const json = saved({ uuid: "default-" + type, type });
    // A light from r187's constructor. `position` is the one its loader gives
    // the record.
    const expected = reference(`default ${type}`);
    const { asset, light } = imported(json);
    try {
      expect(light).toBeDefined();
      // Rect area radiance is authored in r187's own units; every other type
      // carries Lambert's 1/π in the native packet.
      if (type === "RectAreaLight")
        expect(light.intensity).toBe(expected.intensity);
      else expectSameIntensity(light.intensity * Math.PI, expected.intensity);

      // r187 starts a `DirectionalLight`, `SpotLight` and `HemisphereLight` at
      // `Object3D.DEFAULT_UP`; point, rect-area and ambient stay at the origin.
      expect(light.transform.position.toArray()).toEqual(expected.position);
      expect(light.transform.position.toArray()).toEqual(expected.constructed);

      if (type === "PointLight" || type === "SpotLight") {
        expect(light.range).toBe(expected.distance);
        expect(light.decay).toBe(expected.decay);
      }
      if (type === "SpotLight") {
        expect(light.outerConeAngle).toBe(expected.angle);
        expect(1 - light.innerConeAngle / light.outerConeAngle).toBe(
          expected.penumbra,
        );
      }
      if (type === "RectAreaLight") {
        expect(light.width).toBe(expected.width);
        expect(light.height).toBe(expected.height);
      }
      if (type === "HemisphereLight") {
        expect(light.groundColor[0]).toBeCloseTo(expected.groundColor[0], 12);
        expect(light.groundColor[1]).toBeCloseTo(expected.groundColor[1], 12);
        expect(light.groundColor[2]).toBeCloseTo(expected.groundColor[2], 12);
        expectClose(light.getWorldUp(new Vector3()).toArray(), expected.axis);
      }
      if (type === "DirectionalLight" || type === "SpotLight") {
        expectClose(
          light.getWorldDirection(new Vector3()).toArray(),
          expected.direction,
        );
      }

      // The export carries r187's defaults back out: no JSON null, no missing
      // scalar, and an unpositioned emitter still lights the same way.
      const written = writeThreeObject(asset.root);
      const text = JSON.stringify(written);
      expect(text).not.toMatch(/:null/);
      const lightOut = readByThree(
        reference,
        `default ${type} export`,
        JSON.parse(text),
      );
      expect(lightOut.type).toBe(type);
      expectSameIntensity(lightOut.intensity, expected.intensity);
      expect(lightOut.position).toEqual(expected.position);
      if (type === "DirectionalLight" || type === "SpotLight")
        expectClose(lightOut.direction, expected.direction);
    } finally {
      asset.dispose();
    }
  }
});

it("keeps spot angle and penumbra separable in both directions", () => {
  const cases = [
    [Math.PI / 3, 0],
    [Math.PI / 3, 1],
    [0.2, 0.5],
    [1.2, 0.25],
    [Math.PI / 2, 0.75],
  ];
  for (const [angle, penumbra] of cases) {
    const json = reference(`spot ${angle} ${penumbra}`);
    const { asset, light } = imported(json);
    try {
      expect(light).toBeInstanceOf(SpotLight);
      expect(light.outerConeAngle).toBe(angle);
      // inner = angle (1 − penumbra); penumbra 1 gives a fully soft cone.
      expect(1 - light.innerConeAngle / light.outerConeAngle).toBeCloseTo(
        penumbra,
        15,
      );

      const written = writeThreeObject(asset.root);
      expect(written.object.angle).toBe(angle);
      expect(written.object.penumbra).toBeCloseTo(penumbra, 15);
      const rewritten = readByThree(
        reference,
        `spot ${angle} ${penumbra} export`,
        written,
      );
      expect(rewritten.angle).toBe(angle);
      expect(rewritten.penumbra).toBeCloseTo(penumbra, 15);
    } finally {
      asset.dispose();
    }
  }

  // A zero-width cone has no penumbra ratio; r187 reports 0 and so must fourJS.
  const closed = reference("closed spot");
  const { asset, light } = imported(closed);
  try {
    expect(light.outerConeAngle).toBe(0);
    expect(writeThreeObject(asset.root).object.penumbra).toBe(0);
  } finally {
    asset.dispose();
  }
});

it("carries decay, distance and rect extents across all authored values", () => {
  for (const [distance, decay] of [
    [0, 2],
    [0, 0],
    [12, 1.5],
    [3.5, 0.25],
  ]) {
    const json = reference(`point ${distance} ${decay}`);
    const { asset, light } = imported(json);
    try {
      expect(light).toBeInstanceOf(PointLight);
      expect(light.range).toBe(distance);
      expect(light.decay).toBe(decay);
      const written = writeThreeObject(asset.root);
      expect(written.object.distance).toBe(distance);
      expect(written.object.decay).toBe(decay);
      const rewritten = readByThree(
        reference,
        `point ${distance} ${decay} export`,
        written,
      );
      expect(rewritten.distance).toBe(distance);
      expect(rewritten.decay).toBe(decay);
    } finally {
      asset.dispose();
    }
  }

  for (const [width, height] of [
    [10, 10],
    [0, 5],
    [2.5, 7.5],
  ]) {
    const json = reference(`rect ${width} ${height}`);
    const { asset, light } = imported(json);
    try {
      expect(light).toBeInstanceOf(RectAreaLight);
      expect(light.width).toBe(width);
      expect(light.height).toBe(height);
      const written = writeThreeObject(asset.root);
      expect(written.object.width).toBe(width);
      expect(written.object.height).toBe(height);
      const rewritten = readByThree(
        reference,
        `rect ${width} ${height} export`,
        written,
      );
      expect(rewritten.width).toBe(width);
      expect(rewritten.height).toBe(height);
    } finally {
      asset.dispose();
    }
  }
});

it("restores a live directional or spot target that is present in the hierarchy", () => {
  // An r187 scene, and its sun and spot directions by target x
  const { json, directions } = reference("shared target");
  const [target, sun, spot] = json.object.children;
  const asset = parseThreeObject(json);
  try {
    const nativeSun = asset.nodes.get(sun.uuid);
    const nativeSpot = asset.nodes.get(spot.uuid);
    const targetNode = asset.nodes.get(target.uuid);
    expect(nativeSun.getWorldTargetPosition(new Vector3()).toArray()).toEqual([
      2, -1, 3,
    ]);
    expect(nativeSpot.getWorldTargetPosition(new Vector3()).toArray()).toEqual([
      2, -1, 3,
    ]);
    expect(nativeSun.getWorldTargetPosition(new Vector3()).toArray()).toEqual(
      targetNode.transform.position.toArray(),
    );
    expectClose(
      nativeSun.getWorldDirection(new Vector3()).toArray(),
      directions[2][0],
    );
    expectClose(
      nativeSpot.getWorldDirection(new Vector3()).toArray(),
      directions[2][1],
    );

    // Moving the target moves both lights as in r187.
    for (const x of [0.5, -3]) {
      targetNode.transform.position.set(x, -1, 3);
      asset.root.transform.updateLocalMatrix();
      expectClose(
        nativeSun.getWorldDirection(new Vector3()).toArray(),
        directions[x][0],
      );
      expectClose(
        nativeSpot.getWorldDirection(new Vector3()).toArray(),
        directions[x][1],
      );
    }

    // The writer restores one shared target object for both lights.
    const written = writeThreeObject(asset.root);
    const { outSun, outSpot, sharedTarget } = readByThree(
      reference,
      "shared target export",
      written,
    );
    expect(sharedTarget).toBe(true);
    expect(outSun.target.name).toBe("aim");
    // Both lights point at one object restored at the moved position the loop
    // above left the target at, not at the position it was authored with.
    expect(outSun.target.position[0]).toBe(-3);
    expectClose(outSun.target.position, [-3, -1, 3]);
    expectClose(outSun.direction, directions[-3][0]);
    expectClose(outSpot.direction, directions[-3][1]);
  } finally {
    asset.dispose();
  }
});

it("keeps an absent target at the scene origin and matches r187's direction", () => {
  for (const type of ["DirectionalLight", "SpotLight"]) {
    for (const [label, placement] of [
      ["default", {}],
      ["off-axis", { position: [3, 2, -1] }],
      [
        "rotated",
        {
          position: [3, 2, -1],
          // The quaternion of Euler(0.3, 0.6, 0.2)
          quaternion: reference("emitter quaternion"),
        },
      ],
    ]) {
      const json = saved({ uuid: `${type}-${label}`, type, ...placement });
      const direction = reference(`no target ${type} ${label}`);
      const { asset, light } = imported(json);
      try {
        expect(light).toBeDefined();
        // r187 replaces a missing target with a fresh Object3D at the origin.
        expectClose(
          light.getWorldTargetPosition(new Vector3()).toArray(),
          [0, 0, 0],
        );
        expectClose(
          light.getWorldDirection(new Vector3()).toArray(),
          direction,
        );
        const written = writeThreeObject(asset.root);
        // An unresolved target is still the scene origin, so the writer emits
        // no target reference and r187's loader substitutes a fresh Object3D
        // there — the direction survives without a synthetic child.
        expect(written.object.target).toBeUndefined();
        expect(written.object.children).toBeUndefined();

        const out = readByThree(
          reference,
          `no target ${type} ${label} export`,
          written,
        );
        expectClose(out.targetWorld, [0, 0, 0]);
        expectClose(out.direction, direction);
      } finally {
        asset.dispose();
      }
    }
  }
});

it("preserves hemisphere sky colour, ground colour and world axis", () => {
  const scene = new Scene();
  const parent = new Group();
  parent.position.set(3, -2, 5);
  parent.rotation.setFromAxisAngle(new Vector3(1, 2, -1).normalize(), 0.7);
  parent.scale.set(2, 3, 0.5);
  const hemisphere = new HemisphereLight({
    color: [0.2, 0.4, 0.8],
    groundColor: [0.9, 0.1, 0.05],
    intensity: 2,
  });
  parent.add(hemisphere);
  scene.add(parent);

  const expectedAxis = hemisphere.getWorldUp(new Vector3()).toArray();
  expect(expectedAxis).not.toEqual([0, 1, 0]);
  const written = writeThreeObject(scene);
  const out = readByThree(reference, "native hemisphere export", written);
  expect(out.type).toBe("HemisphereLight");
  // fourJS packs linear radiance back to sRGB, so the written hex is the
  // authored hex only if the pipeline round-trips; compare to the record the
  // native light itself produces rather than a hand-evaluated literal.
  const authoredRecord = writeThreeObject(hemisphere);
  const authoredEmitter = authoredRecord.object.children
    ? authoredRecord.object.children[0]
    : authoredRecord.object;
  expect(out.groundColor).toBe(authoredEmitter.groundColor);
  expect(out.color).toBe(authoredEmitter.color);
  // r187's HemisphereLight intensity is radiance; the native light stores it
  // over π like every other emitter here.
  expectSameIntensity(out.intensity, 2 * Math.PI);
  // `axis` is r187's: the direction of the light's world *position*. That is
  // the same ray as the node's +Y world axis when the light sits at
  // `Object3D.DEFAULT_UP` or is positioned along it.
  expectClose(out.axis, expectedAxis);

  // The sky/ground pair also survives the reader. The record is built with the
  // writer so the native linear colours are the ones under test, not a lossy
  // 8-bit sRGB round trip through `getHex`.
  const json = writeThreeObject(hemisphere);
  expect(json.object.type).toBe("Group");
  const emitter = json.object.children[0];
  expect(emitter.type).toBe("HemisphereLight");
  // The ground color packed to 8-bit sRGB by r187, and as it reads it back
  const { hex, rgb } = reference("packed ground color");
  expect(emitter.groundColor).toBe(hex);
  const { asset, light } = imported({
    metadata: json.metadata,
    object: emitter,
  });
  try {
    expect(light).toBeInstanceOf(HemisphereLight);
    for (const i of [0, 1, 2])
      expect(light.groundColor[i]).toBeCloseTo(rgb[i], 9);
  } finally {
    asset.dispose();
  }
});

it("writes every light colour and packed channel without drift", () => {
  // 8-bit sRGB packing is lossy only if the writer clamps or rounds twice; a
  // spread of values catches a saturating or off-by-one conversion.
  for (const hex of [
    0x000000, 0xffffff, 0x010203, 0x7f80fe, 0x123456, 0xfeedc0,
  ]) {
    const records = reference(`color ${hex}`);
    const { asset } = imported(records.point);
    try {
      const written = writeThreeObject(asset.root);
      expect(written.object.color).toBe(hex);
      const rewritten = readByThree(reference, `color ${hex} export`, written);
      expect(rewritten.color).toBe(hex);
    } finally {
      asset.dispose();
    }

    const sky = imported(records.hemisphere);
    try {
      const written = writeThreeObject(sky.asset.root);
      const record = written.object.children
        ? written.object.children[0]
        : written.object;
      expect(record.color).toBe(hex);
      expect(record.groundColor).toBe(0xffffff - hex);
    } finally {
      sky.asset.dispose();
    }
  }
});

it("rejects malformed light records instead of substituting a Group", () => {
  const malformed = [
    { uuid: "a", type: "SpotLight", angle: "0.5" },
    { uuid: "b", type: "SpotLight", penumbra: "soft" },
    { uuid: "c", type: "PointLight", distance: "9" },
    { uuid: "d", type: "RectAreaLight", width: "3" },
    { uuid: "e", type: "RectAreaLight", height: "4" },
    { uuid: "f", type: "HemisphereLight", groundColor: "red" },
    { uuid: "g", type: "AmbientLight", intensity: "2" },
    { uuid: "h", type: "PointLight", color: -1 },
    { uuid: "i", type: "PointLight", color: 0x1000000 },
    { uuid: "j", type: "LightProbe", sh: [] },
    { uuid: "k", type: "LightProbe", sh: [1, 2, 3] },
    { uuid: "l", type: "LightProbe", sh: "not a list" },
    { uuid: "m", type: "SpotLight", angle: "NaN" },
    { uuid: "n", type: "PointLight", decay: Infinity },
    { uuid: "o", type: "SpotLight", angle: -Infinity },
    { uuid: "p", type: "RectAreaLight", width: NaN },
    { uuid: "q", type: "AmbientLight", intensity: NaN },
    { uuid: "r", type: "SpotLight", distance: "9" },
    { uuid: "s", type: "RectAreaLight", intensity: "2" },
    { uuid: "t", type: "HemisphereLight", color: -1 },
    { uuid: "u", type: "PointLight", position: [1, 2] },
    {
      uuid: "v",
      type: "LightProbe",
      sh: Array.from({ length: 27 }, () => 0),
      intensity: "2",
    },
    {
      uuid: "w",
      type: "LightProbe",
      sh: Array.from({ length: 27 }, (_, i) => (i === 13 ? NaN : i / 10)),
    },
  ];
  for (const object of malformed)
    expect(
      () => parseThreeObject(document(object)),
      JSON.stringify(object),
    ).toThrow(RangeError);

  // A light record is never demoted to a container. An unrecognised type that
  // still carries light fields has its fields silently dropped if it became a
  // Group, so it must throw; a bare `uuid`+`type` record stays a container,
  // which is what r187's `Object3D` default does.
  expect(() =>
    parseThreeObject(
      saved({ uuid: "unknown", type: "SpotLightX", color: 0xffffff }),
    ),
  ).toThrow(RangeError);
  const container = parseThreeObject(
    saved({ uuid: "bare-unknown", type: "SpotLightX" }),
  );
  try {
    expect(container.root).toBeInstanceOf(Group);
  } finally {
    container.dispose();
  }

  // `LightProbe` without `sh` is malformed: r187's loader throws on it too.
  expect(() =>
    parseThreeObject(saved({ uuid: "no-sh", type: "LightProbe" })),
  ).toThrow(RangeError);

  // A probe needs all 27 coefficients; 26 is short and 28 is not silently
  // truncated to the first nine bands.
  for (const length of [26, 28]) {
    const sh = Array.from({ length }, (_, i) => i / 10);
    expect(() =>
      parseThreeObject(
        saved({ uuid: "len-" + length, type: "LightProbe", sh }),
      ),
    ).toThrow(RangeError);
  }
  const exact = Array.from({ length: 27 }, (_, i) => i / 10);
  const { asset } = imported(
    document({
      uuid: "len-27",
      type: "LightProbe",
      sh: exact,
    }),
  );
  try {
    expect(asset.root.sh.toArray([])).toEqual(exact);
  } finally {
    asset.dispose();
  }
});

it("round-trips shadow radius, blurSamples and mapType on casters", () => {
  const mapType = 1009; // UnsignedByteType

  for (const [type, radius, blurSamples] of [
    ["PointLight", 4, 16],
    ["SpotLight", 2.5, 12],
    ["DirectionalLight", 3, 10],
  ]) {
    const json = reference(`${type} shadow`);
    expect(json.object.shadow).toMatchObject({ radius, blurSamples, mapType });

    const { asset, light } = imported(json);
    try {
      expect(light.shadow.radius).toBe(radius);
      expect(light.shadow.blurSamples).toBe(blurSamples);
      expect(light.shadow.mapType).toBe(mapType);

      const written = writeThreeObject(asset.root);
      expect(written.object.shadow.radius).toBe(radius);
      expect(written.object.shadow.blurSamples).toBe(blurSamples);
      expect(written.object.shadow.mapType).toBe(mapType);

      const { shadow } = readByThree(
        reference,
        `${type} shadow export`,
        written,
      );
      expect(shadow.radius).toBe(radius);
      expect(shadow.blurSamples).toBe(blurSamples);
      expect(shadow.mapType).toBe(mapType);
    } finally {
      asset.dispose();
    }
  }
});

it("refuses non-finite light values instead of writing JSON null", () => {
  const nonFinite = [
    [
      "range",
      () => {
        const light = new PointLight();
        light.range = Number.POSITIVE_INFINITY;
        return light;
      },
    ],
    [
      "intensity",
      () => {
        const light = new PointLight();
        light.intensity = Number.NaN;
        return light;
      },
    ],
    [
      "decay",
      () => {
        const light = new PointLight();
        light.decay = Number.NaN;
        return light;
      },
    ],
    [
      "colour",
      () => {
        const light = new PointLight();
        light.color[1] = Number.NaN;
        return light;
      },
    ],
    [
      "outer cone angle",
      () => {
        const light = new SpotLight();
        light.outerConeAngle = Number.POSITIVE_INFINITY;
        return light;
      },
    ],
    [
      "inner cone angle",
      () => {
        const light = new SpotLight();
        light.innerConeAngle = Number.NaN;
        return light;
      },
    ],
    [
      "width",
      () => {
        const light = new RectAreaLight();
        light.width = Number.POSITIVE_INFINITY;
        return light;
      },
    ],
    [
      "height",
      () => {
        const light = new RectAreaLight();
        light.height = Number.NaN;
        return light;
      },
    ],
    [
      "rect intensity",
      () => {
        const light = new RectAreaLight();
        light.intensity = Number.NaN;
        return light;
      },
    ],
    [
      "hemisphere intensity",
      () => {
        const light = new HemisphereLight();
        light.intensity = Number.NaN;
        return light;
      },
    ],
    [
      "ground colour",
      () => {
        const light = new HemisphereLight();
        light.groundColor[2] = Number.POSITIVE_INFINITY;
        return light;
      },
    ],
    [
      "directional intensity",
      () => {
        const light = new DirectionalLight();
        light.intensity = Number.POSITIVE_INFINITY;
        return light;
      },
    ],
    [
      "probe intensity",
      () => {
        const light = new LightProbe();
        light.intensity = Number.NaN;
        return light;
      },
    ],
    [
      "probe coefficients",
      () => {
        const light = new LightProbe();
        light.sh.coefficients[4].set(Number.NaN, 0, 0);
        return light;
      },
    ],
  ];
  for (const [field, make] of nonFinite)
    expect(() => writeThreeObject(make()), field).toThrow(RangeError);

  // A scene's authored ambient irradiance is the other light-facing export.
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const scene = new Scene();
    scene.ambientLight[0] = bad;
    expect(() => writeThreeObject(scene)).toThrow(RangeError);
  }
});

it("exports and reimports all 16 local matrix elements for matrix-owned lights", () => {
  const scene = new Scene();
  // A sheared, matrix-owned rect area light is the case a decompose/recompose
  // writer would silently straighten.
  const fixed = new RectAreaLight({
    color: [1, 1, 1],
    intensity: 1,
    width: 2,
    height: 4,
  });
  fixed.transform.matrixAutoUpdate = false;
  const authored = new Matrix4().set(
    1,
    0.5,
    0,
    3,
    0.25,
    1,
    0,
    -2,
    0,
    0,
    1,
    7,
    0,
    0,
    0,
    1,
  );
  fixed.transform.setLocalMatrix(authored);
  const point = new PointLight({
    color: [1, 0, 0],
    intensity: 1.5,
    range: 5,
    decay: 2,
  });
  point.transform.position.set(1, -2, 3.5);
  // A rotated emitter must still export a rotation-carrying matrix.
  point.transform.rotation.setFromAxisAngle(new Vector3(0, 1, 0), 0.6);
  scene.add(fixed, point);
  resolveWorldTransforms(scene);

  const written = writeThreeObject(scene);
  expect(written.object.children[0].matrixAutoUpdate).toBe(false);
  expect(written.object.children[0].matrix).toHaveLength(16);
  expect(written.object.children[1].matrix).toHaveLength(16);
  expect(written.object.children[0].matrix).toEqual(
    Array.from(authored.elements),
  );
  // The matrix carries the rotation, so an element outside the translation
  // column differs from the identity.
  expect(written.object.children[1].matrix[0]).toBeCloseTo(Math.cos(0.6), 12);

  const [outFixed, outPoint] = readByThree(
    reference,
    "matrix-owned export",
    written,
  );
  expect(outFixed.matrixAutoUpdate).toBe(false);
  for (let i = 0; i < 16; i++) {
    expect(outFixed.matrix[i]).toBeCloseTo(authored.elements[i], 12);
    expect(outPoint.matrix[i]).toBeCloseTo(
      point.transform.localMatrix.elements[i],
      12,
    );
  }
  expect(outFixed.width).toBe(2);
  expect(outFixed.height).toBe(4);

  // The same record survives the fourJS reader, matrix and extents included.
  const asset = parseThreeObject(written);
  try {
    const nativeFixed = asset.root.children[0];
    const nativePoint = asset.root.children[1];
    nativeFixed.transform.updateLocalMatrix();
    nativePoint.transform.updateLocalMatrix();
    expect(nativeFixed.transform.matrixAutoUpdate).toBe(false);
    for (let i = 0; i < 16; i++) {
      expect(nativeFixed.transform.localMatrix.elements[i]).toBeCloseTo(
        authored.elements[i],
        9,
      );
      expect(nativePoint.transform.localMatrix.elements[i]).toBeCloseTo(
        point.transform.localMatrix.elements[i],
        9,
      );
    }
    expect(nativeFixed.width).toBe(2);
    expect(nativeFixed.height).toBe(4);
    expect(nativeFixed.intensity).toBe(1);
    expect(nativePoint.range).toBe(5);
    expect(nativePoint.decay).toBe(2);
  } finally {
    asset.dispose();
  }
});

it("lets an authored matrix override the DEFAULT_UP seed in both matrix modes", () => {
  // r187's ObjectLoader seeds a light from its constructor (DEFAULT_UP) and
  // then applies the record's matrix: with `matrixAutoUpdate` left true the
  // decompose overwrites the seed, and with `matrixAutoUpdate: false` the seed
  // position survives beside the frozen matrix. The DEFAULT_UP fix must lose
  // to the matrix in the first mode and coexist with it in the second — an
  // authored identity matrix must not be "repaired" back to (0, 1, 0).
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1];
  for (const type of ["DirectionalLight", "SpotLight", "HemisphereLight"]) {
    for (const [label, matrix, frozen] of [
      ["identity-frozen", identity, true],
      ["moved-frozen", moved, true],
      ["identity-decomposed", identity, false],
      ["moved-decomposed", moved, false],
    ]) {
      const record = {
        uuid: `${type}-${label}`,
        type,
        matrix,
        ...(frozen ? { matrixAutoUpdate: false } : {}),
      };
      const json = saved(record);
      // r187's position for the light, and its direction or hemisphere axis
      const expected = reference(`${type} ${label}`);
      const { asset, light } = imported(json);
      try {
        expect(light).toBeDefined();
        expectClose(light.transform.position.toArray(), expected.position);
        if (type === "HemisphereLight")
          expectClose(light.getWorldUp(new Vector3()).toArray(), expected.ray);
        else
          expectClose(
            light.getWorldDirection(new Vector3()).toArray(),
            expected.ray,
          );

        const written = writeThreeObject(asset.root);
        const rewritten = readByThree(
          reference,
          `${type} ${label} export`,
          written,
        );
        expectClose(rewritten.position, expected.position);
        expectClose(rewritten.ray, expected.ray);
      } finally {
        asset.dispose();
      }
    }
  }
});

it("treats a dangling target uuid like r187's fresh origin target", () => {
  // A record whose `target` names a uuid that is not in the document must not
  // throw and must not invent a synthetic child: r187's bindLightTargets
  // substitutes a fresh Object3D at the world origin, and so must fourJS.
  for (const type of ["DirectionalLight", "SpotLight"]) {
    const json = saved({
      uuid: `dangling-${type}`,
      type,
      position: [3, 2, -1],
      target: "uuid-not-in-this-document",
    });
    const direction = reference(`dangling ${type}`);
    const { asset, light } = imported(json);
    try {
      expect(light).toBeDefined();
      expectClose(
        light.getWorldTargetPosition(new Vector3()).toArray(),
        [0, 0, 0],
      );
      expectClose(light.getWorldDirection(new Vector3()).toArray(), direction);

      const written = writeThreeObject(asset.root);
      expect(written.object.target).toBeUndefined();
      expect(written.object.children).toBeUndefined();
      const out = readByThree(reference, `dangling ${type} export`, written);
      expectClose(out.targetWorld, [0, 0, 0]);
      expectClose(out.direction, direction);
    } finally {
      asset.dispose();
    }
  }
});

it("resolves a target nested under a transformed parent and restores it on export", () => {
  // The target sits inside a rotated, scaled group, so its world position is
  // not its authored position; the light direction must use the world pose on
  // import, and the writer must restore one shared target object back under
  // its parent rather than flattening it.
  // An r187 scene, with the target's world position and the sun's direction
  const { json, ...expected } = reference("nested target");
  const sun = json.object.children[1];
  const asset = parseThreeObject(json);
  try {
    const nativeSun = asset.nodes.get(sun.uuid);
    expect(nativeSun).toBeDefined();
    expectClose(
      nativeSun.getWorldTargetPosition(new Vector3()).toArray(),
      expected.position,
    );
    expectClose(
      nativeSun.getWorldDirection(new Vector3()).toArray(),
      expected.direction,
    );

    const written = writeThreeObject(asset.root);
    const outSun = readByThree(reference, "nested target export", written);
    expect(outSun.targetInParent).toBe(true);
    expectClose(outSun.targetWorld, expected.position);
    expectClose(outSun.direction, expected.direction);
  } finally {
    asset.dispose();
  }
});

it("keeps r187 luminous power separate from intensity across the round trip", () => {
  // r187 derives power from intensity per family (point 4π, spot π, rect
  // width·height·π); a writer that confused the two scales would show up here
  // as a power that survives the round trip changed by the ratio between them.
  for (const name of ["point", "spot", "rect"]) {
    const expected = reference(`${name} power`);
    const { asset } = imported(expected.json);
    try {
      const written = writeThreeObject(asset.root);
      const rewritten = readByThree(reference, `${name} power export`, written);
      expect(rewritten.power).toBe(expected.power);
      expectSameIntensity(rewritten.intensity, expected.intensity);
    } finally {
      asset.dispose();
    }
  }

  // Authoring through the power setter reaches the record as an intensity, so
  // the reloaded light reports the same power again.
  const json = reference("point with power 40");
  const { asset } = imported(json);
  try {
    const written = writeThreeObject(asset.root);
    const rewritten = readByThree(reference, "power 40 export", written);
    expectSameIntensity(rewritten.intensity, json.object.intensity);
    expect(rewritten.power).toBeCloseTo(40, 9);
  } finally {
    asset.dispose();
  }
});

it("round-trips the directional and spot shadow fields r187 serializes", () => {
  // r187's LightShadow.toJSON writes bias, normalBias, intensity, mapSize and
  // the whole shadow camera; SpotLightShadow adds focus and aspect. r187 also
  // writes `radius`, `blurSamples` and `mapType`, which the fourJS shadow
  // model has no fields for — those are outside this file's comparisons.
  const sunJson = reference("sun shadow");
  const sunAsset = parseThreeObject(JSON.parse(JSON.stringify(sunJson)));
  try {
    const written = writeThreeObject(sunAsset.root);
    expect(written.object.shadow.bias).toBe(-0.0015);
    expect(written.object.shadow.normalBias).toBe(0.02);
    expect(written.object.shadow.intensity).toBe(0.8);
    expect(written.object.shadow.mapSize).toEqual([1024, 1024]);
    for (const [key, value] of [
      ["left", -7],
      ["right", 9],
      ["top", 6],
      ["bottom", -4],
      ["near", 0.7],
      ["far", 120],
      ["zoom", 1.5],
    ])
      expect(written.object.shadow.camera[key]).toBe(value);
    const rewritten = readByThree(reference, "sun shadow export", written);
    expect(rewritten.shadow.bias).toBe(-0.0015);
    expect(rewritten.shadow.normalBias).toBe(0.02);
    expect(rewritten.shadow.intensity).toBe(0.8);
    expect(rewritten.shadow.mapSize).toEqual([1024, 1024]);
    for (const [key, value] of [
      ["left", -7],
      ["right", 9],
      ["top", 6],
      ["bottom", -4],
      ["near", 0.7],
      ["far", 120],
      ["zoom", 1.5],
    ])
      expect(rewritten.shadow.camera[key]).toBe(value);
  } finally {
    sunAsset.dispose();
  }

  // The spot shadow's focus and aspect must land in their own slots (the
  // writer multiplies the square map tile aspect into `aspect`), and the
  // derived camera fov/far must survive into r187.
  const spotJson = reference("spot shadow");
  const spotAsset = parseThreeObject(JSON.parse(JSON.stringify(spotJson)));
  try {
    const written = writeThreeObject(spotAsset.root);
    expect(written.object.shadow.focus).toBe(2);
    expect(written.object.shadow.aspect).toBe(3);
    expect(written.object.shadow.bias).toBe(-0.002);
    expect(written.object.shadow.normalBias).toBe(0.05);
    expect(written.object.shadow.intensity).toBe(0.7);
    expect(written.object.shadow.camera.far).toBe(10);
    expect(written.object.shadow.camera.fov).toBeCloseTo(
      (0.6 * 360 * 2) / Math.PI,
      9,
    );
    const rewritten = readByThree(reference, "spot shadow export", written);
    expect(rewritten.shadow.focus).toBe(2);
    expect(rewritten.shadow.aspect).toBe(3);
    expect(rewritten.shadow.bias).toBe(-0.002);
    expect(rewritten.shadow.normalBias).toBe(0.05);
    expect(rewritten.shadow.intensity).toBe(0.7);
    expect(rewritten.shadow.camera.near).toBe(0.5);
    expect(rewritten.shadow.camera.far).toBe(10);
    expect(rewritten.shadow.camera.fov).toBeCloseTo(
      (0.6 * 360 * 2) / Math.PI,
      9,
    );
  } finally {
    spotAsset.dispose();
  }
});

it("refuses a finite intensity whose π rescale overflows into JSON null", () => {
  // The finite guards validate the native scalar *before* the Lambert rescale,
  // so a finite 1e308 intensity becomes Infinity through `* Math.PI` and
  // JSON.stringify then emits `"intensity": null` — the exact corruption the
  // guards exist to keep out of the document.
  for (const make of [
    () => {
      const light = new PointLight();
      light.intensity = 1e308;
      return light;
    },
    () => {
      const light = new SpotLight();
      light.intensity = 1e308;
      return light;
    },
    () => {
      const light = new HemisphereLight();
      light.intensity = 1e308;
      return light;
    },
  ])
    expect(() => writeThreeObject(make())).toThrow(RangeError);

  const scene = new Scene();
  scene.ambientLight[0] = 1e308;
  expect(() => writeThreeObject(scene)).toThrow(RangeError);
});

it("refuses a derived penumbra that overflows from finite cone angles", () => {
  // `penumbra = 1 − inner/outer` is not itself guarded: both cone angles can be
  // finite while their ratio is not representable, and the overflowed penumbra
  // would reach r187 as JSON null (reloading there as penumbra 0).
  const light = new SpotLight();
  light.innerConeAngle = 1e300;
  light.outerConeAngle = 1e-300;
  expect(() => writeThreeObject(light)).toThrow(RangeError);
});
