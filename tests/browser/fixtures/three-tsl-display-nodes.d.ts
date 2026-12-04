/**
 * Ambient declarations for the two `three/tsl` display nodes the
 * screen-coordinate fixture compares against (#1486).
 *
 * `three@0.187.0`'s `three/tsl` bundle exports both classes by name
 * (`build/three.tsl.js` re-exports them from the node core), but
 * `@types/three@0.187.0` declares each only as a **default** export of its own
 * source module, so the `export *` chain in `src/nodes/TSL.d.ts` never surfaces
 * the names. Importing them from `three/src/nodes/display/*.js` would typecheck,
 * but that specifier resolves to a second copy of three's node core at runtime —
 * the defect this packet fixes. Declaring the `three/tsl` shape here keeps the
 * fixture on one module graph and typechecked with no `any`, `@ts-ignore` or
 * `@ts-expect-error`.
 *
 * The declarations are the pinned `@types/three` ones, re-exported by name, so
 * the fixture is checked against the real r187 signatures rather than a copy.
 */

import type RenderOutputNodeClass from "three/src/nodes/display/RenderOutputNode.js";
import type ScreenNodeClass from "three/src/nodes/display/ScreenNode.js";

declare module "three/tsl" {
  export const ScreenNode: typeof ScreenNodeClass;
  export const RenderOutputNode: typeof RenderOutputNodeClass;
}
