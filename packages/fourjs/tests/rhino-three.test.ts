import { createRhinoLoader } from "@fourjs/assets";
import { resolveWorldTransforms } from "@fourjs/scene";
import { expect, it as test } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { rhinoFixture } from "../../assets/tests/rhino-fixture.js";
import { instantiateRhino } from "../src/rhino.js";

/** Scenes that the Three.js r187 3DMLoader built from the same files. */
const reference = recorded(import.meta.url);

test("matches r187 Rhino curve segments, block placements and world lights", () => {
  const { lights, segments } = reference("scene") as {
    lights: Record<string, number[]>;
    segments: Record<string, Float64Array>;
  };
  const instance = instantiateRhino(
    createRhinoLoader().parse(rhinoFixture("scene_lights")),
  );
  try {
    resolveWorldTransforms(instance.scene);
    expect(Object.keys(lights).sort()).toEqual([
      "DirectionalLight",
      "PointLight",
      "RectAreaLight",
      "SpotLight",
    ]);
    expect(instance.lights).toHaveLength(4);
    for (const light of instance.lights) {
      const name = light.constructor.name;
      const values = [
        ...light.transform.worldMatrix.elements.slice(12, 15),
        ...light.color,
        light.intensity,
        ...("width" in light
          ? [light.width, light.height]
          : [+light.castShadow]),
        ...("outerConeAngle" in light ? [light.outerConeAngle] : []),
        ...("outerConeAngle" in light || "isDirectionalLight" in light
          ? Array.from(
              light.transform.worldMatrix.elements.slice(8, 11),
              (v) => -v,
            )
          : []),
      ];
      expect(values).toHaveLength(lights[name].length);
      values.forEach((v, i) =>
        expect(v, name + " component " + i).toBeCloseTo(lights[name][i], 6),
      );
    }
    const native: Record<string, number[]> = {};
    for (const mesh of instance.meshes) {
      const g = mesh.geometry,
        mat = mesh.transform.worldMatrix.elements,
        p = g.positions;
      const points = (native[mesh.name] ??= []);
      for (const i of g.indices!) {
        const x = p[3 * i],
          y = p[3 * i + 1],
          z = p[3 * i + 2];
        for (let axis = 0; axis < 3; axis++)
          points.push(
            mat[axis] * x +
              mat[4 + axis] * y +
              mat[8 + axis] * z +
              mat[12 + axis],
          );
      }
    }
    expect(Object.keys(native).sort()).toEqual(Object.keys(segments).sort());
    expect(
      Object.fromEntries(
        Object.entries(segments).map(([name, coords]) => [
          name,
          coords.length / 6,
        ]),
      ),
    ).toEqual({
      Segment: 1,
      Polyline: 3,
      Arc: 35,
      Spline: 99,
      "Degree-one spline": 3,
      Composite: 36,
      "Block diagonal": 2,
    });
    for (const [name, values] of Object.entries(segments)) {
      expect(native[name]).toHaveLength(values.length);
      for (let i = 0; i < values.length; i++)
        expect(native[name][i], name + " coordinate " + i).toBeCloseTo(
          values[i],
          5,
        );
    }
  } finally {
    instance.dispose();
  }
});

test("matches r187 Rhino creased SubD display vertices, normals and triangle indices at three levels", () => {
  for (const level of [0, 1, 3]) {
    const expected = reference(`subd level ${level}`) as {
      positions: Float32Array;
      normals: Float32Array;
      indices: Uint32Array;
    };
    const app = instantiateRhino(
      createRhinoLoader(level === 3 ? {} : { subdivisionLevel: level }).parse(
        rhinoFixture("subd_creases"),
      ),
    );
    try {
      expect(app.meshes).toHaveLength(1);
      const g = app.meshes[0].geometry;
      expect(expected.indices.length).toBe(36 * 4 ** level);
      expect(g.indices).toEqual(expected.indices);
      expect(g.positions).toEqual(expected.positions);
      expect(g.normals).toEqual(expected.normals);
    } finally {
      app.dispose();
    }
  }
});
