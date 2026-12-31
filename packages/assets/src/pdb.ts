import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  linearMeshChannel,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Atom serials, element symbols, linear RGBA point colors, and indexed bond segments. */
export interface PdbAsset {
  readonly serials: Uint32Array;
  readonly elements: readonly string[];
  readonly atoms: {
    readonly mode: "points";
    readonly positions: Float32Array;
    readonly colors: Float32Array;
  };
  readonly bonds: {
    readonly mode: "lines";
    readonly positions: Float32Array;
    readonly indices: Uint32Array;
  };
}
/** Selects a PDB MODEL serial; the default is the first model in the file. */
export interface PdbLoaderOptions extends MeshLoaderOptions {
  readonly model?: number;
}

// CPK/Jmol element colors, encoded in sRGB.
const palette: Readonly<Record<string, number>> = {
  h: 0xffffff,
  he: 0xd9ffff,
  li: 0xcc80ff,
  be: 0xc2ff00,
  b: 0xffb5b5,
  c: 0x909090,
  n: 0x3050f8,
  o: 0xff0d0d,
  f: 0x90e050,
  ne: 0xb3e3f5,
  na: 0xab5cf2,
  mg: 0x8aff00,
  al: 0xbfa6a6,
  si: 0xf0c8a0,
  p: 0xff8000,
  s: 0xffff30,
  cl: 0x1ff01f,
  ar: 0x80d1e3,
  k: 0x8f40d4,
  ca: 0x3dff00,
  sc: 0xe6e6e6,
  ti: 0xbfc2c7,
  v: 0xa6a6ab,
  cr: 0x8a99c7,
  mn: 0x9c7ac7,
  fe: 0xe06633,
  co: 0xf090a0,
  ni: 0x50d050,
  cu: 0xc88033,
  zn: 0x7d80b0,
  ga: 0xc28f8f,
  ge: 0x668f8f,
  as: 0xbd80e3,
  se: 0xffa100,
  br: 0xa62929,
  kr: 0x5cb8d1,
  rb: 0x702eb0,
  sr: 0x00ff00,
  y: 0x94ffff,
  zr: 0x94e0e0,
  nb: 0x73c2c9,
  mo: 0x54b5b5,
  tc: 0x3b9e9e,
  ru: 0x248f8f,
  rh: 0x0a7d8c,
  pd: 0x006985,
  ag: 0xc0c0c0,
  cd: 0xffd98f,
  in: 0xa67573,
  sn: 0x668080,
  sb: 0x9e63b5,
  te: 0xd47a00,
  i: 0x940094,
  xe: 0x429eb0,
  cs: 0x57178f,
  ba: 0x00c900,
  la: 0x70d4ff,
  ce: 0xffffc7,
  pr: 0xd9ffc7,
  nd: 0xc7ffc7,
  pm: 0xa3ffc7,
  sm: 0x8fffc7,
  eu: 0x61ffc7,
  gd: 0x45ffc7,
  tb: 0x30ffc7,
  dy: 0x1fffc7,
  ho: 0x00ff9c,
  er: 0x00e675,
  tm: 0x00d452,
  yb: 0x00bf38,
  lu: 0x00ab24,
  hf: 0x4dc2ff,
  ta: 0x4da6ff,
  w: 0x2194d6,
  re: 0x267dab,
  os: 0x266696,
  ir: 0x175487,
  pt: 0xd0d0e0,
  au: 0xffd123,
  hg: 0xb8b8d0,
  tl: 0xa6544d,
  pb: 0x575961,
  bi: 0x9e4fb5,
  po: 0xab5c00,
  at: 0x754f45,
  rn: 0x428296,
  fr: 0x420066,
  ra: 0x007d00,
  ac: 0x70abfa,
  th: 0x00baff,
  pa: 0x00a1ff,
  u: 0x008fff,
  np: 0x0080ff,
  pu: 0x006bff,
  am: 0x545cf2,
  cm: 0x785ce3,
  bk: 0x8a4fe3,
  cf: 0xa136d4,
  es: 0xb31fd4,
  fm: 0xb31fba,
  md: 0xb30da6,
  no: 0xbd0d87,
  lr: 0xc70066,
  rf: 0xcc0059,
  db: 0xd1004f,
  sg: 0xd90045,
  bh: 0xe00038,
  hs: 0xe6002e,
  mt: 0xeb0026,
  ds: 0xeb0026,
  rg: 0xeb0026,
  cn: 0xeb0026,
  uut: 0xeb0026,
  uuq: 0xeb0026,
  uup: 0xeb0026,
  uuh: 0xeb0026,
  uus: 0xeb0026,
  uuo: 0xeb0026,
  nh: 0xeb0026,
  fl: 0xeb0026,
  mc: 0xeb0026,
  lv: 0xeb0026,
  ts: 0xeb0026,
  og: 0xeb0026,
};

function reject(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "pdb" },
  });
}
function serial(field: string): number {
  const token = field.trim();
  if (!/^\d+$/.test(token) || Number(token) < 1)
    reject("Invalid PDB serial number.");
  return Number(token);
}
function coordinate(field: string): number {
  const token = field.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(token))
    reject("Invalid PDB atom coordinate.");
  return Number(token);
}

