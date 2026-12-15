import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import manifest from "../../package.json" with { type: "json" };

const hook = registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    assert.doesNotMatch(
      resolved.url,
      /\/(compat|physics-physjs|node_modules\/three)\//,
    );
    return resolved;
  },
});
const root = await import(manifest.name);
hook.deregister();

for (const dependency of Object.keys(manifest.dependencies)) {
  if (!dependency.startsWith("@fourjs/")) continue;
  const owner = await import(dependency);
  assert.equal(owner.PACKAGE_NAME, dependency);
  const suffix = dependency.slice("@fourjs/".length);
  const subpath = await import(manifest.name + "/" + suffix);
  for (const [name, value] of Object.entries(owner)) {
    assert.equal(subpath[name], value, suffix + "/" + name);
  }
  const namespace = suffix.replace(/-([a-z])/g, (_, letter) =>
    letter.toUpperCase(),
  );
  if (suffix === "physics-physjs") assert.equal(namespace in root, false);
  else assert.equal(root[namespace], owner, namespace);
}

const geometry = await import(manifest.name + "/geometry");
assert.equal(typeof geometry.carGeometry, "function");
for (const [name, value] of Object.entries(geometry)) {
  if (!Object.hasOwn(root.geometry, name))
    assert.equal(root[name], value, name);
}
