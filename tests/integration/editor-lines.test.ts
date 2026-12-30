import { describe, expect, it } from "vitest";
import { SceneEditorSession } from "fourJS/ui/editor";
import { Mesh } from "fourJS/render";
import {
  lineDisplay,
  lineWarning,
} from "../../examples/editor/line-display.js";
import { importModels, exportModel } from "../../examples/editor/formats.js";
import {
  buildImportedMesh,
  meshBuffers,
} from "../../examples/editor/imported-mesh.js";
import { readMaterial } from "../../examples/editor/material-options.js";
import { object, load, save } from "../../examples/editor/project.js";
import type { Item, MeshData } from "../../examples/editor/types.js";

const dashed = {
  lineStyle: "dashed",
  dashSize: 1,
  gapSize: 1,
  dashScale: 1,
} as const;
function sample(): MeshData {
  return {
    mode: "lines",
    positions: [4, 0, 0, 0, 0, 0],
    colors: [0, 0, 1, 1, 0, 0],
    indices: [1, 0],
  };
}

describe("editable imported line styles", () => {
  it("interpolates indexed vertex colors and restores the exact source on switching to basic", () => {
    const original = sample();
    const source = meshBuffers(original);
    const display = lineDisplay(source);
    try {
      display.update(dashed);
      const first = display.geometry;
      expect(first.mode).toBe("lines");
      expect(first.positions).toEqual(
        Float32Array.of(0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0),
      );
      expect(first.colors).toEqual(
        Float32Array.of(
          1,
          0,
          0,
          1,
          0.75,
          0,
          0.25,
          1,
          0.5,
          0,
          0.5,
          1,
          0.25,
          0,
          0.75,
          1,
        ),
      );
      display.update({ ...dashed, vertexColors: false });
      expect(display.geometry).toBe(first);
      display.update({ ...dashed, dashScale: 2 });
      expect(display.geometry.vertexCount).toBe(8);
      display.update({ ...dashed, lineStyle: "basic" });
      expect(display.geometry).toBe(source);
      expect(Array.from(source.indices!)).toEqual(original.indices);
      expect(Array.from(source.positions)).toEqual(original.positions);
      expect(original).toEqual(sample());
    } finally {
      display.dispose();
      source.dispose();
    }
  });

  it("carries phase over separate pairs and skips zero-length input", () => {
    const source = meshBuffers({
      mode: "lines",
      positions: [0, 0, 0, 1, 0, 0, 4, 0, 0, 4, 0, 0, 5, 1, 0, 5, 4, 0],
    });
    const display = lineDisplay(source);
    try {
      display.update(dashed);
      expect(display.geometry.positions).toEqual(
        Float32Array.of(0, 0, 0, 1, 0, 0, 5, 2, 0, 5, 3, 0),
      );
      display.update({ ...dashed, gapSize: 0 });
      expect(display.geometry).toBe(source);
    } finally {
      display.dispose();
      source.dispose();
    }
  });

  it("avoids unbounded subdivision and keeps a solid preview when budgets are exceeded", () => {
    const tiny = {
      ...dashed,
      dashSize: 0.0001,
      gapSize: 0.0001,
      dashScale: 10000,
    };
    const source = meshBuffers(sample());
    const display = lineDisplay(source);
    try {
      expect(lineWarning(source, tiny)).toMatch(/Too many dashes/);
      display.update(tiny);
      expect(display.geometry).toBe(source);
      expect(
        lineWarning(
          { positions: [], indices: new Uint32Array(65_538) },
          dashed,
        ),
      ).toMatch(/segments/);
      expect(lineWarning({ ...sample(), skin: {} }, dashed)).toMatch(/Skinned/);
    } finally {
      display.dispose();
      source.dispose();
    }
  });

  it("keeps line settings, color and original vertices through history and project JSON", () => {
    const item = object("Mesh", [0, 0, 0], "#779933");
    item.mesh = sample();
    const session = new SceneEditorSession<Item>({
      name: "Lines",
      items: [item],
    });
    try {
      session.update({ ...item, surface: dashed });
      session.update({ ...item, surface: { ...dashed, lineStyle: "basic" } });
      session.undo();
      const persisted = load(
        save({ name: session.name, items: [...session.items] }),
      ).items[0];
      expect(persisted.surface).toEqual(dashed);
      expect(persisted.mesh).toEqual(item.mesh);
      expect(persisted.color).toBe(item.color);
      session.redo();
      expect(session.selected?.surface).toEqual({
        ...dashed,
        lineStyle: "basic",
      });
    } finally {
      session.dispose();
    }
  });

  it.each([
    { lineStyle: "invalid" },
    { dashSize: 0 },
    { gapSize: -1 },
    { dashScale: Infinity },
    { dashScale: 0 },
  ])("validates %o", (surface) => {
    expect(() => readMaterial({ surface })).toThrow(/material/);
  });

  it("writes a Three line distance stream without baking dashes into the imported object", async () => {
    const item = object("Mesh", [0, 0, 0], "#ff0000");
    item.mesh = sample();
    item.surface = { ...dashed, dashSize: 0.5, dashScale: 2 };
    const root = buildImportedMesh(item);
    root.metadata.editorId = item.id;
    const mesh = root.children[0];
    if (!(mesh instanceof Mesh)) throw Error("Expected a line mesh.");
    const source = mesh.bindGeometry;
    try {
      const file = exportModel(root, "json", [item]);
      expect(mesh.bindGeometry).toBe(source);
      expect(source.getAttribute("lineDistance")).toBeUndefined();
      const data = JSON.parse(await file.text());
      expect(data.materials[0]).toMatchObject({
        type: "LineDashedMaterial",
        dashSize: 0.5,
        gapSize: 1,
        scale: 2,
        color: 0xff0000,
      });
      expect(data.geometries[0].data.attributes.lineDistance.array).toEqual([
        0, 4,
      ]);
      const imported = await importModels([new File([file], "lines.json")]);
      const line = imported.find((entry) => entry.mesh?.mode === "lines");
      expect(line?.mesh?.positions).toEqual([0, 0, 0, 4, 0, 0]);
      expect(line?.surface).toMatchObject(item.surface);
      expect(line?.color).toBe("#ff0000");
      item.surface = { ...item.surface, lineStyle: "basic" };
      const basic = JSON.parse(await exportModel(root, "json", [item]).text());
      expect(basic.materials[0].type).toBe("LineBasicMaterial");
      expect(basic.geometries[0].data.index.array).toEqual(sample().indices);
    } finally {
      source.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
  });
});
