import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import { DEFAULT_MAXIMUM_BYTES, type AssetLoader } from "./asset-manager.js";

/** A BVH motion channel in the order it occurs in each frame. */
export type BvhChannel =
  | "Xposition"
  | "Yposition"
  | "Zposition"
  | "Xrotation"
  | "Yrotation"
  | "Zrotation";

/** One preorder joint. End sites are unnamed terminal bones with no channels. */
export interface BvhJoint {
  readonly name: string;
  readonly parent: number | null;
  readonly endSite: boolean;
  readonly offset: readonly [number, number, number];
  readonly channels: readonly BvhChannel[];
  readonly channelOffset: number;
}

/** A BVH hierarchy and its interleaved frame-major channel samples. Rotation is in degrees. */
export interface BvhAsset {
  readonly joints: readonly BvhJoint[];
  readonly frameCount: number;
  readonly frameTime: number;
  readonly channelCount: number;
  readonly samples: Float64Array;
}

const validChannels = new Set<string>([
  "Xposition",
  "Yposition",
  "Zposition",
  "Xrotation",
  "Yrotation",
  "Zrotation",
]);

function invalid(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "bvh" },
  });
}

/** Reads hierarchy and motion without recursion or allocating from unchecked frame declarations. */
export function parseBvh(source: string): BvhAsset {
  const tokens = /[^\s{}]+|[{}]/g;
  const next = (): string =>
    tokens.exec(source)?.[0] ?? invalid("Unexpected end of BVH.");
  function expect(value: string): void {
    if (next() !== value) invalid(`Expected BVH token ${value}.`);
  }
  function numeric(): number {
    const token = next();
    const value = Number(token);
    if (!Number.isFinite(value)) invalid("Expected a finite BVH number.");
    return value;
  }
  expect("HIERARCHY");
  expect("ROOT");
  const joints: BvhJoint[] = [];
  const parents: number[] = [];
  let channelCount = 0;
  function joint(parent: number | null, endSite: boolean): void {
    let name = next();
    if (endSite) {
      if (name !== "Site") invalid("Expected End Site.");
      name = "ENDSITE";
    } else if (["{", "}", ":"].includes(name))
      invalid("Expected a BVH joint name.");
    expect("{");
    expect("OFFSET");
    const offset: [number, number, number] = [numeric(), numeric(), numeric()];
    const channels: BvhChannel[] = [];
    if (!endSite) {
      expect("CHANNELS");
      const count = numeric();
      if (!Number.isInteger(count) || count < 0 || count > 6)
        invalid("Invalid BVH channel count.");
      for (let index = 0; index < count; index++) {
        const channel = next() as BvhChannel;
        if (!validChannels.has(channel) || channels.includes(channel))
          invalid("Invalid or repeated BVH channel.");
        channels.push(channel);
      }
    }
    parents.push(joints.length);
    joints.push({
      name,
      parent,
      endSite,
      offset,
      channels,
      channelOffset: channelCount,
    });
    channelCount += channels.length;
  }
  joint(null, false);
  while (parents.length) {
    const word = next();
    if (word === "}") parents.pop();
    else {
      const parent = parents[parents.length - 1];
      if (joints[parent].endSite || (word !== "JOINT" && word !== "End"))
        invalid("Invalid BVH child declaration.");
      joint(parent, word === "End");
    }
  }
  expect("MOTION");
  function label(name: string): void {
    const token = next();
    if (token === name) expect(":");
    else if (token !== name + ":") invalid(`Expected BVH ${name} label.`);
  }
  label("Frames");
  const frameCount = numeric();
  expect("Frame");
  label("Time");
  const frameTime = numeric();
  const sampleCount = frameCount * channelCount;
  if (
    !Number.isSafeInteger(frameCount) ||
    frameCount < 1 ||
    !(frameTime > 0) ||
    !Number.isFinite(frameTime * (frameCount - 1)) ||
    sampleCount > (source.length - tokens.lastIndex + 1) / 2
  )
    invalid("Invalid BVH motion dimensions or timing.");
  const samples = new Float64Array(sampleCount);
  for (let i = 0; i < samples.length; i++) samples[i] = numeric();
  if (tokens.exec(source)) invalid("Unexpected trailing BVH motion values.");
  return { joints, frameCount, frameTime, channelCount, samples };
}

/** Loads text-form Biovision Hierarchy motion capture from an asset response. */
export function createBvhLoader(
  options: { readonly maximumBytes?: number } = {},
): AssetLoader<BvhAsset> {
  const maximum = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(maximum) || maximum < 1)
    throw new RangeError("BVH maximumBytes must be a positive safe integer.");
  return {
    name: "bvh",
    async load(response) {
      const bytes = await readBoundedBytes(response, maximum, () =>
        invalid("BVH file exceeds the maximum size."),
      );

      return parseBvh(new TextDecoder().decode(bytes));
    },
  };
}
