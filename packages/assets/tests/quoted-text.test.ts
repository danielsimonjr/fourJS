import { expect, it } from "vitest";
import { createFbxLoader } from "../src/fbx.js";
import { quotedTextEnd } from "../src/quoted-text.js";
import { createVrmlLoader } from "../src/vrml.js";

const response = (text: string) =>
  ({
    ok: true,
    status: 200,
    arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
  }) as never;
const rejected = { code: "UNTRUSTED_INPUT_REJECTED" };
const fbxHead = "FBXHeaderExtension:  {\nFBXVersion: 7400\n}\n";
/** Longer than the quoted string a backtracking expression can match. */
const LONG = 12_000_000;

it("ends a quoted string where the tokenizers' former expression did", () => {
  const former = /"(?:[^"\\]|\\.)*"/y;
  const alphabet = ['"', "\\", "a", "\n", "\r", "\u2028", " "];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) >>> 16;
  for (let round = 0; round < 4000; round++) {
    let text = '"';
    for (let i = next() % 9; i > 0; i--) text += alphabet[next() % 7];
    former.lastIndex = 0;
    const match = former.exec(text);
    expect([text, quotedTextEnd(text, 0)]).toEqual([
      text,
      match ? match[0].length : -1,
    ]);
  }
  expect(quotedTextEnd('ab"c\\"d"e', 2)).toBe(8);
  expect(quotedTextEnd('"' + "\\\\".repeat(50_000) + '"', 0)).toBe(100_002);
  expect(quotedTextEnd('"' + "\\a".repeat(50_000), 0)).toBe(-1);
});

it("reads each of many short strings without looking past its closing quote", () => {
  const count = 400_000,
    text = '"ab" '.repeat(count);
  let strings = 0;
  for (let at = 0; at < text.length; at = quotedTextEnd(text, at) + 1)
    strings++;
  expect(strings).toBe(count);
}, 180_000);

it("reads an ASCII FBX string of many megabytes and refuses one that never ends", async () => {
  const content = "QUJD".repeat(LONG / 4);
  const asset = await createFbxLoader().load(
    response(
      fbxHead +
        `Objects:  {\nVideo: 5, "Video::v", "Clip" {\nRelativeFilename: "a\\\\b.png"\nContent: "${content}"\n}\n` +
        'Texture: 6, "Texture::t", "" {\n}\nMaterial: 7, "Material::m", "" {\n}\n}\n' +
        'Connections:  {\nC: "OO",5,6\nC: "OP",6,7,"DiffuseColor"\n}\n',
    ),
    "a.fbx",
  );
  const texture = asset.textureBindings.get("7")!.get("map")!;
  expect(texture.filename).toBe("a/b.png");
  expect(texture.content).toHaveLength(LONG);
  await expect(
    createFbxLoader().load(
      response(fbxHead + 'Objects:  {\nA: "' + "a".repeat(LONG)),
      "a.fbx",
    ),
  ).rejects.toMatchObject({ ...rejected, message: "Invalid FBX token." });
});

it("reads a VRML string of many megabytes and refuses one that never ends", () => {
  const loader = createVrmlLoader();
  const title = 'a\\"'.repeat(LONG / 4);
  const asset = loader.parse(
    `#VRML V2.0 utf8\nWorldInfo { title "${title}" info ["x" "y\ny"] }`,
  );
  expect(asset.worldInfo!.title).toHaveLength(LONG / 2);
  expect(asset.worldInfo!.info).toEqual(["x", "y\ny"]);
  for (const text of ['"' + "a".repeat(LONG), '"a\\\n"'])
    expect(() =>
      loader.parse("#VRML V2.0 utf8\nWorldInfo { title " + text),
    ).toThrow(
      expect.objectContaining({
        ...rejected,
        message: "Unterminated VRML string.",
      }),
    );
});
