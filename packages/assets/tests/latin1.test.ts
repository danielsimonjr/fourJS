import { expect, it } from "vitest";
import { latin1 } from "../src/latin1.js";

it("maps every byte to the character of the same number at any length", () => {
  for (const length of [0, 1, 4096, 4097, 65532, 300000]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 7 + 128) & 255);
    const text = latin1(bytes);
    expect(text.length).toBe(length);
    for (let i = 0; i < length; i++)
      if (text.charCodeAt(i) !== bytes[i]) throw new Error("byte " + i);
  }
});
