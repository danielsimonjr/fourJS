import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test, expect } from "@playwright/test";
import { resolveWorldTransforms } from "@fourjs/scene";
import type { Line, Object3D } from "three";
import { createRhinoLoader } from "../../packages/assets/src/rhino.js";
import { rhinoSceneFixture } from "../../packages/assets/tests/rhino-scene-fixture.js";
import { instantiateRhino } from "../../packages/fourjs/src/rhino.js";

test("matches r187 world-space curve segments and both Rhino block placements", async ({
  page,
}) => {
  const { codec, bytes } = await rhinoSceneFixture();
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
  const reference = await page.evaluate(
    async (data) => {
      const modulePath = "/3DMLoader.js";
      const { Rhino3dmLoader } = (await import(
        modulePath
      )) as typeof import("three/examples/jsm/loaders/3DMLoader.js");
      const loader = new Rhino3dmLoader()
        .setLibraryPath("/codec/")
        .setWorkerLimit(1);
      try {
        const scene = await new Promise<Object3D>((ok, fail) =>
          loader.parse(Uint8Array.from(data).buffer, ok, fail),
        );
        scene.updateMatrixWorld(true);
        const result: Record<string, number[]> = {};
        scene.traverse((obj) => {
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
        return result;
      } finally {
        loader.dispose();
      }
    },
    Array.from(new Uint8Array(bytes)),
  );
  const instance = instantiateRhino(createRhinoLoader(codec).parse(bytes));
  try {
    resolveWorldTransforms(instance.scene);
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
    expect(Object.keys(native).sort()).toEqual(Object.keys(reference).sort());
    expect(
      Object.fromEntries(
        Object.entries(reference).map(([name, coords]) => [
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
    for (const [name, values] of Object.entries(reference)) {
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
