import { expect, it } from "vitest";
import { jxlCodestream } from "../src/jxl-container.js";

const signature = Buffer.from("0000000c4a584c200d0a870a", "hex");
const raw = Buffer.from([255, 10, 65, 0]);
function box(type: string, body: Uint8Array) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + body.length);
  header.write(type, 4);
  return Buffer.concat([header, body]);
}
const whole = box("jxlc", raw);
const first = box("jxlp", Buffer.from([0, 0, 0, 0, 255, 10]));
const last = box("jxlp", Buffer.from([128, 0, 0, 1, 65, 0]));

it("extracts split streams and exact bounded prefixes across metadata boxes", () => {
  const joined = Buffer.concat([
    signature,
    first,
    box("xml ", Buffer.alloc(2)),
    last,
  ]);
  for (const bytes of [joined, Buffer.concat([signature, whole]), raw]) {
    expect([...jxlCodestream(bytes)]).toEqual([...raw]);
    for (let n = 0; n <= raw.length; n++)
      expect([...jxlCodestream(bytes, n)]).toEqual([...raw.subarray(0, n)]);
  }
  expect(jxlCodestream(joined, 1).buffer.byteLength).toBe(1);
  expect(() => jxlCodestream(raw, -1)).toThrow(RangeError);
});
it("requires a single complete codestream even when only probing the prefix", () => {
  for (const boxes of [
    [whole, whole],
    [first, whole],
    [whole, first],
    [first, last, last],
    [first],
    [last],
    [Buffer.alloc(3)],
    [box("jxlp", Buffer.alloc(1))],
  ]) {
    expect(() =>
      jxlCodestream(Buffer.concat([signature, ...boxes]), 1),
    ).toThrow();
  }
});
