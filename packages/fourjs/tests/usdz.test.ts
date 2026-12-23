import { OrthographicCamera, PerspectiveCamera } from "@fourjs/scene";
import { expect, it } from "vitest";
import { boxGeometry, BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Group } from "@fourjs/scene";
import { Mesh } from "@fourjs/render";
import { exportMeshSceneUsdz } from "../src/usdz.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);
it("packages a mesh subtree and binds preview materials using distinct paths", () => {
  const root = new Group();
  const box = new Mesh(boxGeometry(), new StandardMaterial({ metalness: 0.7 }));
  box.name = "same/name";
  box.position.set(2, 3, 4);
  root.add(box);
  const flat = new Mesh(
    new BufferGeometry({
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      colors: Float32Array.of(1, 0, 0, 1, 0, 0.25, 0, 0.5, 0, 0, 0.75, 0),
    }),
    new UnlitMaterial({ color: [1, 0, 0, 1] }),
  );
  flat.name = box.name;
  flat.visible = false;
  root.add(flat);
  const bytes = exportMeshSceneUsdz(root),
    v = new DataView(bytes.buffer);
  expect(v.getUint32(0, true)).toBe(0x04034b50);
  const offset = 30 + v.getUint16(26, true) + v.getUint16(28, true),
    length = v.getUint32(18, true);
  expect(offset % 64).toBe(0);
  const text = new TextDecoder().decode(
    bytes.subarray(offset, offset + length),
  );
  expect(text).toContain(
    "outputs:surface.connect = </Scene/N0_/N1_same_name/Material/Shader.outputs:surface>",
  );
  expect(text).toContain(
    "rel material:binding = </Scene/N0_/N2_same_name/Material>",
  );
  expect(text).toContain("(2, 3, 4, 1)");
  expect(text).toContain('visibility = "invisible"');
  expect(text).toContain("inputs:emissiveColor = (1, 0, 0)");
  expect(text).toContain(
    'primvars:displayColor = [(1, 0, 0), (0, 0.25, 0), (0, 0, 0.75)] (interpolation = "vertex")',
  );
  expect(text).toContain(
    'primvars:displayOpacity = [1, 0.5, 0] (interpolation = "vertex")',
  );
  expect(text).toContain("faceVertexIndices = [0,1,2]");
  expect(v.getUint32(offset + length, true)).toBe(0x02014b50);
  expect(v.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
});
it("rejects disposed mesh inputs", () => {
  const g = boxGeometry(),
    m = new Mesh(g, new StandardMaterial());
  g.dispose();
  expect(() => exportMeshSceneUsdz(m)).toThrow();
});

it("writes optional horizontal and vertical Quick Look anchoring on the default prim", () => {
  const stage = (options?: Parameters<typeof exportMeshSceneUsdz>[1]) => {
    const bytes = exportMeshSceneUsdz(new Group(), options);
    const v = new DataView(bytes.buffer),
      offset = 30 + v.getUint16(26, true) + v.getUint16(28, true);
    return new TextDecoder().decode(
      bytes.subarray(offset, offset + v.getUint32(18, true)),
    );
  };
  expect(stage()).not.toContain("preliminary:anchoring");
  expect(stage({ anchoring: { type: "plane" } })).toContain(
    'token preliminary:planeAnchoring:alignment = "horizontal"',
  );
  expect(
    stage({ anchoring: { type: "plane", alignment: "vertical" } }),
  ).toContain(
    'def Xform "Scene"\n{\ntoken preliminary:anchoring:type = "plane"\ntoken preliminary:planeAnchoring:alignment = "vertical"',
  );
  expect(() => stage({ anchoring: { type: 'plane"\n}' } })).toThrow("token");
});

it("exports shifted perspective and asymmetric orthographic lenses as USD cameras", () => {
  const root = new Group();
  const perspective = new PerspectiveCamera({
    aspect: 2,
    fieldOfView: Math.PI / 2,
    near: 1,
    far: Infinity,
  });
  perspective.name = "perspective";
  perspective.filmOffset = 7;
  perspective.updateProjectionMatrix();
  root.add(perspective);
  const ortho = new OrthographicCamera({
    left: 1,
    right: 5,
    bottom: -1,
    top: 5,
    near: 0.1,
    far: 25,
  });
  ortho.name = "ortho";
  root.add(ortho);
  const bytes = exportMeshSceneUsdz(root),
    v = new DataView(bytes.buffer),
    off = 30 + v.getUint16(26, true) + v.getUint16(28, true);
  const stage = new TextDecoder().decode(
    bytes.subarray(off, off + v.getUint32(18, true)),
  );
  expect(stage).toContain('def Camera "N1_perspective"');
  expect(stage).toContain("float2 clippingRange = (1, inf)");
  expect(stage).toContain('def Camera "N2_ortho"');
  const camera = stage.split('def Camera "N2_ortho"')[1];
  for (const field of [
    "horizontalAperture = 40",
    "verticalAperture = 60",
    "horizontalApertureOffset = 30",
    "verticalApertureOffset = 20",
  ])
    expect(camera).toContain(field);
});

it("matches r187 USDZ subtree inclusion for hidden parents and roots", () => {
  const native = new Group();
  native.name = "TestRoot";
  const hidden = new Group(),
    leaf = new Group(),
    nested = new Group();
  hidden.name = "HiddenBranch";
  hidden.visible = false;
  leaf.name = "VisibleLeaf";
  nested.name = "NestedLeaf";
  hidden.add(nested);
  native.add(hidden, leaf);
  const text = (bytes: Uint8Array<ArrayBuffer>) => {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const offset = 30 + v.getUint16(26, true) + v.getUint16(28, true);
    return new TextDecoder().decode(
      bytes.subarray(offset, offset + v.getUint32(18, true)),
    );
  };
  for (const visible of [true, false]) {
    native.visible = visible;
    for (const onlyVisible of [true, false]) {
      const actual = text(exportMeshSceneUsdz(native, { onlyVisible }));
      const names = ["TestRoot", "HiddenBranch", "VisibleLeaf", "NestedLeaf"];
      expect(names.filter((name) => actual.includes(name))).toEqual(
        reference(`visible ${visible}, onlyVisible ${onlyVisible}`),
      );
      expect(actual.includes("VisibleLeaf")).toBe(visible || !onlyVisible);
    }
  }
});
