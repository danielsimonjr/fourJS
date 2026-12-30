import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import icons from "png2icons";
import { stageEditor } from "./stage.mjs";
import info from "./package.json" with { type: "json" };
import checksums from "electron/checksums.json" with { type: "json" };

const desktop = import.meta.dirname;

const name = info.productName;
const [platform = process.platform, arch = process.arch] =
  process.argv.slice(2);
const mac = platform === "darwin";
const win = platform === "win32";
if (!(mac || win || platform === "linux") || !["x64", "arm64"].includes(arch))
  throw Error("Expected linux, win32 or darwin and x64 or arm64.");
if (mac && process.platform !== "darwin")
  throw Error("Package macOS apps on a Mac for local signing.");
const stage = await mkdtemp(join(tmpdir(), "fourjs-editor-"));
try {
  // Allowlist the runtime. The app needs no Node dependencies, checkout or server.
  const dir = join(stage, "app");
  const web = join(dir, "dist");
  await stageEditor(web);
  for (const file of [info.main, "policy.cjs"])
    await copyFile(join(desktop, file), join(dir, file));
  const runtime = { ...info };
  delete runtime.devDependencies;
  delete runtime.scripts;
  delete runtime.engines;
  await writeFile(join(dir, "package.json"), JSON.stringify(runtime));
  let icon;
  if (mac || win) {
    const png = await readFile(join(web, "icon-512.png"));
    icon = join(stage, mac ? "editor.icns" : "editor.ico");
    const encoded = mac
      ? icons.createICNS(png, icons.BILINEAR, 0)
      : icons.createICO(png, icons.BILINEAR, 0, true, true);
    if (!encoded) throw Error("Failed to encode the desktop icon.");
    await writeFile(icon, encoded);
  }
  const [folder] = await packager({
    dir,
    name,
    platform,
    arch,
    icon,
    appBundleId: "com.danielsimonjr.fourjs.editor",
    electronVersion: info.devDependencies.electron,
    download: { checksums },
    out: resolve(desktop, "../../../dist/desktop"),
    asar: true,
    prune: false,
    overwrite: true,
  });
  if (!folder) throw Error("Could not package fourJS Editor for this system.");
  const binary = join(folder, name + (mac ? ".app" : win ? ".exe" : ""));
  await flipFuses(binary, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: mac,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: mac || win,
  });
  console.log("Packaged fourJS Editor at", binary);
} finally {
  await rm(stage, { recursive: true, force: true });
}
