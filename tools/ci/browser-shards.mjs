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
  // Pin timing, image and unmeasured suites to single-worker lanes before filling
  // spare capacity there with measured functional files. All tests in one entry
  // still share their worker-scoped fixtures.
  const flexible = [];
  function assign(lane, file) {
    lane.files.push(file.path);
    lane.tests += file.count;
    lane.duration += file.duration;
  }
  for (const file of ordered) {
    const stem = file.path
      .split("/")
      .at(-1)
      .replace(/\.spec\.ts$/, "");
    if (
      isolated.has(stem) ||
      file.path.startsWith("tests/visual/") ||
      means[file.path] === undefined
    ) {
      assign(
        lanes[0].duration <= lanes[1].duration ? lanes[0] : lanes[1],
        file,
      );
    } else {
      flexible.push(file);
    }
  }
  for (const file of flexible) {
    // Minimize projected wall time across the existing 1/1/2/2-worker runners.
    const finish = (lane) => (lane.duration + file.duration) / lane.workers;
    assign(
      lanes.reduce((best, lane) => (finish(lane) < finish(best) ? lane : best)),
      file,
    );
  }
  return lanes;
}
