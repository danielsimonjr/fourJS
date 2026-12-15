/**
 * The WebGL 2 / OpenGL ES 3.0 enumerants this package uses, by their normative
 * values. Individual bindings keep unused enumerants out of application bundles.
 */
/** `GL_POINTS` — one vertex per primitive. */
export const POINTS = 0x0000;
/** `GL_LINES` — two vertices per primitive. */
export const LINES = 0x0001;
/** `GL_TRIANGLES` — three vertices per primitive. */
export const TRIANGLES = 0x0004;
/** `GL_ZERO` — destination factor of the `"multiply"` blend mode (§57). */
export const ZERO = 0;
/** `GL_ONE` — destination factor of `"additive"`, source of `"screen"`. */
export const ONE = 1;
/** `GL_SRC_COLOR`; declared for completeness of the blend-factor set. */
export const SRC_COLOR = 0x0300;
/** `GL_ONE_MINUS_SRC_COLOR` — destination factor of `"screen"`. */
export const ONE_MINUS_SRC_COLOR = 0x0301;
/** `GL_SRC_ALPHA` — source factor of the straight-alpha blend (§66). */
export const SRC_ALPHA = 0x0302;
/** `GL_ONE_MINUS_SRC_ALPHA` — destination factor of the same blend. */
export const ONE_MINUS_SRC_ALPHA = 0x0303;
/** `GL_DST_COLOR` — source factor of the `"multiply"` blend mode. */
export const DST_COLOR = 0x0306;
/** `GL_DEPTH_BUFFER_BIT`, for `WebglContext.clear`. */
export const DEPTH_BUFFER_BIT = 0x00000100;
/** `GL_COLOR_BUFFER_BIT`, for `WebglContext.clear`. */
export const COLOR_BUFFER_BIT = 0x00004000;
/** `GL_STENCIL_BUFFER_BIT`, for `WebglContext.clear` (§67, R-7). */
export const STENCIL_BUFFER_BIT = 0x00000400;
// §67's eight comparisons (R-7). GL numbers them contiguously from `NEVER`,
// and the four shared with the depth function keep their depth-function
// names — `LEQUAL` below is `GL_LEQUAL` whichever test asks for it.
/** `GL_NEVER` — a stencil test that never passes. */
export const NEVER = 0x0200;
/** `GL_LESS`. */
export const LESS = 0x0201;
/** `GL_EQUAL` — the mask test: draw only where the mask was written. */
export const EQUAL = 0x0202;
/** `GL_LEQUAL` — the depth comparison this backend uses, and a stencil one. */
export const LEQUAL = 0x0203;
/** `GL_GREATER`. */
export const GREATER = 0x0204;
/** `GL_NOTEQUAL` — the inverse mask test. */
export const NOTEQUAL = 0x0205;
/** `GL_GEQUAL`. */
export const GEQUAL = 0x0206;
/** `GL_ALWAYS` — the stencil test's initial state, and what a mask pass uses. */
export const ALWAYS = 0x0207;
// §67's eight stencil operations (R-7). `KEEP`, `ZERO` and `REPLACE` are the
// three a flat mask needs; the increment/decrement pair is what a *nested*
// clip counts with, in both its saturating and its wrapping form.
/** `GL_KEEP` — leave the stored value alone; the initial state of all three ops. */
export const KEEP = 0x1e00;
/** `GL_REPLACE` — store the reference value. */
export const REPLACE = 0x1e01;
/** `GL_INCR` — increment, saturating at 255. */
export const INCR = 0x1e02;
/** `GL_DECR` — decrement, saturating at 0. */
export const DECR = 0x1e03;
/** `GL_INVERT` — bitwise-invert the stored value. */
export const INVERT = 0x150a;
/** `GL_INCR_WRAP` — increment, wrapping 255 to 0. */
export const INCR_WRAP = 0x8507;
/** `GL_DECR_WRAP` — decrement, wrapping 0 to 255. */
export const DECR_WRAP = 0x8508;
/** `GL_STENCIL_TEST` — disabled until a material declares `stencil` (§57). */
export const STENCIL_TEST = 0x0b90;
/** `GL_TEXTURE_MAG_FILTER`. */
export const TEXTURE_MAG_FILTER = 0x2800;
/** `GL_TEXTURE_MIN_FILTER`. */
export const TEXTURE_MIN_FILTER = 0x2801;
/** `GL_TEXTURE_WRAP_S`. */
export const TEXTURE_WRAP_S = 0x2802;
/** `GL_TEXTURE_WRAP_T`. */
export const TEXTURE_WRAP_T = 0x2803;
/**
 * `GL_NEAREST` — point sampling. The one place this tier uses it is §69's
 * shadow map (R-18): a `DEPTH_COMPONENT` texture is *not* filterable in
 * GLES 3.0, so `LINEAR` would leave it incomplete and sample as black. The
 * percentage-closer filter is therefore explicit taps in the shader rather
 * than hardware filtering — see `gl-shadow.ts`.
 */
