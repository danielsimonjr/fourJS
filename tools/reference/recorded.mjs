// Reference values recorded from another engine, so comparisons run without it.
// See tools/reference/README.md for the recording steps.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decode, encode, pack } from "./codec.mjs";

export { decode, encode };

/** Open the recording beside a test file: tests/a.test.ts uses tests/recorded/a.test.json. */
export function recorded(testUrl) {
  const test = fileURLToPath(testUrl);
  const file = join(
    dirname(test),
    "recorded",
    basename(test).replace(/\.[^.]+$/, ".json"),
  );
  const { source, values } = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8"))
    : { source: undefined, values: {} };
  const recording = process.env.FOURJS_RECORD_REFERENCE;
  const written = new Map();
  const groups = new Map();
  let pending = false;

  function save() {
    pending = false;
    for (const [name, labels] of groups) {
      values[name] ??= {};
      for (const [label, items] of labels) values[name][label] = pack(items);
    }
    const rows = Object.keys(values)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${JSON.stringify(values[key])}`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(
      file,
      `{"source":${JSON.stringify(recording)},"values":{\n${rows.join(",\n")}\n}}\n`,
    );
  }

  function stored(name) {
    if (!Object.hasOwn(values, name))
      throw new Error(
        `No recorded reference "${name}" in ${file} (${source ?? "missing file"}).`,
      );
    return values[name];
  }

  function reference(name, live) {
    if (recording && live) {
      const data = encode(live(), name);
      const text = JSON.stringify(data);
      if (written.has(name) && written.get(name) !== text)
        throw new Error(`Reference "${name}" was recorded with two values.`);
      written.set(name, text);
      values[name] = data;
      save();
      return decode(data);
    }
    return decode(stored(name));
  }

  /**
   * Open one named group for a test that asks for the same labels repeatedly,
   * for example inside loops. Each label returns its values in recorded order.
   */
  reference.inOrder = (name) => {
    const live = new Map();
    const replay = new Map();
    return (label, read) => {
      if (recording && read) {
        const data = encode(read(), `${name}: ${label}`);
        if ((groups.get(name) ?? live) !== live)
          throw new Error(`Reference group "${name}" was recorded twice.`);
        groups.set(name, live);
        if (!live.has(label)) live.set(label, []);
        live.get(label).push(data);
        // Large sweeps record thousands of values. Write once per task.
        if (!pending) queueMicrotask(save);
        pending = true;
        return decode(data);
      }
      if (!replay.has(label)) {
        const group = stored(name);
        if (!Object.hasOwn(group, label))
          throw new Error(`No recorded "${label}" in "${name}" in ${file}.`);
        replay.set(label, Array.from(decode(group[label])).values());
      }
      const next = replay.get(label).next();
      if (next.done)
        throw new Error(`"${label}" in "${name}" has no more recorded values.`);
      return next.value;
    };
  };
  return reference;
}
