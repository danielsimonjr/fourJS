import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const ledger = new URL("../../../docs/R187-NATIVE-ADDONS.md", import.meta.url);
const text = readFileSync(ledger, "utf8");
it.each(["Objects", "Physics", "Utils", "WebXR"])(
  "accounts for every r187 %s module exactly once",
  (family) => {
    const dir = new URL(
      "../node_modules/three/examples/jsm/" + family.toLowerCase() + "/",
      ledger,
    );
    const modules = readdirSync(dir)
      .filter((name) => name.endsWith(".js"))
      .sort();
    const section = text.split("## " + family + "\n")[1].split("\n## ")[0];
    const listed = [...section.matchAll(/^\| ([^|]+?\.js)\s*\|/gm)]
      .flatMap((match) => match[1].split(", "))
      .sort();
    expect(listed).toEqual(modules);
  },
);

it("keeps local evidence links resolvable", () => {
  const links = Array.from(text.matchAll(/\]\(([^)]+)\)/g), (m) => m[1]).filter(
    (link) => !link.startsWith("https://"),
  );
  expect(links.length).toBeGreaterThan(20);
  expect(links.filter((link) => !existsSync(new URL(link, ledger)))).toEqual(
    [],
  );
});