/** Decode PDB ATOM/HETATM coordinates in ångströms and unique undirected CONECT bonds. */
export function createPdbLoader(
  options: PdbLoaderOptions = {},
): AssetLoader<PdbAsset> & {
  /** Parse a PDB text document using the same model and allocation limits as load(). */
  parse(text: string): PdbAsset;
} {
  const settings = meshLoaderSettings(options, "PDB");
  if (
    options.model !== undefined &&
    (!Number.isSafeInteger(options.model) || options.model < 1)
  )
    throw new RangeError("PDB model must be a positive integer.");
  const loader: AssetLoader<PdbAsset> & { parse(text: string): PdbAsset } = {
    name: "pdb",
    async load(response) {
      const bytes = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => reject("PDB exceeds maximumBytes."),
      );

      if (!settings.decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "PDB requires a text decoder.",
        );
      return loader.parse(settings.decode(bytes));
    },
    parse(text: string): PdbAsset {
      if (typeof text !== "string" || text.length > settings.maximumBytes)
        reject("PDB exceeds maximumBytes.");
      // Respect the encoded-byte limit on non-ASCII metadata as well.
      let length = text.length;
      for (let i = 0; i < text.length; i++) {
        const cp = text.codePointAt(i)!;
        if (cp >= 65536) {
          length += 2;
          i++;
        } else if (cp >= 2048) length += 2;
        else if (cp >= 128) length++;
        if (length > settings.maximumBytes) reject("PDB exceeds maximumBytes.");
      }
      const positions: number[] = [],
        colors: number[] = [],
        elements: string[] = [],
        serials: number[] = [];
      const indexBySerial = new Map<number, number>();
      const connections = new Map<number, number>();
      let model: number | undefined,
        selected = options.model,
        sawModel = false,
        foundModel = false,
        allocated = 0;
      function reserve(bytes: number) {
        allocated += bytes;
        if (allocated > settings.maximumDecodedBytes)
          reject("PDB exceeds maximumDecodedBytes.");
      }
      for (let start = 0; start < text.length;) {
        const newline = text.indexOf("\n", start);
        const end = newline === -1 ? text.length : newline;
        const row = text.slice(start, end);
        start = end + 1;
        const record = row.slice(0, 6).trim();
        if (record === "MODEL") {
          model = serial(row.slice(10, 14));
          selected ??= model;
          sawModel = true;
          foundModel ||= model === selected;
        } else if (record === "ENDMDL") model = undefined;
        else if (record === "ATOM" || record === "HETATM") {
          if (sawModel && model !== selected) continue;
          const id = serial(row.slice(6, 11));
          if (indexBySerial.has(id))
            reject("Duplicate PDB atom serial in model.");
          reserve(32);
          indexBySerial.set(id, serials.length);
          serials.push(id);
          positions.push(
            coordinate(row.slice(30, 38)),
            coordinate(row.slice(38, 46)),
            coordinate(row.slice(46, 54)),
          );
          const name = row.slice(12, 16);
          const raw =
            row.slice(76, 78).trim() ||
            (/^[\d ]/.test(name) ? name.slice(1, 2) : name.slice(0, 2)).trim();
          const key = raw.toLowerCase();
          if (!/^[a-z]{1,2}$/.test(key)) reject("Invalid PDB element.");
          elements.push(key[0].toUpperCase() + key.slice(1));
          const rgb = palette[key] ?? 0xff1493;
          colors.push(
            linearMeshChannel((rgb >>> 16) / 255),
            linearMeshChannel(((rgb >>> 8) & 255) / 255),
            linearMeshChannel((rgb & 255) / 255),
            1,
          );
        } else if (
          record === "CONECT" &&
          (model === undefined || model === selected)
        ) {
          const from = serial(row.slice(6, 11));
          for (let i = 11; i < 31; i += 5) {
            const field = row.slice(i, i + 5);
            if (!field.trim() || /^0+$/.test(field.trim())) continue;
            const to = serial(field);
            const key = Math.min(from, to) * 100000 + Math.max(from, to);
            if (!connections.has(key)) {
              reserve(8);
              connections.set(key, from * 100000 + to);
            }
          }
        }
      }
      if (
        options.model !== undefined &&
        !(sawModel ? foundModel : options.model === 1)
      )
        reject("PDB model does not exist.");
      const indices = new Uint32Array(connections.size * 2);
      let i = 0;
      for (const key of connections.values()) {
        const first = indexBySerial.get(Math.floor(key / 100000)),
          second = indexBySerial.get(key % 100000);
        if (first === undefined || second === undefined)
          reject("PDB bond references a missing atom.");
        indices[i++] = first;
        indices[i++] = second;
      }
      const vertices = Float32Array.from(positions);
      return {
        atoms: {
          mode: "points",
          positions: vertices,
          colors: Float32Array.from(colors),
        },
        bonds: { mode: "lines", positions: vertices, indices },
        elements,
        serials: Uint32Array.from(serials),
      };
    },
  };
  return loader;
}
