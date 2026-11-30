import { inflateBlock, unfilter, decodeRle, rejectExr } from "./exr-block.js";
import { decodeDwaGroup, type DwaChannel } from "./exr-dwa-dct.js";
import { decodeExrHuffman } from "./exr-huffman.js";
import { planeRow, type ExrPlane } from "./exr-layout.js";

interface Rule {
  scheme: number;
  csc: number;
}
const unknown: Rule = { scheme: 0, csc: -1 };

/** Reads the serialized DWA v2 suffix classifier, including its case-insensitive flag. */
function readRules(
  bytes: Uint8Array,
  end: number,
  channels: readonly DwaChannel[],
) {
  const rules = channels.map(() => unknown);
  const names = channels.map((c) => c.name.slice(c.name.lastIndexOf(".") + 1));
  for (let at = 90; at < end;) {
    const start = at;
    while (at < end && bytes[at]) at++;
    if (at === start || at - start > 128 || at + 3 > end)
      rejectExr("Invalid OpenEXR DWA rule.");
    const suffix = String.fromCharCode(...bytes.subarray(start, at)),
      flags = bytes[++at],
      type = bytes[++at];
    at++;
    const csc = (flags >> 4) - 1,
      scheme = (flags >> 2) & 3;
    if (
      type > 2 ||
      csc > 2 ||
      scheme > 2 ||
      (scheme === 1 && type === 0) ||
      (csc !== -1 && scheme !== 1)
    )
      rejectExr("Unsupported OpenEXR DWA channel rule.");
    for (let i = 0; i < channels.length; i++) {
      if (
        channels[i].type === type &&
        (flags & 1
          ? names[i].toLowerCase() === suffix.toLowerCase()
          : names[i] === suffix)
      )
        rules[i] = { scheme, csc };
    }
  }
  return rules;
}

/** Lossy colors, alpha byte planes, and untouched auxiliary channels used in DWA v0/v1. */
function legacyRule(suffix: string, type: number): Rule {
  const name = suffix.toLowerCase();
  if (name === "a") return { scheme: 2, csc: -1 };
  if (type !== 0) {
    const csc = [
      ["r", "red"],
      ["g", "grn", "green"],
      ["b", "blu", "blue"],
    ].findIndex((names) => names.includes(name));
    if (csc >= 0 || ["y", "ry", "by"].includes(name)) return { scheme: 1, csc };
  }
  return unknown;
}

