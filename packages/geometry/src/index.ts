export { normalizeSkinWeights, computeLineDistances } from "./draw-streams.js";
export { extrusionLayers } from "./extrusion-layers.js";
export { mergeGroups, splitGeometryByMaterial } from "./merge-groups.js";
export {
  packUnsignedNormals,
  unpackUnsignedNormals,
  type UnsignedNormalEncoding,
} from "./unsigned-normal.js";
export {
  quantizeAttribute,
  quantizeUvs,
  dequantizeAttribute,
  type QuantizedAttribute,
} from "./quantize-attribute.js";
export type { WebglBufferUsage, WebglGeometryUsage } from "./buffer-usage.js";
export const PACKAGE_NAME = "@fourjs/geometry";

export type {
  BufferGeometryOptions,
  GeometryDrawRange,
  GeometryGroup,
  GeometryBounds,
  GeometryDrawMode,
  GeometryIndexArray,
  MorphTargetStreams,
} from "./buffer-geometry.js";
export {
  BufferGeometry,
  geometryPrimitiveRange,
  setGeometryInstanceCount,
  setWebglGeometryUsage,
  MAX_MORPH_TARGETS,
} from "./buffer-geometry.js";
// --- R-21: §53 geometry base + bounding volume (begin) ---
export type { BoundingVolume } from "./geometry.js";
export { sortInstanceAttributes } from "./sort-instance-attributes.js";
export { Geometry } from "./geometry.js";
export { uvLayoutSvg, type UvLayoutOptions } from "./uv-layout.js";
export { exportDraco, type DracoEncoderModule } from "./draco-export.js";
export { exportAsciiStl, exportBinaryStl, type StlMesh } from "./stl-export.js";
export {
  raycastGaussianSplats,
  type GaussianRayHit,
} from "./gaussian-raycast.js";
export { gosperGeometry, hilbertGeometry } from "./fractal-lines.js";
export {
  buildMeshletLODs,
  type MeshletLevel,
  type MeshletLODs,
} from "./meshlet-lods.js";
export { decalGeometry, type DecalGeometryOptions } from "./decal.js";
export { dashedLineGeometry, type DashedLineOptions } from "./dashed-line.js";
export {
  buildMeshlets,
  type MeshletRange,
  type MeshletSet,
} from "./meshlets.js";

