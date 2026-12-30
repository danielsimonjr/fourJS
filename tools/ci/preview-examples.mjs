/** Serves the prebuilt Playwright example sites from one Vite process. */
import { access } from "node:fs/promises";
import { join } from "node:path";
import { preview } from "vite";
import { previewHost } from "./preview-host.mjs";

const host = previewHost(process.env, process.platform);

/** Opens the same example root, host and strict port as the Vite preview CLI. */
async function openPreview(spec) {
  const [root, port] = spec.split(":");
  await access(join(root, "dist", "index.html"));
  await preview({
    root,
    preview: { host, port: Number(port), strictPort: true },
  });
}

const [first, ...others] = process.argv.slice(2);
// Playwright polls the first origin. Keep it closed until every secondary port
// has been claimed and its built site is available.
await Promise.all(others.map(openPreview));
await openPreview(first);
