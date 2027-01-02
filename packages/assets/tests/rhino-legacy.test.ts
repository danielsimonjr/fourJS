import { FourError } from "@fourjs/core";
import { expect, it, vi } from "vitest";
import { createRhinoLoader } from "../src/rhino.js";
import { RhinoArchiveReader, rhinoCrc32 } from "../src/rhino-archive.js";
import { rhinoSha1 } from "../src/rhino-sha1.js";
import {
  rhinoComponentName,
  rhinoUniqueNames,
  trimRhinoText,
} from "../src/rhino-text.js";
import { rhinoFixture } from "./rhino-fixture.js";
import {
  archive,
  bytes,
  chunk,
  f64,
  legacyAttributes,
  lightRecord,
  object,
  objectRecord,
  string,
  u32,
  uuid,
} from "./rhino-writer.js";

const parse = (file: ArrayBuffer) => createRhinoLoader().parse(file);
const OLD = (first: string) => `${first}-59e1-11d4-8018-0010830122f0`;
const CURVE = (first: string) => `${first}-e947-11d3-bfe5-0010830122f0`;
const POINT = "c3101a1d-f157-11d3-bfe7-0010830122f0";
const LIGHT = "85a08513-f383-11d3-bfe7-0010830122f0";
const A = "11111111-1111-4111-8111-111111111111",
  B = "22222222-2222-4222-8222-222222222222";
const point = object(POINT, [0x10], f64(1, 2, 3));

it("converts Rhino 2 annotations and repairs missing or repeated identifiers", () => {
  const { objects, skipped, layers } = parse(
    archive({
      objects: [
        objectRecord(
          object(OLD("8bd94e19"), [0x10], f64(1, 2, 3), string("Old")),
          legacyAttributes({ id: A, name: "(dot", mode: 1 }),
        ),
        objectRecord(
          object(OLD("8bd94e1a"), [0x10], f64(0, 0, 0, 4, 5, 6)),
          legacyAttributes({ id: A }),
        ),
        objectRecord(point),
        objectRecord(
          object(A, [0x10]),
          legacyAttributes({ id: B, name: "Unknown" }),
        ),
      ],
    }),
  );
  expect(objects[0]).toMatchObject({
    id: A,
    name: "^(dot",
    visible: false,
    textDot: { text: "Old", fontFace: "Arial", fontHeight: 14 },
  });
  expect(objects[1].primitives).toEqual([
    {
      mode: "lines",
      positions: Float32Array.of(0, 0, 0, 4, 5, 6),
      indices: Uint32Array.of(0, 1),
    },
  ]);
  expect(objects[2]).toMatchObject({ name: "", visible: true });
  expect(new Set(objects.map((o) => o.id)).size).toBe(3);
  expect(skipped).toEqual([B]);
  expect(layers).toEqual([]);
});

it("reads curves of every early identifier and skips composites with foreign segments", () => {
  const line = object(
    CURVE("4ed7d4db"),
    [0x10],
    f64(0, 0, 0, 1, 1, 1, 0, 1),
    u32(3),
  );
  const composite = (...segments: Uint8Array[]) => [
    bytes(
      [0x10],
      u32(segments.length, 0, 0),
      new Uint8Array(48),
      u32(segments.length + 1),
      f64(...Array.from({ length: segments.length + 1 }, (_, i) => i)),
    ),
    ...segments.map((nested) => ({ nested })),
  ];
  const nurbs = bytes(
    [0x10],
    u32(3, 0, 2, 2, 0, 0),
    new Uint8Array(48),
    u32(2),
    f64(0, 1),
    u32(2),
    f64(1, 2, 3, 4, 5, 6),
  );
  const early = (
    first: string,
    rest: string,
    ...data: Parameters<typeof object>[1][]
  ) => objectRecord(object(`${first}-${rest}-0010830122f0`, ...data));
  const read = (...objects: Uint8Array[]) => parse(archive({ objects }));
  const { objects } = read(
    early("ef638317", "154b-11d4-8000", ...composite(line, line)),
    early("5eaf1119", "0b51-11d4-bffe", nurbs),
    early("76a709d5", "1550-11d4-8000", nurbs),
  );
  expect(objects.map((o) => o.primitives.length)).toEqual([2, 1, 1]);
  expect([...objects[2].primitives[0].positions]).toEqual([1, 2, 3, 4, 5, 6]);
  // A curve proxy refers to a curve that the archive does not contain.
  const proxy = object(CURVE("4ed7d4d9"), [0x10]);
  const mixed = read(
    objectRecord(object(CURVE("4ed7d4e0"), ...composite(line, proxy))),
  );
  expect(mixed.objects).toEqual([]);
  expect(mixed.skipped).toHaveLength(1);
});

