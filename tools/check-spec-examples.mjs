// Check the worked examples against built public declarations. No code is executed.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const spec = readFileSync(join(root, "docs/SPECIFICATION.md"), "utf8");
const application =
  'declare const app: import("fourJS/application").Application;';
const setup = {
  9: application,
  10: application,
  97: "",
  114: "",
  115: `declare const app: import("fourJS/application").Application;
declare const world: import("fourJS/physics").PhysicsWorld;`,
  116: `declare const frameBody: import("fourJS/physics").RigidBody;
declare const rotorBody: import("fourJS/physics").RigidBody;
declare const world: import("fourJS/physics").PhysicsWorld;`,
  117: `declare const app: import("fourJS/application").Application;
declare const world: import("fourJS/physics").PhysicsWorld;
declare const physics: import("fourJS/physics").PhysicsSystem;
declare const robot: import("fourJS/scene").Group;
declare const walkClip: import("fourJS/animation").AnimationClip;`,
};
const dir = mkdtempSync(join(root, ".spec-examples-"));
try {
  for (const [id, prelude] of Object.entries(setup)) {
    const section = spec.split("\n### " + id + ". ")[1]?.split("\n##")[0];
    // §9 starts with the TimeState contract. Compile the usage that follows.
    const snippets = [
      ...(section?.matchAll(/^```ts\n([\s\S]+?)^```$/gm) ?? []),
    ];
    const snippet = snippets[id === "9" ? 1 : 0]?.[1];
    if (!snippet) throw new Error("Missing worked example in §" + id);
    writeFileSync(join(dir, "section-" + id + ".ts"), prelude + "\n" + snippet);
  }
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: "../tests/tsconfig.json", include: ["*.ts"] }),
  );
  execFileSync(
    process.execPath,
    ["node_modules/typescript/bin/tsc", "-p", dir],
    { cwd: root, stdio: "inherit" },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
