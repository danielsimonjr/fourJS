import {
  createMddLoader,
  parseMdd,
  DEFAULT_MAXIMUM_BYTES,
  type MddAsset,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { AnimationClip, NumberKeyframeTrack } from "../../animation.js";
import { Loader } from "../../file-loader.js";
import { BufferAttribute } from "../../geometry.js";

/** Absolute point-cache frames, weight animation and a direct sampler. */
export interface MDD {
  morphTargets: BufferAttribute<Float32Array>[];
  clip: AnimationClip;
  /** Sample the original cache into caller-owned XYZ data independently of edits to the targets. */
  sample(time: number, positions: Float32Array): Float32Array;
}
function cache(asset: MddAsset): MDD {
  const { times } = asset;
  // The r187 clip encodes an N by N identity matrix of morph weights.
  // Bound that expansion independently of the point-cache byte limit.
  if (times.length > 2048)
    throw new RangeError(
      "MDD exceeds 2,048 morph frames. Use parseMdd() for direct sampling.",
    );
  const weights = new Float32Array(times.length ** 2);
  const morphTargets = Array.from(times, (_, i) => {
    const attribute = new BufferAttribute(asset.copyFrame(i), 3);
    attribute.name = "morph_" + String(i);
    weights[i * (times.length + 1)] = 1;
    return attribute;
  });
  const track = new NumberKeyframeTrack(
    ".morphTargetInfluences",
    times,
    weights,
  );
  return {
    morphTargets,
    clip: new AnimationClip("default", times[times.length - 1], [track]),
    sample: (time, positions) => asset.sample(time, positions),
  };
}

/** Big-endian LightWave point cache. All targets contain absolute XYZ coordinates. */
export class MDDLoader extends Loader<MDD> {
  parse(data: ArrayBuffer | Uint8Array<ArrayBuffer>): MDD {
    if (data.byteLength > DEFAULT_MAXIMUM_BYTES)
      throw new RangeError("MDD exceeds input limit.");
    return cache(
      parseMdd(
        ArrayBuffer.isView(data)
          ? data.buffer.slice(
              data.byteOffset,
              data.byteOffset + data.byteLength,
            )
          : data,
      ),
    );
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return cache(await assets.load(url, createMddLoader(), options));
  }
}
