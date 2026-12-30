import {
  createPdbLoader,
  type PdbAsset,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { linearToSrgb } from "@fourjs/math";
import { BufferGeometry } from "../../geometry.js";
import { ModelLoader, geometryWithRgb } from "./geometry-loader.js";

/** Position in ångströms, display color in sRGB bytes and element symbol. */
export type PDBAtom = [
  number,
  number,
  number,
  [number, number, number],
  string,
];
/** Atom positions, molecular bonds and element details for a selected model. */
export interface PDB {
  geometryAtoms: BufferGeometry;
  geometryBonds: BufferGeometry;
  json: { atoms: PDBAtom[] };
}

// A native indexed bond expands to six floats. Limit the decoded source
// before allocating its map or any of the compatibility arrays.
const maximumDecodedBytes = 16 * 1024 * 1024;
function molecule(asset: PdbAsset): PDB {
  const { positions, colors } = asset.atoms;
  const channel = (i: number) => Math.round(linearToSrgb(colors[i]) * 255);
  const atoms = asset.elements.map((name, i): PDBAtom => [
    positions[3 * i],
    positions[3 * i + 1],
    positions[3 * i + 2],
    [channel(4 * i), channel(4 * i + 1), channel(4 * i + 2)],
    name,
  ]);
  // CONECT refers to file serials. The native decoder resolves unordered
  // serials and reciprocal links before we expand independent endpoint pairs.
  const { indices } = asset.bonds;
  const endpoints = new Float32Array(3 * indices.length);
  for (let i = 0; i < indices.length; i++) {
    const source = 3 * indices[i];
    endpoints[3 * i] = positions[source];
    endpoints[3 * i + 1] = positions[source + 1];
    endpoints[3 * i + 2] = positions[source + 2];
  }
  const geometryAtoms = geometryWithRgb(new NativeGeometry(asset.atoms));
  try {
    const geometryBonds = new BufferGeometry(
      new NativeGeometry({ mode: "lines", positions: endpoints }),
    );
    return { geometryAtoms, geometryBonds, json: { atoms } };
  } catch (error) {
    geometryAtoms.dispose();
    throw error;
  }
}

/** Read a molecular model into linear-RGB points and unindexed bond segments. */
export class PDBLoader extends ModelLoader<PDB> {
  /** Select a PDB MODEL serial. Defaults to the first model. */
  model?: number;
  parse(text: string): PDB {
    return molecule(
      createPdbLoader({ model: this.model, maximumDecodedBytes }).parse(text),
    );
  }
  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    return molecule(
      await assets.load(
        url,
        createPdbLoader({ model: this.model, maximumDecodedBytes }),
        options,
      ),
    );
  }
  protected discard(model: PDB) {
    model.geometryAtoms.dispose();
    model.geometryBonds.dispose();
  }
}
