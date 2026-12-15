import { registerHooks } from "node:module";
import { threeAliases } from "fourJS/compat/aliases";

const aliases = threeAliases("fourJS");
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(
      Object.hasOwn(aliases, specifier) ? aliases[specifier] : specifier,
      context,
    );
    if (resolved.url.includes("/node_modules/three/"))
      throw new Error("Unexpected dependency on Three.js: " + specifier);
    return resolved;
  },
});
