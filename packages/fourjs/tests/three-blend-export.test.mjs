import { expect, it } from "vitest";
import { customBlending, NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { parseThreeObject, writeThreeObject } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

/** Blending constants from three r187. */
const R187 = {
  NormalBlending: 1,
  SubtractiveBlending: 3,
  MultiplyBlending: 4,
  CustomBlending: 5,
  AddEquation: 100,
  ReverseSubtractEquation: 102,
  ZeroFactor: 200,
  OneFactor: 201,
  SrcAlphaFactor: 204,
};
const fields = [
  "blending",
  "premultipliedAlpha",
  "blendEquation",
  "blendSrc",
  "blendDst",
  "blendEquationAlpha",
  "blendSrcAlpha",
  "blendDstAlpha",
  "blendAlpha",
  "transparent",
  "opacity",
  "blendColor",
];

/** Import the recorded r187 mesh `name`, then export its material and read it with r187. */
function imported(name) {
  const source = reference(name);
  const asset = parseThreeObject(source.document);
  const { material, nodeUniforms } = asset.materials.get(source.material);
  const written = () =>
    JSON.parse(JSON.stringify(writeThreeObject(asset.root)));
  return {
    source,
    material,
    nodeUniforms,
    written,
    read(step) {
      const document = written();
      return readByThree(reference, `${name}: ${step}`, document.materials[0]);
    },
    dispose() {
      asset.dispose();
    },
  };
}

it.each(["MeshBasicMaterial", "MeshStandardMaterial", "MeshPhysicalMaterial"])(
  "round trips %s blend state through ObjectLoader on both draw lists",
  (type) => {
    for (const blend of ["none", "normal", "additive", "custom"]) {
      for (const transparent of [true, false]) {
        const name = `${type}, ${blend} blend, transparent ${transparent}`;
        const asset = imported(name);
        try {
          const m = asset.read("export");
          const { settings } = asset.source;
          expect(m.type).toBe(type);
          for (const field of fields)
            expect(m[field], field).toBe(settings[field]);
        } finally {
          asset.dispose();
        }
      }
    }
  },
);

it.each([R187.MultiplyBlending, R187.SubtractiveBlending])(
  "retains premultiplied preset %i, current opacity and authored color",
  (blending) => {
    // An r187 basic material with color 0xb49426 and opacity 0.25.
    const asset = imported(`premultiplied blending ${blending}`);
    try {
      asset.material.opacity = 0.5;
      const restored = asset.read("opacity 0.5");
      expect(restored.blending).toBe(blending);
      expect(restored.premultipliedAlpha).toBe(true);
      expect(restored.opacity).toBe(0.5);
      expect(restored.color).toBe(0xb49426);
      asset.material.blendMode = customBlending({
        src: "dst",
        dst: "one-minus-src-alpha",
        srcAlpha: "zero",
        dstAlpha: "one",
      });
      expect(asset.read("custom multiply").blending).toBe(
        R187.MultiplyBlending,
      );
      asset.material.blendMode = "source-over";
      expect(() => asset.written()).toThrow(/premultiplied/);
    } finally {
      asset.dispose();
    }
  },
);

it("writes the current custom blend and clears obsolete settings on subsequent edits", () => {
  const asset = imported("custom blend");
  try {
    asset.material.blendMode = customBlending({
      src: "src-alpha",
      dst: "one",
      equationAlpha: "reverse-subtract",
      srcAlpha: "zero",
      dstAlpha: "one",
      constant: [1, 0, 1, 0.25],
    });
    const first = asset.read("edited custom blend");
    expect(first.alphaTest).toBe(0.25);
    expect(first).toMatchObject({
      type: "MeshBasicMaterial",
      blending: R187.CustomBlending,
      blendEquation: R187.AddEquation,
      blendSrc: R187.SrcAlphaFactor,
      blendDst: R187.OneFactor,
      blendEquationAlpha: R187.ReverseSubtractEquation,
      blendSrcAlpha: R187.ZeroFactor,
      blendDstAlpha: R187.OneFactor,
      blendAlpha: 0.25,
    });
    expect(first.blendColor).toBe(0xff00ff);
    asset.material.blendMode = "source-over";
    const normal = asset.read("source-over");
    expect(normal.blending).toBe(R187.NormalBlending);
    expect(normal.blendColor).toBe(0);
    expect(normal.blendAlpha).toBe(0);
    expect(normal.blendEquationAlpha).toBeNull();
    asset.material.blendMode = "additive";
    const additive = asset.read("additive");
    // The native string uses src-alpha on alpha as well as RGB, unlike r187's additive preset.
    expect(additive.blending).toBe(R187.CustomBlending);
    expect(additive.blendSrc).toBe(R187.SrcAlphaFactor);
    expect(additive.blendSrcAlpha ?? additive.blendSrc).toBe(
      R187.SrcAlphaFactor,
    );
    asset.material.blendMode = customBlending({ dst: "src-alpha-saturated" });
    expect(() => asset.written()).toThrow(/destination/);
  } finally {
    asset.dispose();
  }
});

it("writes current opacity uniforms while refusing unrepresentable changes to an imported node blend", () => {
  const asset = imported("node material with an opacity uniform");
  const gain = asset.source.node;
  try {
    asset.material.setUniform(asset.nodeUniforms.get(gain), 0.875);
    const doc = asset.written();
    const record = doc.nodes.find((n) => n.uuid === gain);
    expect(record.value).toBe(0.875);
    // r187 NodeLoader cannot assign a node's readonly UUID, so the recorded
    // NodeMaterialLoader received uniform(0.875) in its node dictionary.
    const restored = readByThree(
      reference,
      "node material with opacity 0.875",
      { nodes: doc.nodes, material: doc.materials[0] },
    );
    expect(restored).toEqual({
      opacity: 0.875,
      blending: R187.SubtractiveBlending,
      premultipliedAlpha: true,
    });
    const round = parseThreeObject(doc);
    const edited = round.materials.values().next().value;
    expect(edited.material.getUniform(edited.nodeUniforms.get(gain))[0]).toBe(
      0.875,
    );
    round.dispose();
    asset.material.opacity = 0.25;
    expect(() => asset.written()).toThrow(/opacityNode/);
  } finally {
    asset.dispose();
  }
});

it("preserves an embedded premultiplied map but refuses stale texture snapshots", () => {
  const asset = imported("premultiplied map");
  const replacement = new Texture({ width: 1, height: 1 });
  try {
    const doc = asset.written();
    expect(doc.materials[0].map).toBe(asset.source.map);
    expect(doc.images[0].url.data).toEqual([12, 40, 100, 200]);
    const slot = asset.material.reflection.textures[0].name;
    const original = asset.material.getTexture(slot);
    asset.material.setTexture(slot, replacement);
    expect(() => asset.written()).toThrow(/texture/);
    asset.material.setTexture(slot, original);
    original.markDirty();
    expect(() => asset.written()).toThrow(/texture/);
  } finally {
    asset.dispose();
    replacement.dispose();
  }
});

it("rejects an authored graph without an exportable Three source", () => {
  const b = new NodeMaterialBuilder();
  b.output.color = b.vec4(0.5, 0.125, 0.875, 0.625);
  const material = b.build({
    blendMode: customBlending({ src: "one", dst: "zero" }),
  });
  const geometry = planeGeometry();
  try {
    expect(() => writeThreeObject(new Mesh(geometry, material))).toThrow(
      /material record/,
    );
  } finally {
    material.dispose();
    geometry.dispose();
  }
});

it("retains non-normal alpha on opaque-list node materials and drops stale custom fields", () => {
  for (const blend of ["none", "additive", "custom"]) {
    const asset = imported(`node material, ${blend} blend`);
    try {
      const first = asset.read("export");
      expect(first.blending).toBe(asset.source.settings.blending);
      expect(first.opacity).toBe(0.375);
      asset.material.blendMode = "source-over";
      expect(() => asset.written()).toThrow(/opaque coverage/);
      asset.material.transparent = true;
      const next = asset.read("source-over");
      expect(next.blending).toBe(R187.NormalBlending);
      expect(next.blendEquation).toBe(R187.AddEquation);
      expect(next.blendEquationAlpha).toBeNull();
      expect(next.blendColor).toBe(0);
    } finally {
      asset.dispose();
    }
  }
});
