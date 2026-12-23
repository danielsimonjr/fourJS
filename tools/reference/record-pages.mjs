#!/usr/bin/env node
// Record the reference values of browser pages while their tests run:
//   FOURJS_RECORD_REFERENCE="three 0.187.0" node tools/reference/record-pages.mjs \
//     tests/browser/fixtures/a-page.mjs -- bunx playwright test a.spec.ts
// Each listed page gets a fresh recording, so run its tests on every project.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { decode, encode } from "./codec.mjs";

const NUMBER_TYPES = [Uint8Array, Int32Array, Float32Array, Float64Array];
const zlib = (bytes) => deflateSync(bytes, { level: 9 }).toString("base64");

/** Shrink encoded data: long arrays first, then any text that stays long. */
export function compress(data) {
  const small = compressArrays(data);
  const text = JSON.stringify(small);
  if (text.length < 4096) return small;
  const $json = zlib(text);
  return $json.length < text.length * 0.7 ? { $json } : small;
}

function compressArrays(data) {
  if (data === null || typeof data !== "object") return data;
  if ("$array" in data) {
    const packed = zlib(Buffer.from(data.base64, "base64"));
    return packed.length < data.base64.length
      ? { $array: data.$array, zlib: packed }
      : data;
  }
  if (!Array.isArray(data))
    return Object.fromEntries(
      Object.entries(data).map(([key, item]) => [key, compressArrays(item)]),
    );
  const numeric = data.every((x) => typeof x === "number" || x?.$number);
  if (!numeric || data.length <= 64) return data.map(compressArrays);
  const numbers = data.map(decode);
  const Type = NUMBER_TYPES.find((Type) =>
    Type.from(numbers).every((x, i) => Object.is(x, numbers[i])),
  );
  return { $list: compressArrays(encode(Type.from(numbers))) };
}

/** Collect values for a set of pages. The page name is its file name's stem. */
export function createRecorder(source, pages) {
  const recordings = new Map();
  const files = new Map();
  for (const path of pages) {
    const page = basename(path).replace(/\.[^.]+$/, "");
    if (files.has(page)) throw new Error(`Two pages are named ${page}.`);
    files.set(page, join(dirname(path), "recorded", `${page}.json`));
    // Names arrive over HTTP. Without a prototype, "__proto__" is an ordinary name.
    recordings.set(page, Object.create(null));
  }

  function add({ page, name, label, index, data }) {
    const values = recordings.get(page);
    if (!values) throw new Error(`Add ${page} to the record-pages arguments.`);
    let owner = values;
    let key = name;
    if (label !== undefined) {
      if (!Number.isSafeInteger(index) || index < 0)
        throw new Error(`${page}: "${name} / ${label}" needs a list index.`);
      owner = (values[name] ??= Object.create(null))[label] ??= [];
      key = index;
    }
    const before = JSON.stringify(owner[key]);
    const after = JSON.stringify(data);
    if (before !== undefined && before !== after)
      throw new Error(
        `${page}: "${[name, label, index].filter((x) => x !== undefined).join(" / ")}" ` +
          `was recorded with two values: ${before.slice(0, 300)} and ${after.slice(0, 300)}`,
      );
    owner[key] = data;
  }

  function save() {
    for (const [page, file] of files) {
      const values = recordings.get(page);
      const rows = Object.keys(values)
        .sort()
        .map(
          (name) =>
            `${JSON.stringify(name)}:${JSON.stringify(compress(values[name]))}`,
        );
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        `{"page":${JSON.stringify(page)},"source":${JSON.stringify(source)},"values":{\n${rows.join(",\n")}\n}}\n`,
      );
    }
  }
  return { add, save };
}

/** Serve a recorder to pages of any origin and return its address. */
export async function serveRecorder(recorder) {
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    let status = 200;
    let message = "";
    try {
      recorder.add(JSON.parse(Buffer.concat(chunks).toString()));
    } catch (error) {
      status = 409;
      message = error.message;
      console.error(message);
    }
    response
      .writeHead(status, { "access-control-allow-origin": "*" })
      .end(message);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}/`;
  return { url, close: () => new Promise((done) => server.close(done)) };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const split = args.indexOf("--");
  const source = process.env.FOURJS_RECORD_REFERENCE;
  if (!source || split < 1 || split === args.length - 1)
    throw new Error(
      'Usage: FOURJS_RECORD_REFERENCE="three 0.187.0" node tools/reference/record-pages.mjs <pages> -- <test command>',
    );
  const recorder = createRecorder(source, args.slice(0, split));
  recorder.save(); // The pages import their recording, so it has to exist.
  const { url, close } = await serveRecorder(recorder);
  const child = spawn(args[split + 1], args.slice(split + 2), {
    stdio: "inherit",
    env: { ...process.env, VITE_REFERENCE_RECORDER: url },
  });
  child.on("close", async (code) => {
    recorder.save();
    await close();
    process.exitCode = code ?? 1;
  });
}
