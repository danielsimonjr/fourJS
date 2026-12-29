/**
 * §8 *Space Modes* — the vocabulary, and the one rule §8 states (PH-12,
 * 2026-08-09).
 *
 * §8 is a union and two sentences:
 *
 * ```ts
 * type SpaceMode =
 *   | "world" | "screen" | "viewport" | "camera" | "billboard" | "local-plane";
 * ```
 *
 * > Physics normally operates in world or local-plane space. Screen-space UI
 * > should not automatically participate in physical simulation unless
 * > explicitly mapped to a simulation plane.
 *
 * {@link SpaceMode} is that union transcribed member-for-member and
 * {@link isSimulationSpaceMode} is the first sentence as a predicate. Nothing
 * here has behaviour: it is vocabulary, and it lives in `@fourjs/core` because
 * §8's two halves belong to two pillars that may not import each other.
 * `"world"` and `"local-plane"` are physics's business (§21 maps a local plane
 * onto a `"2d"` world's XY frame); `"screen"`, `"viewport"`, `"camera"` and
 * `"billboard"` are the render, camera and UI pillars'. A vocabulary more than
 * one pillar needs has to live below all of them or each grows its own copy —
 * the exact argument that hoisted `DEFAULT_GRAVITY_Y` here on 2026-08-04,
 * applied to a type instead of to a number.
 *
 * ## Consumers
 *
 * `RigidBody.space` declares the simulation frame. Use `"world"` for world
 * coordinates or `"local-plane"` for a plane-relative pose (default XY).
 * `PhysicsWorld.addBody` requires an explicit plane mapping for bodies in
 * screen or viewport space.
 *
 * `NodeSpace` in `@fourjs/scene` declares a frame on a scene node.
 * `registerSceneNodeTypes` registers its serializer. For custom drawing and
 * overlays, use `NodeSpaceView` to resolve placement for each camera.
 * The stock draw lists use their own cameras and sprite billboards.
 */

/**
 * §8's space modes, transcribed member-for-member.
 *
 * - `"world"` — the scene's own frame and the default.
 * - `"screen"` — pixels of the output surface.
 * - `"viewport"` — normalized coordinates of the active viewport.
 * - `"camera"` — the active camera's eye frame.
 * - `"billboard"` — positioned in world space, oriented to face the camera.
 * - `"local-plane"` — a 2D frame carried by a plane in a 3D world; §21 maps it
 *   onto the XY frame of a `"2d"` physics world.
 */
export type SpaceMode =
  "world" | "screen" | "viewport" | "camera" | "billboard" | "local-plane";

/**
 * The mode assumed when none is declared: `"world"`.
 *
 * Every other mode is a frame something opts into, which is what makes §8
 * additive — no scene written before PH-12 changes meaning.
 */
export const DEFAULT_SPACE_MODE: SpaceMode = "world";

/**
 * §8's modes in declaration order, for validators and editors that enumerate
 * them. Frozen: a caller that sorted or spliced it would change every later
 * reader's answer.
 */
export const SPACE_MODES: readonly SpaceMode[] = /* @__PURE__ */ Object.freeze([
  "world",
  "screen",
  "viewport",
  "camera",
  "billboard",
  "local-plane",
] as const);

/**
 * Whether §8 lets a physical simulation operate in `mode` at all — "physics
 * normally operates in world or local-plane space", so exactly `"world"` and
 * `"local-plane"` answer `true`.
 *
 * This is the **specification's** line, not an implementation status: a `true`
 * here does not by itself promise a solver mapping. `"local-plane"` is legal
 * under §8; `PhysicsWorld.addBody` accepts it when the world has a plane
 * (default XY). The predicate stays a vocabulary check so a later adapter
 * cannot quietly redefine §8.
 */
export function isSimulationSpaceMode(mode: SpaceMode): boolean {
  return mode === "world" || mode === "local-plane";
}
