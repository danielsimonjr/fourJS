import { expect, it } from "vitest";
import * as T from "three/webgpu";
import { uniform } from "three/tsl";
import { customBlending, NodeMaterialBuilder } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { parseThreeObject, writeThreeObject } from "../src/index.js";

const custom = {
  blending: T.CustomBlending,
  blendEquation: T.ReverseSubtractEquation,
  blendSrc: T.ConstantColorFactor,
  blendDst: T.OneMinusConstantColorFactor,
  blendEquationAlpha: T.SubtractEquation,
  blendSrcAlpha: T.OneFactor,
  blendDstAlpha: T.DstAlphaFactor,
  blendColor: new T.Color(0x4d2093),
  blendAlpha: 0.375,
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
];

function imported(source) {
  const mesh = new T.Mesh(new T.BoxGeometry(), source);
  const asset = parseThreeObject(mesh.toJSON());
  const { material, nodeUniforms } = asset.materials.get(source.uuid);
  const written = () =>
    JSON.parse(JSON.stringify(writeThreeObject(asset.root)));
  return {
    material,
    nodeUniforms,
    written,
    read() {
      const restored = new T.ObjectLoader().parse(written());
      restored.geometry.dispose();
      restored.material.dispose();
      return restored.material;
    },
    dispose() {
      asset.dispose();
      mesh.geometry.dispose();
      source.dispose();
    },
  };
}

it.each(
  [T.MeshBasicMaterial, T.MeshStandardMaterial, T.MeshPhysicalMaterial].map(
    (Type) => [Type.name, Type],
  ),
)(
  "round trips %s blend state through ObjectLoader on both draw lists",
  (_, Type) => {
    for (const options of [
      { blending: T.NoBlending },
      { blending: T.NormalBlending },
      { blending: T.AdditiveBlending },
      custom,
    ]) {
      for (const transparent of [true, false]) {
        const original = new Type({ ...options, transparent, opacity: 0.625 });
        const asset = imported(original);
        try {
          const m = asset.read();
          expect(m.type).toBe(original.type);
          for (const field of fields)
            expect(m[field], field).toBe(original[field]);
          expect(m.blendColor.getHex()).toBe(original.blendColor.getHex());
        } finally {
          asset.dispose();
        }
      }
    }
  },
);

it.each([T.MultiplyBlending, T.SubtractiveBlending])(
  "retains premultiplied preset %i, current opacity and authored color",
  (blending) => {
    const original = new T.MeshBasicMaterial({
      blending,
      premultipliedAlpha: true,
      color: 0xb49426,
      opacity: 0.25,
      transparent: true,
    });
    const asset = imported(original);
    try {
      asset.material.opacity = 0.5;
      const restored = asset.read();
      expect(restored.blending).toBe(original.blending);
      expect(restored.premultipliedAlpha).toBe(true);
      expect(restored.opacity).toBe(0.5);
      expect(restored.color.getHex()).toBe(original.color.getHex());
      asset.material.blendMode = customBlending({
        src: "dst",
        dst: "one-minus-src-alpha",
        srcAlpha: "zero",
        dstAlpha: "one",
      });
      expect(asset.read().blending).toBe(T.MultiplyBlending);
      asset.material.blendMode = "source-over";
      expect(() => asset.written()).toThrow(/premultiplied/);
    } finally {
      asset.dispose();
    }
  },
);

