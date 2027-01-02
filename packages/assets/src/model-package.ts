import { FourError } from "@fourjs/core";

/** Reports errors in the ZIP container, model parts and build graph. */
export function modelError(format: string, message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: format },
  });
}

/** Read a model XML decimal or exponent without accepting JavaScript-only numeric spellings. */
export function modelDecimal(value: string | undefined): number {
  return value && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)
    ? Number(value)
    : NaN;
}

/** Cumulative allowance for retained geometry, package contents, and working records. */
export class ModelBudget {
  constructor(
    private remaining: number,
    readonly format: string,
  ) {}
  take(n: number): void {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.remaining)
      modelError(this.format, this.format + " exceeds maximumDecodedBytes.");
    this.remaining -= n;
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n >>> 0;
});

/** CRC-32 for ZIP readers and writers, calculated over the uncompressed payload. */
export function modelPartCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Maximum number of directory records accepted in one model ZIP. */
export const maxModelEntries = 4096;

/** Maximum UTF-8 length of a part name in a model ZIP. */
export const maxPartNameBytes = 4096;

/** Reserves UTF-16 storage before decoding XML and charges any expansion from a custom decoder. */
export function decodeModelXml(
  buffer: ArrayBuffer,
  decode: (bytes: ArrayBuffer) => string,
  budget: ModelBudget,
): string {
  budget.take(buffer.byteLength * 2);
  const text = decode(buffer);
  budget.take(Math.max(0, text.length - buffer.byteLength) * 2);
  return text;
}

/** Resolves an OPC part URI inside the package without consulting the network or filesystem. */
export function partPath(
  path: string,
  base: string,
  reject: (message: string) => never,
): string {
  if (!path || /[\\?#:\0]/.test(path))
    reject("Invalid model package part URI.");
  const parts = path.startsWith("/")
    ? []
    : base.split("/").slice(0, -1).filter(Boolean);
  for (const p of path.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!parts.length) reject("model part URI escapes package.");
      parts.pop();
    } else parts.push(p);
  }
  if (!parts.length) reject("Empty model package part URI.");
  return parts.join("/");
}

