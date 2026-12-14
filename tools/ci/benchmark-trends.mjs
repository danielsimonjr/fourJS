import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// These row dimensions distinguish scenarios without comparing by array position.
const dimensions = [
  "row",
  "vertices",
  "scenario",
  "operation",
  "instances",
  "interpolation",
  "tracksPerClip",
  "keysPerTrack",
  "implementation",
  "kind",
  "dirty",
  "geometries",
  "nodes",
  "bodies",
  "glyphs",
  "rigs",
  "bones",
  "widgets",
  "views",
];

/** Collect measured medians and upload call counts, excluding warmups and wall time. */
export function metrics(record) {
  const values = new Map();
  function visit(value, path) {
    if (Array.isArray(value)) {
      for (const row of value) {
        if (!row || typeof row !== "object") continue;
        const label = dimensions
          .filter((key) => Object.hasOwn(row, key))
          .map((key) => key + "=" + String(row[key]))
          .join(", ");
        if (label) visit(row, path + " (" + label + ")");
      }
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (/warmup/i.test(key)) continue;
        const name = path + " / " + key;
        if (typeof child === "object") visit(child, name);
        else if (
          (/medianMs(Per\w+)?$/i.test(key) || key === "uploadCalls") &&
          Number.isFinite(child)
        ) {
          // Ambiguous rows cannot safely be compared.
          values.set(name, values.has(name) ? null : child);
        }
      }
    }
  }
  visit(record, record.benchmark);
  return new Map([...values].filter(([, v]) => v !== null));
}

/** Read only records written by the corresponding suite run. */
function load(directory) {
  const read = (file) =>
    JSON.parse(readFileSync(join(directory, file), "utf8"));
  const suite = read("suite.json");
  const values = new Map();
  for (const { record, status, wrote } of suite.scripts) {
    if (status !== "ok" || !wrote || !/^[a-z0-9-]+$/.test(record)) continue;
    const data = read(record + ".json");
    if (data.recordedAt !== wrote.recordedAt || data.benchmark !== record)
      throw new Error("Stale result for " + record);
    for (const [key, value] of metrics(data)) values.set(key, value);
  }
  return {
    values,
    host: [
      suite.hostCpuModel,
      suite.hostCpuCount,
      suite.hostPlatform,
      suite.hostNode,
    ].join(" · "),
  };
}

/** Produce a GitHub Actions summary without imposing a timing threshold. */
export function summary(current, baseline) {
  const lines = [
    "",
    "## Benchmark trends",
    "",
    current.host,
    "",
    "Shared runner measurements vary. Positive deltas indicate higher times or more calls. See the measurements artifact for all scenarios.",
    "",
  ];
  if (!baseline) lines.push("No previous measurements available.", "");
  else if (baseline.host !== current.host)
    lines.push("Runner configuration changed. Deltas omitted.", "");
  lines.push(
    "| Benchmark / scenario / metric | Current | Previous | Change |",
    "|---|---:|---:|---:|",
  );
  for (const [name, value] of current.values) {
    const prev =
      baseline?.host === current.host ? baseline.values.get(name) : undefined;
    const change =
      prev > 0 ? (((value - prev) * 100) / prev).toFixed(2) + "%" : "—";
    lines.push(
      "| " +
        name.replaceAll("|", "\\|") +
        " | " +
        String(value) +
        " | " +
        String(prev ?? "—") +
        " | " +
        change +
        " |",
    );
  }
  return lines.join("\n");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [current, previous] = process.argv.slice(2);
  console.log(summary(load(current), previous ? load(previous) : undefined));
}
