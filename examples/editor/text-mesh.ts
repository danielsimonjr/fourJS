/// <reference types="vite/client" />
import { Path, samplePathContours, extrudeGeometry } from "fourJS/geometry";
import { parseOpenTypeTypeface } from "fourJS/text/opentype";
import noto from "../../tests/fixtures/fonts/NotoSans-Regular.ttf?inline";

let font: ReturnType<typeof parseOpenTypeTypeface> | undefined;

// Defer parsing the bundled OFL font until the first text object is needed.
function typeface() {
  if (!font) {
    const bytes = atob(noto.slice(noto.indexOf(",") + 1));
    font = parseOpenTypeTypeface(
      Uint8Array.from(bytes, (c) => c.charCodeAt(0)),
    );
  }
  return font;
}

/** Extrude the glyphs, preserving counters and centering the pivot for rotation. */
export function buildText(
  text: string,
  n: Record<string, number>,
  bevelEnabled: boolean,
) {
  const {
    size,
    curveSegments,
    depth,
    bevelThickness,
    bevelSize,
    bevelOffset,
    bevelSegments,
  } = n;
  const shapes = typeface()
    .paths(text, { size })
    .flatMap((glyph) => {
      const polygon = new Path({ fillRule: glyph.fillRule });
      for (const [start, ...others] of samplePathContours(
        glyph,
        curveSegments,
      )) {
        polygon.moveTo(start.x, start.y);
        for (const { x, y } of others) polygon.lineTo(x, y);
        polygon.close();
      }
      // Merge near-coincident font points which would reverse tiny edges during beveling.
      return polygon
        .simplify(size * (bevelEnabled ? 0.003 : 0.00001))
        .fillRings();
    });
  if (!shapes.length) throw Error("Enter at least one printable character.");
  // Each contour point adds two cap vertices, four wall vertices, and six
  // vertices for each bevel segment at each end. Check before building any buffers.
  let points = 0;
  for (const { outline, holes } of shapes) {
    points += outline.length;
    for (const hole of holes) points += hole.length;
  }
  if (points * (6 + (bevelEnabled ? 12 * bevelSegments : 0)) > 32768)
    throw Error("Shorten the text or reduce curve or bevel segments.");
  const mesh = extrudeGeometry({
    shapes,
    depth,
    bevelEnabled,
    bevelThickness,
    bevelSize,
    bevelOffset,
    bevelSegments,
  });
  const { center } = mesh.computeBounds();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] -= center.x;
    mesh.positions[i + 1] -= center.y;
  }
  mesh.markDirty();
  return mesh;
}
