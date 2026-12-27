import { readFile } from "node:fs/promises";
import { format } from "prettier";
import { it } from "vitest";

it("reports formatting differences in the proposed UI files", async () => {
  const files = [
  "packages/ui/src/selection.ts",
  "packages/ui/src/accessibility.ts",
  "packages/ui/src/controls.ts",
  "packages/ui/src/checkable.ts",
  "packages/ui/tests/accessibility.test.ts",
  "packages/ui/tests/selection.test.ts",
  "packages/ui/src/floating-window.ts",
  "packages/ui/tests/floating-window.test.ts",
  "packages/ui/src/dialogs.ts",
  "packages/ui/tests/dialogs.test.ts",
  "packages/ui/src/feedback.ts",
  "packages/ui/tests/feedback.test.ts",
  "packages/ui/src/index.ts",
  ".changeset/composable-ui.md",
  "TODO.md",
  "packages/ui/README.md",
  "packages/fourjs/tests/ui-composition.test.ts"
];
  for (const filepath of files) {
    const source = await readFile(new URL("../../../" + filepath, import.meta.url), "utf8");
    const output = await format(source, { filepath });
    if (source === output) continue;
    const a = source.split("\n");
    const b = output.split("\n");
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (a[i] === b[j]) {
        i++;
        j++;
        continue;
      }
      const start = i;
      const first = j;
      let distance = 0;
      search: while (distance <= a.length + b.length) {
        for (let x = 0; x <= distance; x++) {
          const y = distance - x;
          if ((a[i + x] === b[j + y] && !!a[i + x]?.trim()) ||
              (i + x === a.length && j + y === b.length)) {
            i += x;
            j += y;
            break search;
          }
        }
        distance++;
      }
      console.log("UI_DIFF " + JSON.stringify([filepath, start, i - start, b.slice(first, j)]));
    }
  }
}, 30000);
