import { isFourError } from "@fourjs/core";
import { expect, it } from "vitest";

import { createThreeMfLoader } from "../src/index.js";
import { zip } from "./model-zip.js";

it("refuses a deflated ZIP entry whose declared size its data cannot reach, before allocating it", async () => {
  const archive = Uint8Array.from(
    zip(
      [
        ["[Content_Types].xml", "<Types/>"],
        ["_rels/.rels", "<Relationships/>"],
        ["3D/3dmodel.model", "<model/>"],
      ],
      true,
    ),
  );
  const view = new DataView(archive.buffer);
  let patched = 0;
  for (let at = 0; at + 46 <= archive.length; at += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) continue;
    view.setUint32(at + 24, 48 * 1024 * 1024, true);
    patched += 1;
  }
  expect(patched).toBe(3);
  const error: unknown = await createThreeMfLoader()
    .load(new Response(archive), "bomb.3mf")
    .catch((caught: unknown) => caught);
  expect(isFourError(error)).toBe(true);
  expect((error as Error).message).toMatch(/declares more/);
});
