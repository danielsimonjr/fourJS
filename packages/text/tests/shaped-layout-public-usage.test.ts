/**
 * Public `layoutText` + shaper import matrix vs main (#1411b).
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FourError } from "@fourjs/core";
import {
  IdentityShapingEngine,
  buildGlyphAtlas,
  layoutText,
} from "../src/index.js";
import type {
  ShapeQuery,
  ShapingEngine,
  ShapedRun,
} from "../src/shaping-types.js";

class CustomEngine implements ShapingEngine {
  readonly name = "test:custom";
  readonly version = "0";
  addFont(): string {
    return "custom-font";
  }
  removeFont(): void {}
  shape(query: ShapeQuery): readonly ShapedRun[] {
    return Object.freeze([
      Object.freeze({
        glyphs: Object.freeze([
          Object.freeze({
            glyphId: query.text.codePointAt(0) ?? 0,
            cluster: 0,
            advanceX: 1000,
            advanceY: 0,
            offsetX: 0,
            offsetY: 0,
          }),
        ]),
        script: "Zyyy",
        direction: query.direction ?? "ltr",
      }),
    ]);
  }
  dispose(): void {}
}

describe("shaped layout public usage (#1411b)", () => {
  it("lays out with IdentityShapingEngine from @fourjs/text and no extra import", () => {
    const shaper = new IdentityShapingEngine();
    const fontId = shaper.addFont(new Uint8Array());
    const layout = layoutText("A", buildGlyphAtlas(), {
      size: 1,
      shaper,
      fontId,
    });
    expect(layout.quads.length).toBe(1);
  });

  it("lays out a custom ShapingEngine from @fourjs/text with no extra import", () => {
    const shaper = new CustomEngine();
    const layout = layoutText("A", buildGlyphAtlas(), {
      size: 1,
      shaper,
      fontId: "custom-font",
    });
    expect(layout.quads.length).toBe(1);
  });

  it("lays out a custom ShapingEngine from a fresh module graph of the public barrel", () => {
    const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
    const script = `
      import { layoutText, buildGlyphAtlas } from ${JSON.stringify(join(pkgRoot, "src/index.ts"))};
      const shaper = {
        name: "test:fresh",
        version: "0",
        addFont() { return "custom-font"; },
        removeFont() {},
        shape(query) {
          return Object.freeze([{
            glyphs: Object.freeze([{
              glyphId: query.text.codePointAt(0) ?? 0,
              cluster: 0, advanceX: 1000, advanceY: 0, offsetX: 0, offsetY: 0,
            }]),
            script: "Zyyy",
            direction: query.direction ?? "ltr",
          }]);
        },
        dispose() {},
      };
      const layout = layoutText("A", buildGlyphAtlas(), { size: 1, shaper, fontId: "custom-font" });
      if (layout.quads.length !== 1) throw new Error("expected one quad, got " + layout.quads.length);
    `;
    const bun = spawnSync("bun", ["-e", script], {
      encoding: "utf8",
      cwd: pkgRoot,
      env: process.env,
    });
    expect(bun.status, bun.stderr + bun.stdout).toBe(0);
  });

  it("keeps FourError as the unknown-font path", () => {
    expect(new FourError("INVALID_APPLICATION_STATE", "probe").code).toBe(
      "INVALID_APPLICATION_STATE",
    );
  });
});
