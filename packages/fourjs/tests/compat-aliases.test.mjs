import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { it, expect } from "vitest";
import { threeAliases, threeViteAliases } from "../src/compat/aliases.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("maps exact import paths only and escapes add-on suffixes", () => {
  const aliases = threeAliases();
  const rules = threeViteAliases();
  expect(aliases.three).toBe("@danielsimonjr/fourjs/compat/three");
  for (const [path, target] of Object.entries(aliases)) {
    const matches = rules.filter(({ find }) => find.test(path));
    expect(matches).toHaveLength(1);
    expect(path.replace(matches[0].find, matches[0].replacement)).toBe(target);
    expect(matches[0].find.test(path + "/other")).toBe(false);
    if (path.endsWith(".js"))
      expect(matches[0].find.test(path.replace(".js", "-js"))).toBe(false);
  }
  expect(threeAliases("fourJS")["three/tsl"]).toBe("fourJS/compat/tsl");
});

it("executes one unchanged r187 module through the built compatibility exports", () => {
  const cwd = fileURLToPath(new URL("./fixtures", import.meta.url));
  function run(...args) {
    return JSON.parse(
      execFileSync(process.execPath, [...args, "migrating-scene.mjs"], {
        cwd,
        encoding: "utf8",
      }),
    );
  }
  const actual = run("--import", "./use-compat.mjs");
  expect(actual.frames.map((f) => f[1])).toEqual(["parcel", null, "parcel"]);
  // The module's own output when its imports resolve to stock r187.
  expect(actual).toEqual(recording("migrating scene"));
}, 30000);
