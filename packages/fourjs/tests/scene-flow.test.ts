import { describe, expect, it } from "vitest";
import { Matrix3 } from "@fourjs/math";
import {
  type Material,
  SpriteMaterial,
  UnlitMaterial,
} from "@fourjs/materials";
import { Sprite, Texture } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import {
  decodeFourBinaryPackage,
  encodeFourBinaryPackage,
  decodeSceneDocument,
  encodeSceneDocument,
  instantiateScene,
  serializeScene,
} from "@fourjs/serialization";
import { buildGlyphAtlas, layoutPlainText } from "@fourjs/text";
import { Label } from "@fourjs/ui";
import {
  registerSceneNodeTypes,
  resourceCatalog,
} from "../src/scene-serializers.js";
import { Text } from "../src/text-node.js";

const atlas = buildGlyphAtlas();
const texture = new Texture({ ...atlas, filter: "nearest" });
const ink = new UnlitMaterial({ map: texture, transparent: true });
const decal = new SpriteMaterial({ texture });
const io = registerSceneNodeTypes({
  atlas,
  materials: resourceCatalog<Material>([
    ["ink", ink],
    ["decal", decal],
  ]),
});
const options = {
  text: "AA AA",
  size: atlas.lineHeight,
  wordSpacing: 2,
  verticalAlign: "top",
  wrapWidth: 13,
} as const;
const frame = { x: 1, y: 1, width: 2, height: 2 };
describe("node layout controls (§56)", () => {
  it("matches plain layout before and after mutations and invalidates geometry", () => {
    const opts = {
      text: "A B",
      size: atlas.lineHeight,
      wordSpacing: 7,
      verticalAlign: "top",
    } as const;
    const text = new Text(atlas, ink, opts);
    const label = new Label({ atlas, ...opts });
    const expected = layoutPlainText(opts.text, atlas, opts);
    expect(text.layout).toEqual(expected);
    expect(label.textLayout).toEqual(expected);
    const before = Array.from(text.geometry.positions);
    for (const node of [text, label]) {
      node.wordSpacing = -1;
      node.verticalAlign = "bottom";
      expect(() => {
        node.wordSpacing = NaN;
      }).toThrow(RangeError);
      expect(() => {
        node.verticalAlign = "bad" as "top";
      }).toThrow(RangeError);
    }
    const updated = layoutPlainText(opts.text, atlas, {
      ...opts,
      wordSpacing: -1,
      verticalAlign: "bottom",
    });
    expect(text.layout).toEqual(updated);
    expect(label.textLayout).toEqual(updated);
    expect(Array.from(text.geometry.positions)).not.toEqual(before);
  });
});
describe("scene text flow and atlas regions (§79)", () => {
  it.each(["json", "binary"])(
    "preserves line breaks, anchors and transformed UVs in %s",
    (kind) => {
      const text = new Text(atlas, ink, options);
      const label = new Label({ ...options, atlas });
      const sprite = new Sprite(decal, {
        frame,
        uvMatrix: new Matrix3().fromArray([1, 0, 0, 0, 0.5, 0, 0.25, 0, 1]),
      });
      const root = new Group().add(text, label, sprite);
      const doc = serializeScene(root, io.components, io.write);
      const decoded =
        kind === "binary"
          ? decodeFourBinaryPackage(encodeFourBinaryPackage({ document: doc }))
              .document
          : decodeSceneDocument(encodeSceneDocument(doc));
      const [a, b, c] = instantiateScene(
        decoded,
        io.components,
        io.read,
      ).children;
      expect(a).toMatchObject(options);
      expect(b).toMatchObject(options);
      expect((a as Text).layout).toEqual(text.layout);
      expect((b as Label).textLayout).toEqual(label.textLayout);
      expect((c as Sprite).frame).toEqual(frame);
      expect((c as Sprite).geometry.uvs).toEqual(sprite.geometry.uvs);
    },
  );
  it("omits defaults and ignores malformed optional fields", () => {
    const root = new Group().add(
      new Text(atlas, ink, { wrapWidth: Infinity }),
      new Label({ atlas }),
      new Sprite(decal),
    );
    const doc = serializeScene(root, io.components, io.write);
    const json = encodeSceneDocument(doc);
    for (const key of [
      "wrapWidth",
      "wordSpacing",
      "verticalAlign",
      "frame",
      "uvMatrix",
    ])
      expect(json).not.toContain('"' + key + '"');
    const mutated = JSON.parse(json);
    for (const child of mutated.nodes[0].children) {
      Object.assign(child.data, {
        wrapWidth: 0,
        wordSpacing: "bad",
        verticalAlign: "bad",
        frame: { ...frame, width: atlas.width + 1 },
        uvMatrix: [2],
      });
    }
    const [a, b, c] = instantiateScene(
      decodeSceneDocument(JSON.stringify(mutated)),
      io.components,
      io.read,
    ).children;
    for (const node of [a, b])
      expect(node).toMatchObject({
        wrapWidth: undefined,
        wordSpacing: 0,
        verticalAlign: "baseline",
      });
    expect(c).toMatchObject({ frame: null, uvMatrix: undefined });
  });
});
