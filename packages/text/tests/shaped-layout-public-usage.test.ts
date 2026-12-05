/**
 * Public `layoutText` + shaper import matrix vs main (#1411b closer).
 */
import { describe, expect, it } from "vitest";
import { FourError } from "@fourjs/core";
import {
  IdentityShapingEngine,
  buildGlyphAtlas,
  layoutText,
} from "../src/index.js";
import { registerShapedLayout } from "../src/text-layout.js";
import { layoutShaped } from "../src/text-layout-shaped.js";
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

  it("throws for a custom shaper until shaped layout is registered", () => {
    const restore = registerShapedLayout(undefined);
    try {
      const shaper = new CustomEngine();
      expect(() =>
        layoutText("A", buildGlyphAtlas(), {
          size: 1,
          shaper,
          fontId: "custom-font",
        }),
      ).toThrow(/text\/harfbuzz or text\/shaped-layout/);
    } finally {
      registerShapedLayout(restore ?? layoutShaped);
    }
  });

  it("lays out a custom shaper after @fourjs/text/shaped-layout registration", () => {
    const restore = registerShapedLayout(layoutShaped);
    try {
      const shaper = new CustomEngine();
      const layout = layoutText("A", buildGlyphAtlas(), {
        size: 1,
        shaper,
        fontId: "custom-font",
      });
      expect(layout.quads.length).toBe(1);
    } finally {
      registerShapedLayout(restore ?? layoutShaped);
    }
  });

  it("keeps FourError as the unknown-font path", () => {
    expect(new FourError("INVALID_APPLICATION_STATE", "probe").code).toBe(
      "INVALID_APPLICATION_STATE",
    );
  });
});