/** Indexes ordinary ZIP entries and inflates only the requested model, relationships and texture parts. */
export function packageReader(
  bytes: Uint8Array<ArrayBuffer>,
  decode: (data: ArrayBuffer) => string,
  budget: ModelBudget,
) {
  function reject(message: string): never {
    return modelError(budget.format, message);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (n: number) => view.getUint16(n, true),
    u32 = (n: number) => view.getUint32(n, true);
  let end = bytes.length - 22;
  while (
    end >= 0 &&
    bytes.length - end <= 65557 &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (end < 0 || bytes.length - end > 65557) reject("Invalid model ZIP.");
  const u64 = (offset: number): number => {
    const value = Number(view.getBigUint64(offset, true));
    if (!Number.isSafeInteger(value))
      reject("Unrepresentable ZIP64 offset or size.");
    return value;
  };
  let count = u16(end + 10),
    start = u32(end + 16),
    size = u32(end + 12);
  if (end >= 20 && u32(end - 20) === 0x07064b50) {
    const footer = u64(end - 12);
    if (
      u32(end - 16) !== 0 ||
      u32(end - 4) !== 1 ||
      footer + 56 > end - 20 ||
      u32(footer) !== 0x06064b50 ||
      footer + 12 + u64(footer + 4) !== end - 20 ||
      u32(footer + 16) !== 0 ||
      u32(footer + 20) !== 0 ||
      u64(footer + 24) !== u64(footer + 32)
    )
      reject("Invalid or multi-disk ZIP64 directory.");
    count = u64(footer + 32);
    size = u64(footer + 40);
    start = u64(footer + 48);
    end = footer;
  } else if (u16(end + 4) !== 0 || u16(end + 6) !== 0 || u16(end + 8) !== count)
    reject("Multi-disk model ZIP is unsupported.");
  if (count > maxModelEntries || start + size !== end)
    reject("Invalid model ZIP directory.");
  const entries = new Map<
    string,
    {
      offset: number;
      packed: number;
      size: number;
      method: number;
      crc: number;
    }
  >();
  let at = start;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50)
      reject("Malformed ZIP central directory.");
    const nameLength = u16(at + 28),
      next = at + 46 + nameLength + u16(at + 30) + u16(at + 32);
    if (
      next > end ||
      nameLength === 0 ||
      nameLength > maxPartNameBytes ||
      u16(at + 34) ||
      u16(at + 8) & 1
    )
      reject("Invalid or encrypted ZIP entry.");
    const raw = decode(bytes.slice(at + 46, at + 46 + nameLength).buffer);
    if (!raw.endsWith("/")) {
      const name = partPath(raw, "", reject);
      if (name !== raw || entries.has(name))
        reject("Duplicate or noncanonical ZIP part name.");
      let offset = u32(at + 42),
        packed = u32(at + 20),
        length = u32(at + 24);
      if ([offset, packed, length].includes(0xffffffff)) {
        let extra = at + 46 + nameLength;
        const extraEnd = extra + u16(at + 30);
        let found = false;
        while (extra + 4 <= extraEnd) {
          const kind = u16(extra),
            limit = extra + 4 + u16(extra + 2);
          extra += 4;
          if (limit > extraEnd) reject("Invalid ZIP64 extra record.");
          if (kind === 1) {
            const next64 = () => {
              if (extra + 8 > limit) reject("Incomplete ZIP64 metadata.");
              const n = u64(extra);
              extra += 8;
              return n;
            };
            if (length === 0xffffffff) length = next64();
            if (packed === 0xffffffff) packed = next64();
            if (offset === 0xffffffff) offset = next64();
            found = true;
            break;
          }
          extra = limit;
        }
        if (!found) reject("Missing ZIP64 metadata.");
      }
      entries.set(name, {
        offset,
        packed,
        size: length,
        method: u16(at + 10),
        crc: u32(at + 16),
      });
    }
    at = next;
  }
  if (at !== end) reject("Invalid ZIP directory length.");
  const read = async (name: string): Promise<Uint8Array<ArrayBuffer>> => {
    const e = entries.get(name);
    if (!e) reject("Missing model package part: " + name);
    const p = e.offset;
    if (
      p + 30 > start ||
      u32(p) !== 0x04034b50 ||
      u16(p + 8) !== e.method ||
      (u16(p + 6) & 1) !== 0
    )
      reject("Invalid model local ZIP header.");
    const nameLength = u16(p + 26),
      begin = p + 30 + nameLength + u16(p + 28);
    if (
      begin + e.packed > start ||
      decode(bytes.slice(p + 30, p + 30 + nameLength).buffer) !== name
    )
      reject("ZIP part extent or name mismatch.");
    const source = bytes.subarray(begin, begin + e.packed);
    // Deflate expands at most 1032 times, so a larger declared size is false
    // and is refused before it is allocated.
    if (e.method === 8 && e.size > e.packed * 1032 + 64)
      reject("ZIP entry declares more than its deflate data can hold.");
    budget.take(e.size);
    let output: Uint8Array<ArrayBuffer>;
    if (e.method === 0) {
      if (e.size !== e.packed) reject("Stored ZIP entry length mismatch.");
      output = source;
    } else if (e.method === 8) {
      if (
        typeof DecompressionStream === "undefined" ||
        typeof Response === "undefined"
      )
        reject("model deflate requires host DecompressionStream.");
      output = new Uint8Array(e.size);
      let written = 0;
      const reader = new Response(source)
        .body!.pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value.length > output.length - written)
            reject("model deflate exceeds declared size.");
          output.set(value, written);
          written += value.length;
        }
      } catch (error) {
        await reader.cancel(error).catch(() => {});
        reject("Invalid model deflate data.");
      } finally {
        reader.releaseLock();
      }
      if (written !== e.size) reject("Truncated model deflate output.");
    } else reject("Unsupported ZIP compression method.");
    if (modelPartCrc(output) !== e.crc) reject("model ZIP CRC mismatch.");
    return output;
  };
  return { read, names: [...entries.keys()] };
}

/** Namespace-aware model XML element passed to streaming visitors. */
export interface ModelXmlTag {
  name: string;
  ns: string;
  attrs: Record<string, string>;
  namespaces: Readonly<Record<string, string>>;
  parent: string;
}
const namePattern = "[A-Za-z_][A-Za-z0-9_.:-]*";
const elementName = new RegExp("^(" + namePattern + ")");
const attribute = new RegExp(
  "\\s+(" + namePattern + ")\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')",
  "gy",
);

