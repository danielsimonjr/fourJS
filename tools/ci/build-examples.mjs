import { build } from "vite";

// Each example uses its own Vite config and output directory. Keep one Vite
// process alive across the sequence so it loads its build tooling only once.
const roots = process.argv.slice(2);
if (!roots.length) throw new Error("Pass at least one example root to build.");
for (const root of roots) await build({ root });
