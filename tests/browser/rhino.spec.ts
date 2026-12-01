import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { resolveWorldTransforms } from "@fourjs/scene";
import type { Line, Light, Mesh, RectAreaLight, SpotLight } from "three";
import { createRhinoLoader } from "../../packages/assets/src/rhino.js";
import {
  initRhino,
  rhinoSceneFixture,
} from "../../packages/assets/tests/rhino-scene-fixture.js";
import { instantiateRhino } from "../../packages/fourjs/src/rhino.js";

async function serveRhinoReference(page: Page, bytes: ArrayBuffer) {
  const modules = createRequire(import.meta.url),
    build = dirname(modules.resolve("three"));
  const codecPath = dirname(
    createRequire(
      new URL("../../packages/assets/package.json", import.meta.url),
    ).resolve("rhino3dm"),
  );
  const files = new Map([
    [
      "/3DMLoader.js",
      modules.resolve("three/examples/jsm/loaders/3DMLoader.js"),
    ],
    [
      "/loaders/EXRLoader.js",
      modules.resolve("three/examples/jsm/loaders/EXRLoader.js"),
    ],
    [
      "/libs/fflate.module.js",
      modules.resolve("three/examples/jsm/libs/fflate.module.js"),
    ],
    ["/three.module.js", join(build, "three.module.js")],
    ["/three.core.js", join(build, "three.core.js")],
    ["/codec/rhino3dm.js", join(codecPath, "rhino3dm.js")],
    ["/codec/rhino3dm.wasm", join(codecPath, "rhino3dm.wasm")],
  ]);
  await page.route("http://rhino.test/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/")
      return route.fulfill({
        contentType: "text/html",
        body: '<script type="importmap">{"imports":{"three":"/three.module.js"}}</script>',
      });
    if (path === "/model.3dm")
      return route.fulfill({
        contentType: "application/octet-stream",
        body: Buffer.from(bytes),
      });
    const file = files.get(path);
    return file
      ? route.fulfill({
          path: file,
          contentType: path.endsWith(".wasm")
            ? "application/wasm"
            : "text/javascript",
        })
      : route.fulfill({ status: 404 });
  });
  await page.goto("http://rhino.test/");
}

test("matches r187 Rhino curve segments, block placements and world lights", async ({
  page,
}) => {
  const { codec, bytes } = await rhinoSceneFixture(undefined, true);
  await serveRhinoReference(page, bytes);
  const reference = await page.evaluate(async () => {
    const modulePath = "/3DMLoader.js";
    const { Rhino3dmLoader } = (await import(
      modulePath
    )) as typeof import("three/examples/jsm/loaders/3DMLoader.js");
    const loader = new Rhino3dmLoader()
      .setLibraryPath("/codec/")
      .setWorkerLimit(1);
    try {
      const scene = await loader.loadAsync("/model.3dm");
      scene.updateMatrixWorld(true);
      const result: Record<string, number[]> = {};
      const lights: Record<string, number[]> = {};
      scene.traverse((obj) => {
        const light = obj as Light;
        if (light.isLight) {
          const area = light as RectAreaLight;
          const spot = light as SpotLight;
          lights[light.type] = [
            ...light.position.toArray(),
            ...light.color.toArray(),
            light.intensity,
            ...(area.isRectAreaLight
              ? [area.width, area.height]
              : [+light.castShadow]),
            ...(spot.isSpotLight ? [spot.angle] : []),
            ...(spot.target
              ? spot.target.position
                  .clone()
                  .sub(light.position)
                  .normalize()
                  .toArray()
              : []),
          ];
        }
        const line = obj as Line;
        if (!line.isLine) return;
        const pos = line.geometry.getAttribute("position"),
          mat = line.matrixWorld.elements;
        const points = (result[line.name] ??= []);
        let last: number[] | undefined;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i),
            y = pos.getY(i),
            z = pos.getZ(i);
          const v = [0, 1, 2].map(
            (axis) =>
              mat[axis] * x +
              mat[4 + axis] * y +
              mat[8 + axis] * z +
              mat[12 + axis],
          );
          if (last && last.some((value, j) => value !== v[j]))
            points.push(...last, ...v);
          last = v;
        }
      });
      return { segments: result, lights };
    } finally {
      loader.dispose();
    }
  });
  const instance = instantiateRhino(createRhinoLoader(codec).parse(bytes));
  try {
    resolveWorldTransforms(instance.scene);
    expect(Object.keys(reference.lights).sort()).toEqual([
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
      expect(values).toHaveLength(reference.lights[name].length);
      values.forEach((v, i) =>
        expect(v, name + " component " + i).toBeCloseTo(
          reference.lights[name][i],
          6,
        ),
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
    expect(Object.keys(native).sort()).toEqual(
      Object.keys(reference.segments).sort(),
    );
    expect(
      Object.fromEntries(
        Object.entries(reference.segments).map(([name, coords]) => [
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
    for (const [name, values] of Object.entries(reference.segments)) {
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

test("matches r187 Rhino creased SubD display vertices, normals and triangle indices at three levels", async ({
  page,
}) => {
  const bytes = Uint8Array.from(
    readFileSync(
      new URL(
        "../../packages/assets/tests/fixtures/rhino/subd_creases.3dm",
        import.meta.url,
      ),
    ),
  ).buffer;
  const codec = await initRhino();
  await serveRhinoReference(page, bytes);
  for (const level of [0, 1, 3]) {
    const expected = await page.evaluate(async (level) => {
      const path = "/3DMLoader.js";
      const { Rhino3dmLoader } = (await import(
        path
      )) as typeof import("three/examples/jsm/loaders/3DMLoader.js");
      const loader = new Rhino3dmLoader()
        .setLibraryPath("/codec/")
        .setWorkerLimit(1);
      loader.setSubdivisionLevel(level);
      try {
        const scene = await loader.loadAsync("/model.3dm");
        const mesh = scene.getObjectByProperty("isMesh", true) as Mesh;
        return {
          positions: Array.from(mesh.geometry.getAttribute("position").array),
          normals: Array.from(mesh.geometry.getAttribute("normal").array),
          indices: Array.from(mesh.geometry.index!.array),
        };
      } finally {
        loader.dispose();
      }
    }, level);
    const app = instantiateRhino(
      createRhinoLoader(
        codec,
        level === 3 ? {} : { subdivisionLevel: level },
      ).parse(bytes),
    );
    try {
      expect(app.meshes).toHaveLength(1);
      const g = app.meshes[0].geometry;
      expect(expected.indices.length).toBe(36 * 4 ** level);
      expect(Array.from(g.indices!)).toEqual(expected.indices);
      expect(Array.from(g.positions)).toEqual(expected.positions);
      expect(Array.from(g.normals!)).toEqual(expected.normals);
    } finally {
      app.dispose();
    }
  }
});