it("writes the current custom blend and clears obsolete settings on subsequent edits", () => {
  const asset = imported(
    new T.MeshBasicMaterial({ ...custom, transparent: true, alphaTest: 0.25 }),
  );
  try {
    asset.material.blendMode = customBlending({
      src: "src-alpha",
      dst: "one",
      equationAlpha: "reverse-subtract",
      srcAlpha: "zero",
      dstAlpha: "one",
      constant: [1, 0, 1, 0.25],
    });
    const first = asset.read();
    expect(first.alphaTest).toBe(0.25);
    expect(first).toMatchObject({
      type: "MeshBasicMaterial",
      blending: T.CustomBlending,
      blendEquation: T.AddEquation,
      blendSrc: T.SrcAlphaFactor,
      blendDst: T.OneFactor,
      blendEquationAlpha: T.ReverseSubtractEquation,
      blendSrcAlpha: T.ZeroFactor,
      blendDstAlpha: T.OneFactor,
      blendAlpha: 0.25,
    });
    expect(first.blendColor.getHex()).toBe(0xff00ff);
    asset.material.blendMode = "source-over";
    const normal = asset.read();
    expect(normal.blending).toBe(T.NormalBlending);
    expect(normal.blendColor.getHex()).toBe(0);
    expect(normal.blendAlpha).toBe(0);
    expect(normal.blendEquationAlpha).toBeNull();
    asset.material.blendMode = "additive";
    const additive = asset.read();
    // The native string uses src-alpha on alpha as well as RGB, unlike r187's additive preset.
    expect(additive.blending).toBe(T.CustomBlending);
    expect(additive.blendSrc).toBe(T.SrcAlphaFactor);
    expect(additive.blendSrcAlpha ?? additive.blendSrc).toBe(T.SrcAlphaFactor);
    asset.material.blendMode = customBlending({ dst: "src-alpha-saturated" });
    expect(() => asset.written()).toThrow(/destination/);
  } finally {
    asset.dispose();
  }
});

it("writes current opacity uniforms while refusing unrepresentable changes to an imported node blend", () => {
  const source = new T.MeshBasicNodeMaterial({
    blending: T.SubtractiveBlending,
    premultipliedAlpha: true,
  });
  const gain = uniform(0.5);
  source.opacityNode = gain;
  const asset = imported(source);
  try {
    asset.material.setUniform(asset.nodeUniforms.get(gain.uuid), 0.875);
    const doc = asset.written();
    const record = doc.nodes.find((n) => n.uuid === gain.uuid);
    expect(record.value).toBe(0.875);
    // r187 NodeLoader cannot assign a node's readonly UUID. Supply its dictionary directly.
    const reference = new T.NodeMaterialLoader()
      .setNodeMaterials({ MeshBasicNodeMaterial: T.MeshBasicNodeMaterial })
      .setNodes({ [gain.uuid]: uniform(record.value) })
      .parse(doc.materials[0]);
    expect(reference.opacityNode.value).toBe(0.875);
    expect(reference.blending).toBe(source.blending);
    expect(reference.premultipliedAlpha).toBe(true);
    reference.dispose();
    const round = parseThreeObject(doc);
    const edited = round.materials.values().next().value;
    expect(
      edited.material.getUniform(edited.nodeUniforms.get(gain.uuid))[0],
    ).toBe(0.875);
    round.dispose();
    asset.material.opacity = 0.25;
    expect(() => asset.written()).toThrow(/opacityNode/);
  } finally {
    asset.dispose();
  }
});

it("preserves an embedded premultiplied map but refuses stale texture snapshots", () => {
  const map = new T.DataTexture(Uint8Array.of(12, 40, 100, 200), 1, 1);
  const asset = imported(
    new T.MeshBasicMaterial({
      map,
      blending: T.MultiplyBlending,
      premultipliedAlpha: true,
    }),
  );
  const replacement = new Texture({ width: 1, height: 1 });
  try {
    const doc = asset.written();
    expect(doc.materials[0].map).toBe(map.uuid);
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
    map.dispose();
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
  for (const settings of [
    { blending: T.NoBlending },
    { blending: T.AdditiveBlending },
    custom,
  ]) {
    const source = new T.MeshBasicNodeMaterial({ ...settings, opacity: 0.375 });
    const asset = imported(source);
    const loader = new T.NodeObjectLoader().setNodeMaterials({
      MeshBasicNodeMaterial: T.MeshBasicNodeMaterial,
    });
    try {
      const first = loader.parse(asset.written());
      expect(first.material.blending).toBe(source.blending);
      expect(first.material.opacity).toBe(0.375);
      first.geometry.dispose();
      first.material.dispose();
      asset.material.blendMode = "source-over";
      expect(() => asset.written()).toThrow(/opaque coverage/);
      asset.material.transparent = true;
      const next = loader.parse(asset.written());
      expect(next.material.blending).toBe(T.NormalBlending);
      expect(next.material.blendEquation).toBe(T.AddEquation);
      expect(next.material.blendEquationAlpha).toBeNull();
      expect(next.material.blendColor.getHex()).toBe(0);
      next.geometry.dispose();
      next.material.dispose();
    } finally {
      asset.dispose();
    }
  }
});