export const NEAREST = 0x2600;
/** `GL_LINEAR` — bilinear sampling, and the default §77 filter (R-30). */
export const LINEAR = 0x2601;
/** `GL_NEAREST_MIPMAP_NEAREST` — point in level, one level (§77, R-30b). */
export const NEAREST_MIPMAP_NEAREST = 0x2700;
/** `GL_LINEAR_MIPMAP_NEAREST` — bilinear in level, one level (§77, R-30b). */
export const LINEAR_MIPMAP_NEAREST = 0x2701;
/** `GL_NEAREST_MIPMAP_LINEAR` — point in level, two levels (§77, R-30b). */
export const NEAREST_MIPMAP_LINEAR = 0x2702;
/** `GL_LINEAR_MIPMAP_LINEAR` — trilinear (§77, R-30b, 2026-08-21). */
export const LINEAR_MIPMAP_LINEAR = 0x2703;
/**
 * `GL_TEXTURE_MAX_ANISOTROPY_EXT` — the per-texture anisotropy limit of
 * `EXT_texture_filter_anisotropic` (§77, R-30b).
 *
 * Written with `texParameteri` rather than `texParameterf`: the extension
 * accepts both, `Texture.anisotropy` is an integer by construction (§85), and
 * an integer keeps this package's GL budget at the entry points it already
 * declares (see `WebglContext`).
 */
export const TEXTURE_MAX_ANISOTROPY_EXT = 0x84fe;
/**
 * `GL_MAX_TEXTURE_MAX_ANISOTROPY_EXT` — the device's ceiling, read once per
 * cache the first time a texture asks for anisotropy (§62, §77, R-30b).
 */
export const MAX_TEXTURE_MAX_ANISOTROPY_EXT = 0x84ff;
/**
 * `GL_TIME_ELAPSED_EXT` — `EXT_disjoint_timer_query_webgl2`'s elapsed-time
 * query target (§62 timestamp queries, A-1). Nanoseconds between
 * `beginQuery` and `endQuery`.
 */
export const TIME_ELAPSED_EXT = 0x88bf;
/**
 * `GL_GPU_DISJOINT_EXT` — `true` when the GPU reset its timers this
 * interval. A completed elapsed-time query whose disjoint flag is set is
 * discarded rather than published as `gpuFrameTime`.
 */