function unescapeXml(
  input: string,
  reject: (message: string) => never,
): string {
  if (!input.includes("&")) return input;
  // An entity name holds no "&", so a run of "&" with no ";" is scanned once
  // rather than once from every "&".
  return input.replace(/&([^;&]+);/g, (_, entity: string) => {
    const known: Record<string, string> = {
      amp: "&",
      lt: "<",
      gt: ">",
      apos: "'",
      quot: '"',
    };
    if (Object.hasOwn(known, entity)) return known[entity];
    const numeric = /^#(x[0-9a-f]+|[0-9]+)$/i.exec(entity);
    if (!numeric) reject("Unsupported model XML entity.");
    const n =
      numeric[1][0].toLowerCase() === "x"
        ? parseInt(numeric[1].slice(1), 16)
        : Number(numeric[1]);
    if (!Number.isInteger(n) || n === 0 || n > 0x10ffff)
      reject("Invalid model XML character.");
    return String.fromCodePoint(n);
  });
}

/** Visits XML start tags in document order and resolves their namespace URI, retaining only the open stack. */
export function visitModelXml(
  text: string,
  reject: (message: string) => never,
  open: (tag: ModelXmlTag) => void,
  close?: (tag: ModelXmlTag) => void,
  content?: (tag: ModelXmlTag, value: string) => void,
): void {
  const stack: { raw: string; tag: ModelXmlTag }[] = [];
  let at = 0,
    root = false;
  while (at < text.length) {
    const begin = text.indexOf("<", at);
    const current = stack.at(-1)?.tag;
    if (content && current && begin > at)
      content(current, unescapeXml(text.slice(at, begin), reject));
    if (begin < 0) {
      if (!stack.length && text.slice(at).trim())
        reject("Unexpected model XML text.");
      break;
    }
    if (!stack.length && text.slice(at, begin).trim())
      reject("Unexpected model XML text.");
    if (text.startsWith("<![CDATA[", begin)) {
      if (!current) reject("Model XML CDATA must appear inside an element.");
      const start = begin + 9;
      const end = text.indexOf("]]>", start);
      if (end < 0) reject("Unterminated model XML CDATA.");
      content?.(current, text.slice(start, end));
      at = end + 3;
      continue;
    }
    if (text.startsWith("<!--", begin)) {
      const end = text.indexOf("-->", begin + 4);
      if (end < 0) reject("Unterminated model XML comment.");
      at = end + 3;
      continue;
    }
    let end = begin + 1,
      quote = "";
    for (; end < text.length && end - begin <= 16384; end++) {
      const ch = text[end];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === ">") break;
    }
    if (end === text.length || end - begin > 16384)
      reject("Invalid or oversized model XML tag.");
    const body = text.slice(begin + 1, end).trim();
    at = end + 1;
    if (body.startsWith("?xml ") && body.endsWith("?") && !root) continue;
    if (body.startsWith("/")) {
      const prior = stack.pop();
      if (!prior || prior.raw !== body.slice(1))
        reject("Mismatched model XML closing tag.");
      close?.(prior.tag);
      continue;
    }
    const match = elementName.exec(body);
    if (!match || stack.length >= 128 || (!stack.length && root))
      reject("Invalid model XML structure.");
    root = true;
    const raw = match[1],
      self = body.endsWith("/"),
      fields = body.slice(raw.length, self ? -1 : undefined).trimEnd(),
      attrs: Record<string, string> = Object.create(null) as Record<
        string,
        string
      >;
    let namespaces: Readonly<Record<string, string>> =
        current?.namespaces ?? (Object.create(null) as Record<string, string>),
      pos = 0;
    while (pos < fields.length) {
      attribute.lastIndex = pos;
      const a = attribute.exec(fields);
      if (!a || Object.hasOwn(attrs, a[1]))
        reject("Invalid model XML attributes.");
      const value = unescapeXml(a[2] ?? a[3], reject);
      attrs[a[1]] = value;
      pos = attribute.lastIndex;
      if (a[1] === "xmlns" || a[1].startsWith("xmlns:"))
        namespaces = Object.assign(
          Object.create(null) as Record<string, string>,
          namespaces,
          { [a[1] === "xmlns" ? "" : a[1].slice(6)]: value },
        );
    }
    const colon = raw.indexOf(":"),
      prefix = colon < 0 ? "" : raw.slice(0, colon),
      ns = namespaces[prefix] ?? "";
    if (prefix && !ns) reject("Undeclared model XML namespace.");
    const tag = {
      name: raw.slice(colon + 1),
      ns,
      attrs,
      namespaces,
      parent: current?.name ?? "",
    };
    open(tag);
    if (self) close?.(tag);
    else stack.push({ raw, tag });
  }
  if (stack.length || !root) reject("Incomplete model XML document.");
}
