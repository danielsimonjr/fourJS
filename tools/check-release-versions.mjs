// Manual, read-only check of the version PR checkout. No npm credentials
// or local registry settings are needed to read public package metadata.
import { fileURLToPath } from "node:url";
import { applyPublishNames } from "./apply-publish-names.mjs";

async function lookup({ name, version }, request) {
  try {
    const response = await request(
      "https://registry.npmjs.org/" + name.replace("/", "%2f"),
      { redirect: "error", signal: AbortSignal.timeout(15_000) },
    );
    if (response.status === 404) return "no public listing";
    if (!response.ok) return "HTTP " + response.status;
    const data = await response.json();
    if (
      data?.name !== name ||
      !data.versions ||
      typeof data.versions !== "object" ||
      Array.isArray(data.versions) ||
      !Object.keys(data.versions).length
    )
      return "incomplete metadata";
    return Object.hasOwn(data.versions, version)
      ? "already published"
      : "version absent";
  } catch {
    return "lookup failed";
  }
}

/** Report all conflicts and unknowns, including after a partial release. */
export async function compareVersions(packages, request = fetch) {
  const rows = [];
  for (const { name, version } of packages)
    rows.push({
      name,
      version,
      status: await lookup({ name, version }, request),
    });
  return {
    rows,
    clear:
      rows.length > 0 &&
      rows.every(({ status }) => status === "version absent"),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2)
    throw new Error(
      "Run node tools/check-release-versions.mjs without arguments.",
    );
  const { problems, staged } = applyPublishNames();
  if (problems.length) throw new Error(problems.join("\n"));
  const result = await compareVersions(
    staged.map(({ rewritten }) => rewritten),
  );
  for (const { name, version, status } of result.rows)
    console.log(`${name}@${version}  ${status}`);
  console.log(
    `Checked ${result.rows.length} candidates against public npm metadata. Publishing permissions and provenance remain unverified.`,
  );
  if (!result.clear) process.exitCode = 1;
}
