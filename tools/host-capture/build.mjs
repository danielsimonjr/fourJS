import { execFileSync } from "node:child_process";
import { version } from "../../packages/fourjs/package.json";
import { devDependencies } from "../../package.json";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const result = await Bun.build({
  entrypoints: ["tools/host-capture/page.js"],
  target: "browser",
  define: {
    BUILD_INFO: JSON.stringify({
      commit: git("rev-parse", "HEAD"),
      lockfile: git("hash-object", "bun.lock"),
      dirty: Boolean(
        git(
          "status",
          "--porcelain",
          "--",
          "packages",
          "tools/host-capture",
          "bun.lock",
          "package.json",
        ),
      ),
      fourJS: version,
      babylon: devDependencies["@babylonjs/core"],
    }),
  },
});
if (!result.success) throw new AggregateError(result.logs);
const script = await result.outputs[0].text();
await Bun.write(
  "dist/host-capture/index.html",
  `<!doctype html>
<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>fourJS device capture</title>
<style>body{font:16px system-ui;max-width:46rem;margin:auto;padding:1rem}button,textarea{font:inherit;padding:.6rem;margin:.25rem}canvas{width:100%;height:45vh;touch-action:none;background:#163653}pre{white-space:pre-wrap;overflow-wrap:anywhere}textarea{width:90%}</style>
<h1>fourJS device capture</h1>
<p>Use one fresh page per pass. Review the trace before sharing. No data leaves this page automatically.</p>
<label>Device, OS build, browser build, runtime, output route, pass number and observations (exclude identifiers)
<textarea rows=3></textarea></label>
<p><button id=start>Enter VR</button><button id=end disabled>End VR</button></p>
<p>Set headphones to low volume before playing the 440 Hz tone.</p>
<button id=audio>Play audio test</button>
<p>Start horizontally. Double the distance and turn counterclockwise 90°. Lift one finger and move the other. Repeat with cancellation.</p>
<canvas></canvas><button id=detach>Detach gestures</button><button id=save>Save JSON</button><pre></pre>
<script type=module>${script.replaceAll(/<\/script/gi, "<\\/script")}</script>`,
);