export { boxLineGeometry, type BoxLineOptions } from "./box-lines.js";
export { edgesGeometry, wireframeGeometry } from "./mesh-edges.js";
export { encodeRgbaPng } from "./glb-png.js";
export {
  exportGeometryGlb,
  exportMeshHierarchyGlb,
  prepareMeshHierarchyGlb,
  type GlbPunctualLight,
  type GlbCamera,
  type GlbMeshNode,
  type GlbExportScene,
  type GlbSurface,
  type GlbSkin,
  type GlbAnimation,
  type GlbAnimationChannel,
} from "./glb-export.js";
// --- R-21: §53 geometry base + bounding volume (end) ---
export type {
  PolyhedronGeometryOptions,
  SolidGeometryOptions,
} from "./polyhedron.js";
export {
  tetrahedronGeometry,
  octahedronGeometry,
  icosahedronGeometry,
  dodecahedronGeometry,
  polyhedronGeometry,
} from "./polyhedron.js";
export {
  spherePatchGeometry,
  type SpherePatchGeometryOptions,
} from "./sphere-patch.js";
export type { TorusKnotGeometryOptions } from "./torus-knot.js";
export { torusKnotGeometry } from "./torus-knot.js";
export type {
  CapsuleGeometryOptions,
  ExtrudeGeometryOptions,
  MultiShapeExtrudeGeometryOptions,
  HeightFieldGeometryOptions,
  LatheGeometryOptions,
  Point3D,
  SphereGeometryOptions,
  TaperedGeometryOptions,
  CylinderGeometryOptions,
  TorusGeometryOptions,
  TubeGeometryOptions,
} from "./primitives-3d.js";
export {
  capsuleGeometry,
  coneGeometry,
  cylinderGeometry,
  extrudeGeometry,
  heightFieldGeometry,
  latheGeometry,
  sphereGeometry,
  torusGeometry,
  tubeGeometry,
} from "./primitives-3d.js";
export type {
  BooleanOp,
  FillRule,
  PathArcCommand,
  PathClosestPoint,
  PathCloseCommand,
  PathCommand,
  PathCubicCommand,
  PathFillRings,
  PathLineCommand,
  PathMoveCommand,
  PathOffsetLineCap,
  PathOffsetLineJoin,
  PathOffsetOptions,
  PathOptions,
  PathQuadraticCommand,
  PathSegmentCommand,
  PathStrokeSegment,
} from "./path.js";
export {
  DEFAULT_FLATTEN_TOLERANCE,
  MAX_SUBDIVISION_DEPTH,
  Path,
  PathStrokeSegments,
  booleanOp,
  groupPathRings,
} from "./path.js";
export { appendPathSpline } from "./path-spline.js";
export { samplePathContours, sampleSpacedPathPoints } from "./path-points.js";
export type {
  SvgDocument,
  SvgDocumentParseOptions,
  SvgDocumentPath,
  SvgStrokeStyle,
  SvgViewBox,
} from "./svg-document.js";
export {
  DEFAULT_MAXIMUM_SVG_DOCUMENT_LENGTH,
  parseSvgDocument,
} from "./svg-document.js";
export type { SvgPathFormatOptions, SvgPathParseOptions } from "./svg-path.js";
export {
  DEFAULT_MAXIMUM_PATH_DATA_LENGTH,
  formatSvgPathData,
  parseSvgPathData,
} from "./svg-path.js";
export type {
  BoxGeometryOptions,
  CircleGeometry2DOptions,
  CircleSectorGeometry2DOptions,
  PlaneGeometryOptions,
  RingGeometryOptions,
  PolygonGeometry2DOptions,
} from "./primitives.js";
export {
  boxGeometry,
  circleGeometry2D,
  circleSectorGeometry2D,
  planeGeometry,
  polygonGeometry2D,
  ringGeometry,
} from "./primitives.js";
export {
  segmentedBoxGeometry,
  type SegmentedBoxGeometryOptions,
} from "./segmented-box.js";
export { geometryMemoryBytes, liveGeometryCount } from "./resource-memory.js";
export type {
  Point2D,
  PolygonTessellator,
  Polyline2D,
  StrokeAlignment,
  StrokeGeometryOptions,
  StrokeLineCap,
  StrokeLineJoin,
  StrokeMesh,
} from "./tessellation.js";
export {
  DEFAULT_MITER_LIMIT,
  earClippingTessellator,
  expandStroke,
  triangulatePolygon,
  triangulateFringe,
} from "./tessellation.js";

export {
  MeshSurfaceSampler,
  type SurfaceSampleAttributes,
} from "./surface-sampler.js";
export {
  CpuSkinning,
  CpuMorphing,
  type SkinDirections,
} from "./cpu-skinning.js";
export {
  axesGeometry,
  setAxesColors,
  gridGeometry,
  polarGridGeometry,
  type GridGuideOptions,
  type PolarGridGuideOptions,
} from "./guides.js";
export {
  CameraFrustumGeometry,
  type CameraFrustumGuideOptions,
} from "./camera-frustum.js";
export { exportObj, type ObjMesh } from "./obj-export.js";
export { wideLineGeometry, type WideLineOptions } from "./wide-lines.js";
export {
  WIDE_LINE_ROUND_CAP_SEGMENTS,
  defaultWideLineCap,
  type WideLineCap,
} from "./wide-line-caps.js";
export {
  exportPly,
  type PlyExportOptions,
  type PlyFormat,
  type PlyMesh,
} from "./ply-export.js";
export {
  roundedBoxGeometry,
  type RoundedBoxGeometryOptions,
} from "./rounded-box.js";

export {
  unwrapUVs,
  type UvAtlasInput,
  type UvAtlasOptions,
  type UvAtlas,
  type UvAtlasMesh,
} from "./unwrap-uvs.js";
export { splitMeshEdges } from "./split-edges.js";
export { creasedNormalsGeometry } from "./creased-normals.js";
export { computeTangents } from "./tangent-frames.js";

export {
  transformGeometry,
  centerGeometry,
  orientGeometry,
} from "./transform-geometry.js";
export {
  computeMorphBoundingBox,
  computeMorphBoundingSphere,
} from "./morph-bounds.js";

