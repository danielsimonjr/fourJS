/**
 * `@fourjs/physics-physjs` — the PhysJS solver adapters (RFC 0010, §37, §102).
 *
 * Provides 2D and 3D rigid-body simulation. The exported capability table
 * and package README describe supported operations and solver limits.
 */

export const PACKAGE_NAME = "@fourjs/physics-physjs";

export {
  PHYSJS_CAPABILITIES,
  PHYSJS_VERSION,
  PhysJSAdapter2D,
  PhysJSAdapter3D,
} from "./physjs-adapter.js";
export {
  createPhysJSAdapter,
  isPhysJSSupported,
  registerPhysJSSolver,
} from "./register.js";
