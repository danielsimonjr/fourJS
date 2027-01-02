import { describe, expect, it } from "vitest";
import { templates } from "../../examples/editor/templates.js";
import { modifyGeometry } from "../../examples/editor/geometry-modifiers.js";
import { load, save } from "../../examples/editor/project.js";
import {
  geometryFields,
  primitiveGeometry,
  validateGeometry,
} from "../../examples/editor/primitives.js";
import {
  primitives,
  type Item,
  type Kind,
} from "../../examples/editor/types.js";

function object(kind: Kind, geometry: Item["geometry"] = {}): Item {
  return {
    kind,
    geometry,
    id: "shape",
    name: kind,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: "#8054e8",
    roughness: 0.5,
    metalness: 0,
    visible: true,
  };
}

function shape(kind: Kind, geometry: Item["geometry"] = {}) {
  return primitiveGeometry(object(kind, geometry));
}

describe("Editor geometry", () => {
  it.each(primitives)(
    "builds %s with lit vertices from the inspector defaults",
    (kind) => {
      const fields = geometryFields(kind);
      const defaults = Object.fromEntries(
        fields.map((f) => [f.key, f.defaultValue]),
      );
      expect(Object.keys(defaults).length).toBe(fields.length);
      validateGeometry(kind, defaults);
      const g = shape(kind, defaults)!;
      try {
        expect(g.vertexCount).toBeGreaterThan(2);
        expect(g.positions.every(Number.isFinite)).toBe(true);
        expect(g.normals?.length).toBe(g.positions.length);
        expect(g.normals?.every(Number.isFinite)).toBe(true);
        expect(g.indices?.every((i) => i < g.vertexCount) ?? true).toBe(true);
      } finally {
        g.dispose();
      }
    },
  );
  it("centers real extruded, beveled lettering with holes", () => {
    const g = shape("Text", {
      text: "Bébé 04",
      depth: 0.25,
      bevelEnabled: true,
      bevelThickness: 0.02,
    })!;
    try {
      const { center, min, max } = g.computeBounds();
      expect(center.length()).toBeLessThan(0.00001);
      expect(max.z - min.z).toBeCloseTo(0.29);
      expect(g.vertexCount).toBeGreaterThan(300);
    } finally {
      g.dispose();
    }
  });
  it("interprets angular controls in degrees and applies subdivisions", () => {
    const g = shape("Circle", { thetaLength: 90, segments: 8 })!;
    try {
      expect(g.drawCount).toBe(24);
      expect(g.computeBounds().min.length()).toBeLessThan(0.00001);
    } finally {
      g.dispose();
    }
  });
  it("rejects invalid sizes, profiles and excessive text before a project can replace the scene", () => {
    expect(() =>
      validateGeometry("Ring", { innerRadius: 0.8, outerRadius: 0.8 }),
    ).toThrow();
    expect(() =>
      validateGeometry("Cylinder", { radiusTop: 0, radiusBottom: 0 }),
    ).toThrow();
    expect(() => validateGeometry("Box", { width: NaN })).toThrow();
    expect(() => validateGeometry("Sphere", { widthSegments: 1e9 })).toThrow();
    expect(() => validateGeometry("Sphere", { heightSegments: 2.5 })).toThrow();
    expect(() => validateGeometry("Lathe", { point1Y: 10 })).toThrow();
    expect(() => validateGeometry("Tube", { curveType: "unknown" })).toThrow();
    expect(() => validateGeometry("Text", { text: "a".repeat(33) })).toThrow();
    expect(() =>
      validateGeometry("Text", { text: "@".repeat(32), bevelEnabled: true }),
    ).toThrow();
    expect(() => validateGeometry("Group", { radius: 1 })).toThrow();
  });
});