export const GPU_DISJOINT_EXT = 0x8fbb;
/** `GL_QUERY_RESULT` — the completed query's value (nanoseconds here). */
export const QUERY_RESULT = 0x8866;
/** `GL_QUERY_RESULT_AVAILABLE` — whether {@link GL.QUERY_RESULT} may be read. */
export const QUERY_RESULT_AVAILABLE = 0x8867;
/** Clockwise triangle winding. */
export const CW = 0x0900;
/** Front polygons when choosing cull faces. */
export const FRONT = 0x0404;
/** Back polygons when choosing cull faces. */
export const BACK = 0x0405;
/** `GL_CCW` — counter-clockwise front faces (§7a right-handed, Y-up). */
export const CCW = 0x0901;
/** `GL_CULL_FACE`, triangle culling enable. */
export const CULL_FACE = 0x0b44;
export const POLYGON_OFFSET_FILL = 0x8037;
/** `GL_DEPTH_TEST`. */
export const DEPTH_TEST = 0x0b71;
/** `GL_BLEND` — enabled around sprite and particle passes; see `webgl-renderer.ts`. */
/** Convert fragment alpha to a multisample coverage mask. */
export const SAMPLE_ALPHA_TO_COVERAGE = 0x809e;
export const BLEND = 0x0be2;
/** `GL_SCISSOR_TEST` — enabled for the lifetime of the renderer. */
export const SCISSOR_TEST = 0x0c11;
/** `GL_TEXTURE_2D` — the one texture target this tier binds (§77). */
export const TEXTURE_2D = 0x0de1;
/** `GL_TEXTURE_CUBE_MAP` (§77, R-30c). */
export const TEXTURE_CUBE_MAP = 0x8513;
/** `GL_TEXTURE_CUBE_MAP_POSITIVE_X`; faces +X, -X, +Y, -Y, +Z, -Z follow in order. */
export const TEXTURE_CUBE_MAP_POSITIVE_X = 0x8515;
/** `GL_TEXTURE_2D_ARRAY` (§77, R-30c). */
export const TEXTURE_2D_ARRAY = 0x8c1a;
/** `GL_TEXTURE_3D` (§77, R-30c). */
export const TEXTURE_3D = 0x806f;
/** `GL_TEXTURE_WRAP_R`. */
export const TEXTURE_WRAP_R = 0x8072;
/** Maximum byte length of a single WebGL 2 uniform block. */
export const MAX_UNIFORM_BLOCK_SIZE = 0x8a30;
/** Number of texture units addressable by the fragment stage. */
export const MAX_TEXTURE_IMAGE_UNITS = 0x8872;
/** Maximum texture dimension. */
export const MAX_TEXTURE_SIZE = 0x0d33;
/** `GL_UNSIGNED_BYTE` — the RGBA8 texel component type. */
export const UNSIGNED_BYTE = 0x1401;
/** `GL_UNSIGNED_SHORT` — index type of a `Uint16Array` index buffer. */
export const UNSIGNED_SHORT = 0x1403;
/** `GL_UNSIGNED_INT` — index type of a `Uint32Array` index buffer. */
export const UNSIGNED_INT = 0x1405;
/** `GL_FLOAT` — the position attribute's component type. */
export const FLOAT = 0x1406;
/** `GL_DEPTH_COMPONENT` — the texel *format* of a depth texture (R-18). */
export const DEPTH_COMPONENT = 0x1902;
/** `GL_RGBA` — the texel upload format. */
export const RGBA = 0x1908;
/** `GL_CLAMP_TO_EDGE` — the default wrap mode of a §77 texture (R-30). */
export const CLAMP_TO_EDGE = 0x812f;
/** `GL_REPEAT` — §77's tiling wrap mode (R-30, 2026-08-13). */
export const REPEAT = 0x2901;
/** `GL_MIRRORED_REPEAT` — §77's mirrored tiling wrap mode (R-30). */
export const MIRRORED_REPEAT = 0x8370;
/**
 * `GL_DEPTH_COMPONENT16` — storage format of a render target's depth
 * renderbuffer (R-4). The narrowest depth format WebGL 2 guarantees is
 * renderbuffer-renderable everywhere; 24-bit depth and packed
 * depth-stencil are staged with §67 and §69 (see `gl-render-target.ts`).
 */
export const DEPTH_COMPONENT16 = 0x81a5;
/**
 * `GL_DEPTH_COMPONENT24` — sized internal format of a *samplable* depth
 * attachment (R-18, §69). Twenty-four bits rather than the renderbuffer's
 * sixteen because a shadow map's whole content is a depth *comparison*, and
 * 16-bit quantization over a 100 m volume shows as banded self-shadowing
 * before any bias can help; WebGL 2 requires this format for textures.
 */
