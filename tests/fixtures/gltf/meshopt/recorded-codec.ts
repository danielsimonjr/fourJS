// Stand-ins for meshoptimizer's MeshoptDecoder and MeshoptEncoder. They replay
// byte pairs recorded by tools/reference/record-meshoptimizer.mjs and throw on
// any other input.
import { recordedPage } from "../../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/codec.json" with { type: "json" };

interface View {
  encoded: Uint8Array;
  decoded: Uint8Array;
  count: number;
  stride: number;
  mode: string;
  filter: string;
}

const views = recordedPage(recording)<View[]>("views");

function equal(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function find(description: string, matches: (view: View) => boolean): View {
  const view = views.find(matches);
  if (!view) throw new Error(`No recorded meshopt view: ${description}.`);
  return view;
}

export const MeshoptDecoder = {
  supported: true,
  ready: Promise.resolve(),
  decodeGltfBuffer(
    target: Uint8Array,
    count: number,
    stride: number,
    source: Uint8Array,
    mode: string,
    filter = "NONE",
  ): void {
    const { decoded } = find(
      `${count} ${mode} of ${stride} bytes with filter ${filter}`,
      (view) =>
        view.count === count &&
        view.stride === stride &&
        view.mode === mode &&
        view.filter === filter &&
        equal(view.encoded, source),
    );
    target.set(decoded);
  },
};

export const MeshoptEncoder = {
  ready: Promise.resolve(),
  encodeGltfBuffer(
    source: Uint8Array,
    count: number,
    stride: number,
    mode: string,
    version: number,
  ): Uint8Array {
    const { encoded } = find(
      `${count} ${mode} of ${stride} bytes in version ${version}`,
      (view) =>
        view.count === count &&
        view.stride === stride &&
        view.mode === mode &&
        view.filter === "NONE" &&
        // The low bits of the first byte hold the format version.
        (view.encoded[0] & 15) === version &&
        equal(view.decoded, source),
    );
    return encoded.slice();
  },
};
