import {
  createNativePhysicsController,
  type NativePhysicsController,
} from "./native-physics-bridge.js";

/**
 * Compatibility `AmmoPhysics` initializer backed natively by `@fourjs/physics`
 * and `@fourjs/physics-rapier` without external Ammo.js runtime dependencies.
 */
export async function AmmoPhysics(): Promise<NativePhysicsController> {
  return createNativePhysicsController("AmmoPhysics");
}
