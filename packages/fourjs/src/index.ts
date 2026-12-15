// Native package namespaces. PhysJS loads a worker and is available only
// through fourJS/physics-physjs. Import aliases live under fourJS/compat/.
export * as core from "@fourjs/core";
export * as math from "@fourjs/math";
export * as scene from "@fourjs/scene";
export * as geometry from "@fourjs/geometry";
export * as materials from "@fourjs/materials";
export * as assets from "@fourjs/assets";
export * as motion from "@fourjs/motion";
export * as input from "@fourjs/input";
export * as serialization from "@fourjs/serialization";
export * as diagnostics from "@fourjs/diagnostics";
export * as particles from "@fourjs/particles";
export * as text from "@fourjs/text";
export * as render from "@fourjs/render";
export * as animation from "@fourjs/animation";
export * as physics from "@fourjs/physics";
export * as renderWebgpu from "@fourjs/render-webgpu";
export * as renderWebgl from "@fourjs/render-webgl";
export * as renderCanvas from "@fourjs/render-canvas";
export * as renderSvg from "@fourjs/render-svg";
export * as ui from "@fourjs/ui";
export * as physicsRapier from "@fourjs/physics-rapier";
export * as physicsBox2d from "@fourjs/physics-box2d";
export * as physicsSoft from "@fourjs/physics-soft";

// The umbrella owns integrations that span package boundaries. Each group
// names the symbols it exposes, so new implementation details stay private.
export * from "./exports/application.js";
export * from "./exports/serialization.js";
export * from "./exports/importers.js";
export * from "./exports/exporters.js";
export * from "./exports/three-io.js";
export * from "./exports/animation.js";
export * from "./exports/meshes.js";
export * from "./exports/city.js";
export * from "./exports/city-geometry.js";
export * from "./exports/rendering.js";
export * from "./exports/interaction.js";
export * from "./exports/guides.js";
export * from "./exports/webxr.js";

// Text draws combine layout, materials and scene nodes (§49, §56).
export { Text, type TextOptions } from "./text-node.js";
export {
  SdfTextMaterial,
  type SdfTextMaterialOptions,
} from "./sdf-text-material.js";
