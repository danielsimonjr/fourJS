/** Opt-in deferred expressions over the typed fourJS graph. */
export * from "./tsl-exports.js";
export * as Three_TSL from "./tsl-exports.js";

import { node } from "./tsl-core.js";

/** Adapts a deferred native shader expression to the compatibility TSL API. */
export function nativeTslNode(build: Parameters<typeof node>[0]) {
  return node(build);
}
