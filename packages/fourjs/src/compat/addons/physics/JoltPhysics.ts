import {
  createNativePhysicsController,
  type NativePhysicsController,
} from "./native-physics-bridge.js";

/**
 * Compatibility `JoltPhysics` initializer backed natively by `@fourjs/physics`
 * and `@fourjs/physics-rapier` without external Jolt runtime dependencies.
 */
export async function JoltPhysics(): Promise<NativePhysicsController> {
  return createNativePhysicsController("JoltPhysics");
}