/** Decodes OpenEXR DWAA/DWAB payloads, bounding stream counters against actual channel planes before allocation. */
export async function decodeExrDwa(
  bytes: Uint8Array,
  planes: readonly ExrPlane[],
  channels: readonly DwaChannel[],
  rawSize: number,
  budget: number,
) {
  if (bytes.length < 88) rejectExr("Truncated OpenEXR DWA header.");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fields = Array.from({ length: 11 }, (_, i) =>
    Number(header.getBigUint64(i * 8, true)),
  );
  if (!fields.every(Number.isSafeInteger))
    rejectExr("Invalid OpenEXR DWA counter.");
  const [
    version,
    uncRaw,
    uncSize,
    acSize,
    dcSize,
    rleSize,
    rleEncoded,
    rleRaw,
    acCount,
    dcCount,
    acMode,
  ] = fields;
  if (version > 2 || acMode > 1 || (version === 2 && bytes.length < 90))
    rejectExr("Unsupported OpenEXR DWA header.");
  let at = 88;
  if (version === 2) at += header.getUint16(88, true);
  if (
    (version === 2 && at < 90) ||
    at + uncSize + acSize + dcSize + rleSize !== bytes.length
  )
    rejectExr("Invalid OpenEXR DWA stream extents.");
  const rules =
    version === 2
      ? readRules(bytes, at, channels)
      : channels.map((c) =>
          legacyRule(c.name.slice(c.name.lastIndexOf(".") + 1), c.type),
        );
  const sets = new Map<string, number[]>(),
    rawCounts = [0, 0, 0];
  let blocks = 0;
  channels.forEach((channel, i) => {
    const dot = channel.name.lastIndexOf(".") + 1,
      prefix = channel.name.slice(0, dot);
    const rule = rules[i];
    const plane = planes[i];
    rawCounts[rule.scheme] += plane.width * plane.rows * plane.size;
    if (rule.scheme === 1)
      blocks += Math.ceil(plane.width / 8) * Math.ceil(plane.rows / 8);
    if (rule.csc !== -1) {
      let set = sets.get(prefix);
      if (!set) {
        set = [-1, -1, -1];
        sets.set(prefix, set);
      }
      set[rule.csc] = i;
    }
  });
  if (
    uncRaw !== rawCounts[0] ||
    rleRaw !== rawCounts[2] ||
    dcCount !== blocks ||
    acCount < blocks ||
    acCount > blocks * 63 ||
    rleEncoded > 2 * rleRaw ||
    Boolean(uncRaw) !== Boolean(uncSize) ||
    Boolean(acCount) !== Boolean(acSize) ||
    Boolean(dcCount) !== Boolean(dcSize) ||
    Boolean(rleRaw) !== Boolean(rleSize) ||
    Boolean(rleRaw) !== Boolean(rleEncoded)
  )
    rejectExr("Invalid OpenEXR DWA stream counts.");
  // Include the output, compressed stream copies, inflated byte planes, AC/DC
  // storage, Huffman prefix tree and constant-sized inverse-transform scratch.
  if (
    rawSize +
      bytes.length +
      uncRaw +
      rleRaw +
      rleEncoded +
      2 * acCount +
      4 * dcCount +
      2048 +
      (acSize && acMode === 0 ? 1024 * 1024 : 0) >
    budget
  )
    rejectExr("OpenEXR DWA decoded byte limit exceeded.");
  function take(length: number) {
    const start = at;
    at += length;
    return bytes.subarray(start, at);
  }
  const unknownBytes = uncSize
    ? await inflateBlock(take(uncSize), uncRaw)
    : new Uint8Array();
  const acSource = take(acSize);
  let ac: Uint16Array;
  if (acSize && acMode === 1)
    ac = new Uint16Array(
      (await inflateBlock(acSource, 2 * acCount)).buffer as ArrayBuffer,
    );
  else {
    ac = new Uint16Array(acCount);
    if (acSize) decodeExrHuffman(acSource, ac);
  }
  const dc = dcSize
    ? new Uint16Array(
        unfilter(await inflateBlock(take(dcSize), 2 * dcCount)).buffer,
      )
    : new Uint16Array();
  const rle = rleSize
    ? decodeRle(await inflateBlock(take(rleSize), rleEncoded), rleRaw)
    : new Uint8Array();
  const raw = new Uint8Array(rawSize),
    out = new DataView(raw.buffer),
    cursor = { ac: 0, dc: 0 };
  const done = new Set<number>();
  for (const set of sets.values()) {
    if (
      !set.every(
        (i) =>
          i >= 0 &&
          channels[i].xSampling === channels[set[0]].xSampling &&
          channels[i].ySampling === channels[set[0]].ySampling,
      )
    )
      continue;
    decodeDwaGroup(set, planes, channels, ac, dc, cursor, out);
    for (const i of set) done.add(i);
  }
  let u = 0,
    r = 0;
  for (let i = 0; i < planes.length; i++) {
    if (done.has(i)) continue;
    if (rules[i].scheme === 1) {
      decodeDwaGroup([i], planes, channels, ac, dc, cursor, out);
      continue;
    }
    const plane = planes[i],
      samples = plane.width * plane.rows,
      rowBytes = plane.width * plane.size;
    for (let y = 0; y < plane.rows; y++) {
      const row = planeRow(plane, y);
      if (rules[i].scheme === 0) {
        raw.set(unknownBytes.subarray(u, u + rowBytes), row);
        u += rowBytes;
      } else
        for (let x = 0; x < plane.width; x++)
          for (let b = 0; b < plane.size; b++)
            raw[row + x * plane.size + b] =
              rle[r + b * samples + y * plane.width + x];
    }
    if (rules[i].scheme === 2) r += samples * plane.size;
  }
  if (cursor.ac !== acCount) rejectExr("Trailing OpenEXR DWA AC coefficients.");
  return raw;
}
