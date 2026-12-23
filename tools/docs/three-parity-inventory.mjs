// List the recorded Three.js r187 public API. Nothing is installed or executed.
import { routes, sameBinding, surface, words } from "./r187-surface.mjs";

const names = Object.keys(routes);
const distinct = new Set(names.flatMap((name) => [...routes[name].keys()]));
const modules = {};
for (const [name, bindings] of Object.entries(routes))
  modules[name] = Object.fromEntries(
    [...bindings.keys()].map((key) => {
      // A class is recorded under the first entry point that publishes it.
      const owner = names.find(
        (route) =>
          sameBinding(key, name, route) && surface.classes[`${route}:${key}`],
      );
      const record = surface.classes[`${owner}:${key}`];
      return [
        key,
        [
          ...words(record?.statics).map((method) => "static " + method),
          ...words(record?.methods),
          ...words(record?.fields),
        ],
      ];
    }),
  );
for (const [file, exports] of Object.entries(surface.addons))
  modules["three/addons/" + file] = Object.fromEntries(
    Object.entries(exports).map(([key, members]) => [
      key,
      words(members).map((member) => member.replace(/^\./, "static ")),
    ]),
  );
const publicEntryPoints = {
  routeEntries: names.reduce((sum, name) => sum + routes[name].size, 0),
  distinctNames: distinct.size,
  differentBindings: Object.fromEntries(
    Object.entries(surface.differentBindings).map(([name, groups]) => [
      name,
      Object.keys(groups),
    ]),
  ),
};

if (process.argv.includes("--json"))
  console.log(
    JSON.stringify(
      { version: surface.version, publicEntryPoints, modules },
      null,
      2,
    ),
  );
else {
  for (const name of names)
    console.log(name, routes[name].size, "named exports");
  console.log(
    publicEntryPoints.distinctNames,
    "distinct names across the three package entry points",
  );
  console.log(
    Object.keys(surface.addons).length,
    "authored add-on JavaScript modules (including the barrel)",
  );
}