export const DEPTH_COMPONENT24 = 0x81a6;
/** Floating-point depth for reverse-depth targets. */
export const DEPTH_COMPONENT32F = 0x8cac;
/** Floating-point depth with an eight-bit stencil attachment. */
export const DEPTH32F_STENCIL8 = 0x8cad;
/**
 * `GL_DEPTH24_STENCIL8` — the packed depth-plus-stencil renderbuffer storage
 * a render target asks for with `stencil: true` (R-7, §67).
 *
 * Packed rather than a separate `STENCIL_INDEX8` renderbuffer: WebGL 2
 * guarantees this combination is framebuffer-complete, a separate stencil
 * attachment beside a separate depth attachment is not guaranteed to be, and
 * one renderbuffer is one allocation. The consequence is stated where it
 * matters (`gl-render-target.ts`): the packed form is a *renderbuffer*, so a
 * target cannot ask for a stencil and R-18's samplable `depthTexture` at once.
 */
export const DEPTH24_STENCIL8 = 0x88f0;
/** `GL_DEPTH_STENCIL_ATTACHMENT` — where {@link GL.DEPTH24_STENCIL8} attaches. */
export const DEPTH_STENCIL_ATTACHMENT = 0x821a;
/** `GL_TEXTURE0` — the one texture unit the sprite pipeline samples from. */
export const TEXTURE0 = 0x84c0;
/** `GL_RGBA8` — the sized internal format of an MVP-tier texture. */
export const RGBA8 = 0x8058;
export const RGBA16F = 0x881a;
/** Sized linear RGBA binary32 internal format. */
export const RGBA32F = 0x8814;
export const HALF_FLOAT = 0x140b;
/**
 * `GL_SRGB8_ALPHA8` — the sized internal format of a texture whose texels are
 * sRGB-encoded (§60a, R-15).
 *
 * Chosen instead of a decode in the shader because the hardware does it on
 * *sample*, i.e. before filtering: bilinear interpolation between two
 * sRGB-encoded texels is wrong in exactly the way a colour space exists to
 * prevent, and a shader-side `pow` would interpolate first and decode after.
 * The alpha channel of this format is **not** encoded, which matches
 * `srgbToLinearRGBA`'s rule that alpha is coverage, not light.
 */
export const SRGB8_ALPHA8 = 0x8c43;
/** `GL_ARRAY_BUFFER` — vertex attribute storage. */
export const ARRAY_BUFFER = 0x8892;
/** `GL_ELEMENT_ARRAY_BUFFER` — index storage; part of vertex-array state. */
export const ELEMENT_ARRAY_BUFFER = 0x8893;
/** `GL_STATIC_DRAW` — the only usage hint this tier uploads with. */
export const STATIC_DRAW = 0x88e4;
/** `GL_FRAGMENT_SHADER`. */
export const FRAGMENT_SHADER = 0x8b30;
/** `GL_VERTEX_SHADER`. */
export const VERTEX_SHADER = 0x8b31;
/** `GL_COMPILE_STATUS`. */
export const COMPILE_STATUS = 0x8b81;
/** `GL_LINK_STATUS`. */
export const LINK_STATUS = 0x8b82;
/** `GL_FRAMEBUFFER_COMPLETE` — the one status a usable framebuffer reports. */
export const FRAMEBUFFER_COMPLETE = 0x8cd5;
/** `GL_COLOR_ATTACHMENT0` — a render target's colour texture (R-4). */
export const COLOR_ATTACHMENT0 = 0x8ce0;
/** `GL_DEPTH_ATTACHMENT` — a render target's depth renderbuffer (R-4). */
export const DEPTH_ATTACHMENT = 0x8d00;
/** `GL_FRAMEBUFFER` — the bind point for both drawing and attaching (R-4). */
export const FRAMEBUFFER = 0x8d40;
/** `GL_RENDERBUFFER` — the bind point for depth storage (R-4). */
export const RENDERBUFFER = 0x8d41;
