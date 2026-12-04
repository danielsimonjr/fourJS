import { expect, it } from "vitest";
import { buildGlyphAtlas, createMsdfGlyphAtlas } from "@fourjs/text";
import {
  channelDistance,
  medianDistance,
  meanDistance,
  MSDF_RANGE,
  OUTSIDE_DISTANCE,
} from "../../tests/browser/fixtures/msdf-text-expected.mjs";

/**
 * Integrity gates on the three-channel field the MSDF browser fixture uploads
 * (`tests/browser/fixtures/msdf-text-page.mjs`).
 *
 * The fixture is the only place the multi-channel idea is actually exercised:
 * a field whose channels carry different edge subsets, so that near a corner
 * one channel reports a far edge and the median has to discard it. A field
 * whose channels coincide cannot distinguish the median from `min`, `max`, a
 * single channel, or a plain single-channel SDF — every such combine decodes
 * the same bytes, and the browser check passes whatever the material does.
 *
 * These gates fail on a degenerate field, which is what the packet ships
 * today: `channelDistance` contaminates only channel 1 (the whole notch
 * column) and channel 0 (within `CONTAMINATION_RADIUS` of the foot's convex
 * corner), so channel 0 and channel 2 are byte-identical in 66 of the cell's
 * 72 texels. With r === b, `median(r, g, b)` is r for *every* g, so the median
 * decode equals the red channel and the blue channel everywhere in the cell;
 * only one texel of 72 has three distinct values.
 */
function fixtureAtlas() {
  const layout = buildGlyphAtlas();
  const cell = layout.glyphs.get("I");
  const field = new Float32Array(layout.width * layout.height * 3).fill(
    OUTSIDE_DISTANCE,
  );
  for (let y = 0; y < layout.cellHeight; y++) {
    for (let x = 0; x < layout.cellWidth; x++) {
      const texel = ((cell.y + y) * layout.width + cell.x + x) * 3;
      for (let channel = 0; channel < 3; channel++) {
        field[texel + channel] = channelDistance(x + 0.5, y + 0.5, channel);
      }
    }
  }
  return {
    layout,
    cell,
    atlas: createMsdfGlyphAtlas(layout, field, MSDF_RANGE),
  };
}

/** The three encoded channel bytes at cell texel `(x, y)`, normalized. */
function cellChannels(atlas, cell, layout, x, y) {
  const texel = ((cell.y + y) * layout.width + cell.x + x) * 4;
  return [0, 1, 2].map((channel) => atlas.data[texel + channel] / 255);
}

/** A decoded channel value as a distance in atlas texels. */
function texelDistance(channel) {
  return (channel - 0.5) * 2 * MSDF_RANGE;
}

it("the fixture field keeps three genuinely different channel subsets", () => {
  const { layout, cell, atlas } = fixtureAtlas();
  let threeWay = 0;
  let medianUnlikeMin = 0;
  let medianUnlikeMax = 0;
  for (let y = 0; y < layout.cellHeight; y++) {
    for (let x = 0; x < layout.cellWidth; x++) {
      const [r, g, b] = cellChannels(atlas, cell, layout, x, y);
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (r !== g && g !== b && r !== b && spread >= 16 / 255) threeWay += 1;
      const median = [r, g, b].sort((p, q) => p - q)[1];
      if (
        Math.abs(texelDistance(median) - texelDistance(Math.min(r, g, b))) >
        0.25
      ) {
        medianUnlikeMin += 1;
      }
      if (
        Math.abs(texelDistance(median) - texelDistance(Math.max(r, g, b))) >
        0.25
      ) {
        medianUnlikeMax += 1;
      }
    }
  }
  // A multi-channel field's channels differ over most of the cell: at least a
  // quarter of the texels must carry three distinct values with a visible
  // spread, and the median must be a genuinely different decode from min and
  // from max in several of them — that is what makes the combine testable.
  expect(
    threeWay,
    "cell texels whose three encoded channels differ pairwise by >= 16",
  ).toBeGreaterThanOrEqual(18);
  expect(
    medianUnlikeMin,
    "texels where the median and the min decode differently",
  ).toBeGreaterThanOrEqual(4);
  expect(
    medianUnlikeMax,
    "texels where the median and the max decode differently",
  ).toBeGreaterThanOrEqual(4);
});

it("the fixture field's median decode is not the red, green or blue channel", () => {
  const { layout, cell, atlas } = fixtureAtlas();
  let unlikeRed = 0;
  let unlikeGreen = 0;
  let unlikeBlue = 0;
  let unlikeMean = 0;
  for (let y = 0; y < layout.cellHeight; y++) {
    for (let x = 0; x < layout.cellWidth; x++) {
      const channels = cellChannels(atlas, cell, layout, x, y);
      const median = medianDistance(channels, MSDF_RANGE);
      const differing = (value) => Math.abs(median - value) > 0.25;
      if (differing(texelDistance(channels[0]))) unlikeRed += 1;
      if (differing(texelDistance(channels[1]))) unlikeGreen += 1;
      if (differing(texelDistance(channels[2]))) unlikeBlue += 1;
      if (differing(meanDistance(channels, MSDF_RANGE))) unlikeMean += 1;
    }
  }
  // Reading one channel (a plain single-channel SDF, or a channel-order slip
  // that swaps red and blue) and averaging the channels are excluded only
  // where the median decodes differently from them. A field whose red and
  // blue channels coincide — this packet's field — excludes neither: the
  // median of `r, g, r` is `r` for every `g`.
  expect(
    unlikeRed,
    "texels where the median != the red decode",
  ).toBeGreaterThanOrEqual(4);
  expect(
    unlikeGreen,
    "texels where the median != the green decode",
  ).toBeGreaterThanOrEqual(4);
  expect(
    unlikeBlue,
    "texels where the median != the blue decode",
  ).toBeGreaterThanOrEqual(4);
  expect(
    unlikeMean,
    "texels where the median != the mean decode",
  ).toBeGreaterThanOrEqual(4);
});
