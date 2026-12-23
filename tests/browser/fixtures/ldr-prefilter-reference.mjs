import {
  createPrefilteredEnvironment,
  decodeFloat16,
  float16Words,
  Texture,
} from "@fourjs/render";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/ldr-prefilter-reference.json" with { type: "json" };
const recorded = recordedPage(recording);

export function compareLdrPrefilter() {
  const rgba = [121, 178, 76, 255],
    edge = 8;
  return ["srgb", "linear"].map((colorSpace) => {
    const native = new Texture({
      width: edge,
      height: edge,
      dimension: "cube",
      format: "rgba8unorm",
      colorSpace,
      data: Uint8Array.from(
        { length: 24 * edge * edge },
        (_, i) => rgba[i % 4],
      ),
    });
    const output = createPrefilteredEnvironment(native, {
      faceSize: edge,
      samples: 16,
    });
    try {
      if (
        createPrefilteredEnvironment(native, {
          target: output,
          samples: 16,
        }) !== output
      )
        throw new Error("Expected supplied fourJS target");
      const ref = recorded(`${colorSpace} face`);
      const actual = Array.from(float16Words(output.data).slice(0, 4), (v) =>
        decodeFloat16(v),
      );
      return { actual, ref };
    } finally {
      native.dispose();
      output.dispose();
    }
  });
}

/** Compare face centers after blurring a captured scene with one bright sky face. */
export function compareScenePreblur() {
  const edge = 16;
  const sigma = 0.7;
  const capture = Float32Array.from({ length: 24 * edge * edge }, (_, i) =>
    i % 4 === 3 || Math.floor(i / (4 * edge * edge)) === 2 ? 1 : 0,
  );
  const native = createPrefilteredEnvironment(
    { width: edge, height: edge, data: capture },
    { faceSize: edge, samples: 16, sigma },
  );
  try {
    const ref = recorded("scene faces");
    const actual = [];
    for (let f = 0; f < 6; f++)
      actual.push(
        decodeFloat16(
          float16Words(native.data)[
            4 * ((f * edge + edge / 2) * edge + edge / 2)
          ],
        ),
      );
    return { actual, ref };
  } finally {
    native.dispose();
  }
}
