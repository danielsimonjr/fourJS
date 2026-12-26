import { buildGlyphAtlas, layoutText } from "@fourjs/text";
import { NativeShapingEngine } from "@fourjs/text/native";

async function probeNativeShaping() {
  const engine = new NativeShapingEngine();
  const add = async (name: string) => {
    const response = await fetch("/" + name + "-Regular.ttf");
    if (!response.ok) throw new Error("Missing test font " + name);
    return engine.addFont(new Uint8Array(await response.arrayBuffer()));
  };
  try {
    const sans = await add("NotoSans");
    const arabic = await add("NotoSansArabic");
    const glyphs = (text: string, script: string, fontId = sans) =>
      engine
        .shape({
          text,
          script,
          fontId,
          direction: script === "Arab" ? "rtl" : "ltr",
        })
        .flatMap((run) =>
          run.glyphs.map((g) => [
            g.glyphId,
            g.cluster,
            g.advanceX,
            g.advanceY,
            g.offsetX,
            g.offsetY,
          ]),
        );
    const fontIds = [sans, arabic];
    const fallback = engine
      .shape({
        fontId: sans,
        fontIds,
        text: "سلام",
        script: "Arab",
        direction: "rtl",
      })
      .flatMap((run) =>
        run.glyphs.map((g) => [
          g.glyphId,
          g.cluster,
          fontIds.indexOf(g.fontId ?? ""),
        ]),
      );
    // Check the optional entry registered bidi on the same public layout module.
    const visual = layoutText("A سلام V", buildGlyphAtlas(), {
      size: 1,
      shaper: engine,
      fontId: sans,
      fontIds,
    }).quads.map((quad) => quad.cluster);
    return {
      latin: glyphs("ffi", "Latn"),
      greek: glyphs("α\u0301β", "Grek"),
      cyrillic: glyphs("Жизнь", "Cyrl"),
      arabic: glyphs("بِسْمِ", "Arab", arabic),
      fallback,
      visual,
    };
  } finally {
    engine.dispose();
  }
}
declare global {
  interface Window {
    probeNativeShaping: typeof probeNativeShaping;
  }
}
window.probeNativeShaping = probeNativeShaping;