export { simplifyGeometryByVertexCount } from "./simplify-meshopt.js";
export { simplifyGeometry } from "./simplify.js";
export { MarchingCubesField } from "./marching-cubes.js";
export { marchingCubesCases } from "./marching-cubes-cases.js";
export { parametricGeometry } from "./parametric.js";
export {
  planeSurface,
  kleinSurface,
  mobiusSurface,
  mobiusTubeSurface,
} from "./parametric-surfaces.js";
export {
  ConvexHull,
  convexGeometry,
  type ConvexHullFace,
} from "./convex-hull.js";
export { applyExtrusionUVs, type ExtrusionUVMapper } from "./extrusion-uvs.js";
export { mergeAttributes, mergeGeometries } from "./merge-geometries.js";
export { shapeGeometry } from "./shape-geometry.js";

export { tessellateMesh } from "./tessellate-mesh.js";

export { mergeVertices } from "./merge-vertices.js";

export {
  rollerCoasterShadowGeometry,
  rollerCoasterSkyGeometry,
  rollerCoasterTreesGeometry,
  rollerCoasterTrackGeometry,
  rollerCoasterSupportsGeometry,
} from "./roller-coaster.js";
export { selectSculptSurface } from "./sculpt-selection.js";
export { TubeBrush } from "./tube-brush.js";
export { WaveDeformer, type WaveOptions } from "./wave-deformer.js";
export { sculptGeometry, type SculptDeformation } from "./sculpt.js";
export { fractureConvexHull } from "./convex-impact.js";

export {
  splitConvexHull,
  measureConvexHull,
  type ConvexCut,
  type ConvexSolid,
} from "./split-convex.js";

export { teapotGeometry, type TeapotGeometryOptions } from "./teapot.js";
export { loftGeometry, type LoftOptions } from "./loft.js";
export { packOctNormals, unpackOctNormals } from "./oct-normal.js";
export {
  interleaveAttributes,
  deinterleaveAttribute,
  remapVertexStream,
  type InterleavedVertices,
  type VertexArray,
  type VertexField,
  type VertexStream,
} from "./interleave-attributes.js";
export { withMikkTangents, type MikkTSpaceGenerator } from "./mikk-tangents.js";
export { expandDrawIndices, type ConnectedTopology } from "@fourjs/core";

export { Float16BufferAttribute } from "./float16-buffer-attribute.js";
export {
  BufferAttribute,
  type GeometryAttributes,
  type AttributeArray,
  type AttributeRate,
  type AttributeSize,
} from "./buffer-attribute.js";
export {
  worldWideLineGeometry,
  type WorldWideLineOptions,
} from "./world-wide-lines.js";
export {
  parseThreeBufferGeometry,
  type ThreeGeometryAsset,
} from "./three-geometry-json.js";

export {
  markAttributeRangesDirty,
  setAttributeElement,
  copyAttributeElement,
  transformAttribute,
} from "./edit-attribute.js";
export {
  InterleavedStream,
  deinterleaveGeometry,
} from "./interleaved-stream.js";
export { skyscraperGeometry, type SkyscraperOptions } from "./skyscraper.js";

export { treeGeometry, type TreeGeometryOptions } from "./tree-geometry.js";
export {
  placeForest,
  type ForestTerrain,
  type ForestPlacement,
  type ForestPlacementOptions,
} from "./forest-placement.js";
export { forestCanopyGeometry } from "./forest-canopy.js";
export {
  generateTerrain,
  type TerrainOptions,
  type GeneratedTerrain,
} from "./terrain-generator.js";
export { generateCity, type CityOptions } from "./city-layout.js";
export {
  subdivideSculptGeometry,
  decimateSculptGeometry,
} from "./sculpt-topology.js";
export {
  projectedExtrusionGeometry,
  type ExtrusionPath,
} from "./projected-extrusion.js";
export { extractPathShapes } from "./extract-path-shapes.js";
export {
  appendRelativePathEllipse,
  type RelativePathEllipseOptions,
} from "./path-relative-ellipse.js";
export {
  serializeThreePath,
  serializeThreeShape,
} from "./three-path-writer.js";
export { signedContourArea, isContourClockwise } from "./contour-area.js";

export {
  svgGradientPaint,
  type SvgGradient,
  type SvgGradientStop,
} from "./svg-gradient.js";

export { curveTubeGeometry } from "./curve-tube.js";

export { setMorphColorTargets } from "./morph-colors.js";

export {
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
  type StorageTypeClass,
} from "./storage-buffer-attribute.js";
export {
  tiledGroundGeometry,
  type TiledGroundGeometryOptions,
} from "./tiled-ground.js";
export { GeometryWorkLimitError } from "./work-limit.js";
