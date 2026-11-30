// These demo suites measure real frame progression, camera input, or golden images.
// Keep those and unmeasured files on a single-worker runner.
const isolated = new Set([
  "animation",
  "blending",
  "character-controller",
  "context-loss",
  "example",
  "first-3d-scene",
  "first-person-controls",
  "interaction",
  "mechanism",
  "motor-digital-twin",
  "one-scene-everything-moves",
  "particles",
  "playground",
  "sensor-tally",
  "smoothness",
  "soft-body",
  "ui",
]);

/** Partition whole Playwright entry files once, preserving worker-scoped fixtures. */
export function browserShards(files, means) {
  const known = Object.values(means).sort((a, b) => a - b);
  const fallback = known[Math.floor(known.length / 2)] ?? 1;
  const lanes = [
    { workers: 1, files: [], duration: 0, tests: 0 },
    { workers: 1, files: [], duration: 0, tests: 0 },
    { workers: 2, files: [], duration: 0, tests: 0 },
  ];
  const ordered = files
    .map((file) => ({
      ...file,
      duration: file.count * (means[file.path] ?? fallback),
    }))
    .sort(
      (a, b) =>
        b.duration - a.duration ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    );
  for (const file of ordered) {
    const stem = file.path
      .split("/")
      .at(-1)
      .replace(/\.spec\.ts$/, "");
    const serial =
      isolated.has(stem) ||
      file.path.startsWith("tests/visual/") ||
      means[file.path] === undefined;
    const lane = serial
      ? lanes[0].duration <= lanes[1].duration
        ? lanes[0]
        : lanes[1]
      : lanes[2];
    lane.files.push(file.path);
    lane.tests += file.count;
    lane.duration += file.duration;
  }
  return lanes;
}