describe("Editor mesh tools", () => {
  it("bakes the local orientation and round-trips generated tangents and normals", () => {
    const plane = object("Plane", { width: 4, height: 6 });
    const mesh = modifyGeometry(plane, "Convert to mesh");
    expect(mesh.kind).toBe("Mesh");
    expect(
      mesh.mesh!.positions.every((v, i) => i % 3 !== 1 || Math.abs(v) < 1e-6),
    ).toBe(true);
    const normals = modifyGeometry(mesh, "Compute vertex normals");
    const tangent = modifyGeometry(normals, "Compute vertex tangents");
    expect(tangent.mesh!.tangents).toHaveLength(16);
    expect(tangent.mesh!.tangents![0]).toBeCloseTo(1);
    expect(tangent.mesh!.normals![1]).toBeCloseTo(1);
    const result = load(save({ name: "Plane", items: [tangent] }));
    expect(result.items[0].mesh).toEqual(tangent.mesh);
    expect(plane.geometry).toEqual({ width: 4, height: 6 });
    expect(mesh.mesh!.tangents).toBeUndefined();
  });
  it("preserves attributes while unrolling, welding and smoothing a mesh", () => {
    const box = modifyGeometry(object("Box"), "Convert to mesh");
    const expanded = modifyGeometry(box, "Unroll vertices");
    expect(expanded.mesh!.indices).toBeUndefined();
    expect(expanded.mesh!.positions).toHaveLength(36 * 3);
    expect(expanded.mesh!.uvs).toHaveLength(36 * 2);
    const merged = modifyGeometry(expanded, "Merge vertices");
    expect(merged.mesh!.positions).toHaveLength(24 * 3);
    const smooth = modifyGeometry(merged, "Creased normals", 120);
    expect(smooth.mesh!.normals).toHaveLength(36 * 3);
    expect(smooth.mesh!.normals!.some((n) => n > 0 && n < 1)).toBe(true);
    const atlas = modifyGeometry(smooth, "Unwrap UVs");
    expect(atlas.mesh!.uvs!.every((v) => v >= 0 && v <= 1)).toBe(true);
  });
  it("unwraps a distinct UV1 atlas and retains both sets in topology edits and projects", () => {
    const original = modifyGeometry(object("Box"), "Convert to mesh");
    const atlas = modifyGeometry(original, "Unwrap UV1");
    expect(original.mesh!.uvs1).toBeUndefined();
    expect(atlas.mesh!.uvs1).toHaveLength(atlas.mesh!.uvs!.length);
    expect(atlas.mesh!.uvs1).not.toEqual(atlas.mesh!.uvs);
    expect(atlas.mesh!.uvs1!.every((v) => v >= 0 && v <= 1)).toBe(true);
    const expanded = modifyGeometry(atlas, "Unroll vertices");
    expect(expanded.mesh!.uvs1).toHaveLength(36 * 2);
    const merged = modifyGeometry(expanded, "Merge vertices");
    const mesh = modifyGeometry(merged, "Center geometry");
    expect(mesh.mesh!.uvs1).toEqual(merged.mesh!.uvs1);
    mesh.texture = "data:image/png;base64,AAAA";
    mesh.surface = {
      sampling: {
        texture: {
          channel: 1,
          repeatU: -1,
          offsetU: 1,
          minFilter: "nearest-mipmap-nearest",
          wrapS: "mirrored-repeat",
        },
      },
    };
    const read = () => load(save({ name: "Atlas", items: [mesh] }));
    expect(read().items[0]).toMatchObject({
      mesh: mesh.mesh,
      surface: mesh.surface,
    });
    mesh.mesh!.uvs1!.pop();
    expect(read).toThrow();
    delete mesh.mesh!.uvs1;
    expect(read).toThrow(/UV1/);
    mesh.surface.sampling!.texture!.channel = 0;
    expect(read().items[0].mesh).toEqual(mesh.mesh);
  });

  it("remaps skin weights when a mesh gains vertices", () => {
    const mesh = modifyGeometry(object("Plane"), "Convert to mesh");
    const bone = { ...object("Group"), id: "root", bone: true };
    mesh.mesh!.skin = {
      bones: [bone.id],
      inverseBindMatrices: Array.from({ length: 16 }, (_, i) =>
        i % 5 === 0 ? 1 : 0,
      ),
      joints: Array.from({ length: 16 }, () => 0),
      weights: Array.from({ length: 16 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
    };
    const result = modifyGeometry(mesh, "Unroll vertices");
    expect(result.mesh!.skin!.weights).toHaveLength(6 * 4);
    expect(result.mesh!.skin!.weights.filter(Boolean)).toHaveLength(6);
    const doc = load(save({ name: "Scene", items: [bone, result] }));
    expect(doc.items[1].mesh!.skin).toEqual(result.mesh!.skin);
  });
  it("centers and tessellates a triangle and simplifies a grid", () => {
    const tri = {
      ...object("Mesh"),
      mesh: { positions: [0, 0, 0, 0, 2, 0, 2, 0, 0] },
    };
    const centered = modifyGeometry(tri, "Center geometry");
    expect(centered.mesh!.positions).toEqual([-1, -1, 0, -1, 1, 0, 1, -1, 0]);
    const split = modifyGeometry(tri, "Tessellate", 1);
    expect(split.mesh!.positions.length).toBeGreaterThan(9);
    expect(() => modifyGeometry(tri, "Compute vertex tangents")).toThrow();
    const grid = modifyGeometry(
      object("Plane", { widthSegments: 8, heightSegments: 8 }),
      "Convert to mesh",
    );
    const reduced = modifyGeometry(grid, "Simplify", 92);
    expect(reduced.mesh!.indices!.length).toBeLessThan(
      grid.mesh!.indices!.length,
    );
    expect(reduced.mesh!.indices!.length).toBeGreaterThanOrEqual(92 * 3);
  });
});

describe("Editor example projects", () => {
  it.each(templates)(
    "round-trips %s through the project validator",
    (_name, make) => {
      const example = make();
      const result = load(save(example));
      expect(result.items).toHaveLength(example.items.length);
      expect(new Set(result.items.map((item) => item.id)).size).toBe(
        example.items.length,
      );
      expect(result.name).toBe(example.name);
    },
  );
});