it("identifies light table records by their light and derives hot spots from exponents", () => {
  const light = (
    [major, minor]: [number, number],
    style: number,
    degrees: number,
    exponent: number,
    hotSpot: number,
    id = B,
    intensity = 2,
    x = 1,
  ) =>
    object(
      LIGHT,
      [major * 16 + minor],
      u32(1, style),
      f64(intensity, 0),
      [0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0],
      f64(0, 0, -1, x, 2, 3, degrees, exponent),
      f64(1, 0, 0, 1),
      u32(0),
      uuid(id),
      string("Lamp"),
      minor > 0 ? f64(1, 0, 0, 0, 1, 0) : [],
      minor > 1 ? f64(hotSpot) : [],
    );
  const NIL = "00000000-0000-0000-0000-000000000000";
  const spots = [
    light([1, 0], 9, 45, 32, 0),
    light([1, 2], 9, 45, 70000, -1),
    light([1, 2], 9, 45, 0, -1),
    light([1, 2], 9, 120, 5, 2),
    light([1, 2], 9, 45, 1e-4, -1),
    light([1, 2], 9, 45, 0.5, -1),
    light([1, 2], 9, 45, 20, -1),
  ];
  const attributes = legacyAttributes({ id: A, name: "Attribute name" });
  const file = archive({
    lights: [
      ...spots.map((spot) => lightRecord(spot, attributes)),
      lightRecord(light([1, 2], 7, 0, 0, 0, NIL), attributes),
      lightRecord(light([1, 2], 6, 0, 0, 0), attributes),
    ],
  });
  const { objects, skipped } = parse(file);
  expect(objects[0]).toMatchObject({ id: B, name: "Lamp" });
  expect(objects[7]).toMatchObject({ id: A, light: { type: "directional" } });
  expect(skipped).toHaveLength(1);
  const hot = objects.flatMap(({ light }) =>
    light?.type === "spot" ? [light.hotSpot] : [],
  );
  expect(hot.slice(0, 6)).toEqual([0.75, 0, 1, 1, 1, 1]);
  // cos(fraction * 45 degrees) ** 20 is 1 / sqrt(2).
  expect(Math.cos((hot[6] * Math.PI) / 4) ** 20).toBeCloseTo(Math.SQRT1_2);
  for (const broken of [
    light([2, 0], 9, 45, 0, 0),
    light([1, 2], 9, NaN, 0, 0),
    light([1, 2], 9, 45, 0, 0, B, -1),
    light([1, 2], 9, 45, 0, 0, B, 2, Infinity),
  ])
    expect(() =>
      parse(archive({ lights: [lightRecord(broken, attributes)] })),
    ).toThrow(/3DM (light|spot)/);
});

it("accepts an OLE wrapper and refuses unknown or empty layouts", () => {
  const file = archive({ objects: [objectRecord(point)] });
  const wrapped = bytes(new Uint8Array(77), new Uint8Array(file)).buffer;
  expect(parse(wrapped).objects).toHaveLength(1);
  const versions = (version: string) =>
    parse(archive({ objects: [objectRecord(point)] }, version));
  // Version 1 files from the first Rhino 2 betas already had tables.
  for (const version of ["1", "X", "4", "5"])
    expect(versions(version).objects).toHaveLength(1);
  for (const version of ["55", "100"])
    expect(() => versions(version)).toThrow(/version \d+ is not supported/);
  for (const version of ["0", "two"])
    expect(() => versions(version)).toThrow(/Invalid 3DM archive/);
  expect(() => parse(archive({}, "1"))).toThrow(/Rhino 1/);
  expect(() =>
    parse(
      bytes(
        new Uint8Array(archive({ objects: [] })).subarray(0, -40),
        chunk(5, u32(0)),
      ).buffer,
    ),
  ).toThrow(FourError);
});

