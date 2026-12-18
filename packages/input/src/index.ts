export const PACKAGE_NAME = "@fourjs/input";

export type { DragListener, DragManagerOptions } from "./drag.js";
export { DragManager } from "./drag.js";
export type {
  KeyDefaultSuppressor,
  KeyModifiers,
  SceneKeyEventInit,
  SceneKeyEventType,
} from "./key-events.js";
export { SceneKeyEvent, dispatchKeyEvent } from "./key-events.js";
export type {
  KeySurface,
  KeyboardInputOptions,
  SurfaceKeyEvent,
  SurfaceKeyListener,
} from "./keyboard-input.js";
export { KeyboardInput } from "./keyboard-input.js";
// Polled key state -- "is W down?" -- which is what `@fourjs/input` most
// obviously means and did not ship until 2026-09-07. Distinct from
// `KeyboardInput` above, which routes events to a FOCUSED scene node.
export { KeyboardState } from "./keyboard-state.js";
export type {
  PickHit,
  Pickable,
  PickableAlphaMask,
  PickableTriangles,
  TrianglePickSide,
  PickProvider,
} from "./pick.js";
export { createPickRay, pick, pickFromNode } from "./pick.js";
export type {
  PointerDeviceType,
  PropagatingPointerEventType,
  ScenePointerEventInit,
  ScenePointerEventType,
} from "./pointer-events.js";
export {
  CAPTURE_KEY_PREFIX,
  ScenePointerEvent,
  dispatchPointerEvent,
} from "./pointer-events.js";
export type {
  PointerInputOptions,
  PointerSurface,
  SurfacePointerEvent,
  SurfacePointerListener,
  SurfaceRect,
} from "./pointer-input.js";
export {
  DEFAULT_CLICK_MOVE_THRESHOLD,
  PointerInput,
  pickablesOnLayers,
} from "./pointer-input.js";
export {
  SceneInputEvent,
  buildPropagationPath,
  dispatchThreePhase,
} from "./propagation.js";

export {
  StaticTriangleIndex,
  type TriangleCandidateQuery,
  StaticMeshContact,
} from "./static-triangle-index.js";

export {
  triangleParameter,
  TrianglePickPool,
  TrianglePickSurface,
  samplePickAttribute,
} from "./triangle-data.js";

export {
  selectRectangle,
  type SelectionRectangle,
  type RectangleCandidate,
} from "./rectangle-selection.js";
export {
  createPrimitivePickable,
  PrimitivePickGeometry,
  type PickPrimitiveData,
  type PickPrimitiveKind,
  type PrimitivePickOptions,
  type PrimitivePickSurface,
} from "./primitive-pick.js";
export {
  FlyControls,
  type FlightKeyboard,
  type FlightSurface,
} from "./fly-controls.js";

export {
  TransformControls,
  type TransformAxis,
  type TransformMode,
  type TransformSpace,
  type TransformControlOptions,
} from "./transform-controls.js";

export { StaticBoxContact } from "./static-box-query.js";

export {
  FirstPersonControls,
  type FirstPersonSurface,
} from "./first-person-controls.js";

export { createMeshPickable } from "./mesh-pick.js";

export {
  createWideLinePickable,
  type WideLinePickOptions,
} from "./wide-line-pick.js";

export {
  SelectionHelper,
  type SelectionElement,
  type SelectionSurface,
} from "./selection-helper.js";

export {
  forwardCanvasInput,
  WorkerCanvasInput,
  type WorkerCanvasInputOptions,
} from "./worker-canvas-input.js";
export {
  type GestureSamples,
  type GamepadConnectionSource,
  bindGamepadConnections,
  SceneGestureEvent,
  bindGestures,
  routeWheel,
  routeGamepad,
  routeDoubleClick,
} from "./gesture-input.js";