it("replaces a proxy mesh with its SubD unless the mesh was edited", () => {
  const file = rhinoFixture("subd_v5");
  const faces = (data: ArrayBuffer, subdivisionLevel: number) =>
    createRhinoLoader({ subdivisionLevel }).parse(data).objects[0].primitives[0]
      .indices!.length / 3;
  const cage = faces(file, 0);
  expect(faces(file, 1)).toBe(cage * 4);
  // SHA-1 vectors from FIPS 180.
  const hex = (text: string) =>
    Buffer.from(rhinoSha1(Buffer.from(text))).toString("hex");
  expect(hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
  expect(hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
    "84983e441c3bd26ebaae4aa1f95129e5e54670f1",
  );
  // Break the stored fingerprint, whose chunk is the last with a 20-byte digest.
  const digest = bytes(u32(0x40008000, 32, 0, 1, 0));
  const at = Buffer.from(file).lastIndexOf(digest);
  expect(at).toBeGreaterThan(0);
  const edited = new Uint8Array(file.slice(0));
  edited[at + 25] ^= 1;
  const start = at + 12,
    end = start + 28;
  edited.set(u32(rhinoCrc32(edited, start, end)), end);
  expect(faces(edited.buffer, 0)).toBe(faces(edited.buffer, 3));
});

it("trims names like openNURBS and drops unusable ones", () => {
  expect(trimRhinoText(" \t\u00a0a b\u2009\u0085")).toBe("a b");
  expect(trimRhinoText("a \0 b")).toBe("a");
  expect(trimRhinoText(" \n")).toBe("");
  expect(rhinoComponentName(" plain ", false)).toBe("plain");
  expect(rhinoComponentName("a\u0007b", true)).toBe("");
  expect(rhinoComponentName("{a", true)).toBe("^{a");
  expect(rhinoComponentName("{a", false)).toBe("");
});

it("names layers like openNURBS when siblings share a name", () => {
  const NIL = "00000000-0000-0000-0000-000000000000";
  const unique = rhinoUniqueNames("Layer");
  const root = ["", "A 02", "a", "A", "A", "01", "01", "Layer"];
  expect(root.map((name) => unique(name, NIL))).toEqual(
    // Recorded from rhino3dm 9.2.0.
    ["Layer 01", "A 02", "a", "A 01", "A 03", "01", "Layer 02", "Layer"],
  );
  const child = ["A 04", "A 04", "A 04", "b-", "b-"];
  expect(child.map((name) => unique(name, A))).toEqual([
    ...["A 04", "A 04 01", "A 04 01 11"],
    ...["b-", "b- 01"],
  ]);
  // Many equal names must not make the search quadratic.
  const many = rhinoUniqueNames("Layer");
  let last = "";
  for (let i = 0; i < 200_000; i++) last = many("Same", NIL);
  expect(last).toBe("Same 199999");
});

/** Finds every chunk that a decode visits, so that edits can renew checksums. */
function chunksOf(file: ArrayBuffer) {
  interface Visit {
    start: number;
    end: number;
    checked: boolean;
    nested: [start: number, end: number][];
  }
  const visits: Visit[] = [],
    open: Visit[] = [];
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its receiver below
  const original = RhinoArchiveReader.prototype.chunk;
  const spy = vi
    .spyOn(RhinoArchiveReader.prototype, "chunk")
    .mockImplementation(function chunk(this: RhinoArchiveReader, code, read) {
      const before = this.offset;
      const result = original.call(this, code, (header) => {
        const { offset: start, end } = this;
        const checked =
          header.typecode < 0x80000000 && (header.typecode & 0x8000) !== 0;
        const visit: Visit = { start, end, checked, nested: [] };
        visits.push(visit);
        open.push(visit);
        try {
          return read(header);
        } finally {
          open.pop();
        }
      });
      open.at(-1)?.nested.push([before, this.offset]);
      return result;
    });
  try {
    parse(file);
  } finally {
    spy.mockRestore();
  }
  return visits;
}

// Give each archive its own test budget. The seeds retain the original
// sequence starting at 3, with four random draws per iteration.
for (const [name, initialSeed] of [
  ["variants_v2", 3],
  ["variants_v5", 162641351],
  ["variants_v8", 1951682984],
  ["scene_lights", 1349139211],
  ["scene_text", 1935076846],
  ["subd_v5", 39637738],
  ["subd_v6", 745170640],
] as const) {
  it(`answers every damaged field in ${name} with a result or a refusal`, () => {
    let seed: number = initialSeed;
    const random = (limit: number) =>
      (seed = (seed * 48271) % 2147483647) % limit;
    const values = [0, 1, 2, 3, 0x7f, 0x80, 0xfe, 0xff];
    let refused = 0;
    const loader = createRhinoLoader({ maximumDecodedBytes: 1 << 24 });
    // Truncations and one-byte edits can recur, especially writes of the
    // original value. Parse each distinct input once and count every draw.
    const outcomes = new Map<string, string | null>();
    const attempt = (key: string, file: Uint8Array<ArrayBuffer>) => {
      let outcome = outcomes.get(key);
      if (outcome === undefined) {
        try {
          loader.parse(file.buffer);
          outcome = null;
        } catch (error) {
          if (!(error instanceof FourError)) throw error;
          outcome = error.code;
        }
        outcomes.set(key, outcome);
      }
      if (outcome !== null) {
        expect(outcome).toBe("UNTRUSTED_INPUT_REJECTED");
        refused++;
      }
    };
    const file = new Uint8Array(rhinoFixture(name));
    const visits = chunksOf(file.buffer).filter((v) => v.end > v.start);
    for (let n = 0; n < 400; n++) {
      const length = random(file.length);
      attempt(`prefix/${length}`, file.slice(0, length));
      // Small chunks hold the counts and versions that steer the decoder.
      const { start, end, checked, nested } = visits[random(visits.length)];
      const damaged = file.slice();
      const at = start + random(Math.min(end - start, n % 2 ? 16 : 200));
      damaged[at] = values[random(values.length)];
      if (checked) {
        let crc = 0,
          from = start;
        for (const [before, after] of [...nested, [end, end]]) {
          if (before < from) continue;
          crc = rhinoCrc32(damaged, from, before, crc);
          from = after;
        }
        damaged.set(u32(crc), end);
      }
      const changed = damaged[at] === file[at] ? "" : `${at}/${damaged[at]}`;
      const checksum = checked ? damaged.subarray(end, end + 4) : [];
      const suffix = checksum.every((v, i) => v === file[end + i])
        ? ""
        : `/${end}/${checksum.join(",")}`;
      attempt(changed + suffix, damaged);
    }
    expect(refused).toBeGreaterThan(400);
  });
}
