# @fourjs/materials

Set the appearance of a [fourJS](../../README.md) surface with a material.
Start with `UnlitMaterial` for flat color, `LitMaterial` for diffuse lighting
or `StandardMaterial` for metallic and rough surfaces. See the
[materials guide](../../docs/guides/materials-and-render-graph.md) and
[specification §57–60](../../docs/SPECIFICATION.md).

Use `fourJS/materials` in workspace applications or `@fourjs/materials` for
the individual package. Its npm name is `@danielsimonjr/fourjs-materials`.

## What's here

- **`Material`** — the §57 base: the seven shared members (`stencil` among them, R-7) every class below extends.
- **`UnlitMaterial`** — flat-color material (`ColorRGBA`, re-exported from `@fourjs/math`); color is read per draw, so in-place tuple animation works.
- **`SpriteMaterial`** — textured-quad material over the `SpriteTexture` contract (§55/§77 MVP tier), used by `@fourjs/render`'s `Sprite`.
- **`LitMaterial`** (§68) — the Lambert diffuse tier: `color × (ambient + lightColor · max(N·−L, 0))`.
- **`StandardMaterial`** (§59) — glTF-compatible metallic-roughness: `baseColor`, `metalness`, `roughness`, `emissive`, and the `map` / `metalRoughnessMap` / `emissiveMap` / `normalMap` / `occlusionMap` slots. On WebGL 2 it draws behind `registerStandardPipeline()`; without that call the renderer **skips** those draws and says so (§59).
  A standard material with `alphaCutoff` discards fragments whose base alpha falls below the threshold. Base alpha includes the base colour, opacity, base-colour texture and enabled vertex alpha. With `vertexColors: true`, the standard surface multiplies its base RGBA by the interpolated geometry colours. Colourless primitives retain their base colour. Surviving fragments are opaque. The same coverage applies to picking and shadow casters.
  The dielectric clearcoat layer accepts linear `clearcoatMap` (red strength), `clearcoatRoughnessMap` (green roughness), and `clearcoatNormalMap` (tangent-space RGB). Each slot has independent UV selection and transforms. `clearcoatNormalScale` scales the tangent-space XY components.
- **`StencilState`** (§57) — the per-material stencil packet, with `MAX_STENCIL_VALUE`.
- **The node-material shader system** (§60, RFC 0001) — `ShaderGraphBuilder` / `ShaderExpression` / `ShaderFunction` / `ShaderOperatorRegistry` build the IR, `analyzeShaderGraph` + `freezeShaderGraph` + `forEachShaderNodeReference` validate and walk it, `NodeMaterialBuilder` compiles it into a `NodeMaterial`, and `ShaderVariantSet` + `createShaderSourceMap` carry the variants. Bounds are `MAX_SHADER_GRAPH_NODES` / `MAX_SHADER_GRAPH_TEXTURES`; the emitters register from the backends (`registerNodeMaterialPipeline()`, `registerWebgpuNodeMaterialPipeline()`).
- **`liveMaterialCount`** (§83) — the material half of the resource-accounting pair.

## Points, outlines and vertex colors

`PointMaterial` controls the size, perspective attenuation, base color, vertex colors, sprite texture and alpha cutoff of a native `PointCloud`. Set `sizeAttenuation: false` for constant pixel footprints.

`HullOutlineMaterial` shades expanded back faces for closed triangle meshes with normals. Its mutable `thickness` is measured in clip space. `setColor([r,g,b])` updates the linear ink color. For other view-dependent shaders, `ShaderGraphBuilder.modelViewProjection()` supplies the current draw's model-to-clip transform in surface graphs.

Surface graphs can read `builder.vertexColor(index)`. Set zero reads the geometry’s packed RGBA colors. Positive indices read `color1`, `color2` and subsequent named vertex streams. Missing sets produce opaque white, including when one material is shared across differently colored geometries.

## Standard material maps

Use `new StandardMaterial({ roughnessMap, metalnessMap })` to multiply the roughness factor by green from one image and the metalness factor by blue from another. A missing image leaves the corresponding scalar unchanged. Use `setMetalRoughnessMaps(roughness, metalness)` to replace both sources. The caller owns the sources, and marked texel edits appear on the next draw. Separate maps share one GPU texture binding. Distinct images require live, linear CPU-backed R8, RG8 or RGBA8 texels of equal dimensions and sampler settings, or one 1×1 input. Set the UVs separately through the `roughnessMap` and `metalnessMap` transform slots. USDZ can store both UV transforms. glTF requires both active channels to share one UV set and transform.

## Sprite regions and custom shading

Set the frame region on the [sprite](../render/src/sprite.ts). The
[renderer](../render/README.md) handles paints and strokes. For programmable
shading, follow the [custom shader guide](../../docs/guides/custom-shaders.md).
See the [node material tests](tests/node-material.test.ts) for shader examples.

## Toon shading

`ToonMaterial` shades each direct light with two diffuse bands. Its optional `gradientMap` samples the red channel from left to right as the surface normal turns toward the light. A nearest-filtered linear texture produces discrete bands. Gradient lookup works on geometry without texture coordinates. Ambient light, baked light and emission retain their continuous response. Use the forward renderer for toon surfaces.

Use `createToonShaderMaterial({ style, lightDirection, lightColor, ambientColor, baseColor, lineColors })` for the four r187 addon styles. Choose `"rim"`, `"bands"`, `"hatching"` or `"dotted"`. Colors are linear RGB and the directional vector is in view space. The node-material pipeline interpolates the vertex results before shading and anchors the ink patterns in physical framebuffer pixels. Change lighting or ink with `setUniform("lightColor", rgb)` or `setUniform("lineColor1", rgb)`.

## Standard material shading

`StandardMaterial.flatShading` uses the geometric face normal for each triangle, including on indexed meshes with shared vertices and meshes without authored normals. Toggle it per material to switch between faceted and smooth lighting. Base and clearcoat normal maps perturb the selected normal on both WebGL2 and WebGPU.

`StandardMaterial.lightMap` supplies baked diffuse irradiance. `lightMapChannel` selects primary UVs (`0`, the default) or secondary UVs (`1`, using `BufferGeometry.uvs1`). `lightMapIntensity` defaults to one. Both native GPU backends decode the texture's declared color space, multiply linear irradiance by intensity and diffuse albedo, and divide by π. Ambient occlusion attenuates this indirect light. Dynamic lighting and emission retain their normal contributions. Use a linear HDR texture for irradiance above one.

Standard materials select either native UV stream per texture binding. For example, `textureTransforms: { map: { texCoord: 1 }, occlusionMap: { texCoord: 0 } }` samples base colour at `BufferGeometry.uvs1` and occlusion at `uvs`. Supply both streams when selecting the secondary set. Each slot's offset, repeat and rotation apply to the selected coordinates.

For a centered image crop, call `material.setTextureTransform("map", fitTextureUv(texture, surfaceWidth / surfaceHeight, "cover"))`. Use `"contain"` to fit the entire image, with the texture's wrap mode controlling the margins, or `"fill"` to map the full image across the surface. Each material can fit the same texture independently. Pass `null` or `undefined` for an image that is still loading to fit a square placeholder.

`StandardMaterial.clearcoat` sets the coverage of a dielectric top layer and
`clearcoatRoughness` controls its specular highlight. Both accept values from
zero to one. The WebGL and WebGPU standard pipelines evaluate the layer for
directional and punctual lights. The glTF loader reads the uniform factors
from `KHR_materials_clearcoat`.

### Dielectric specular reflection

`specularIntensity` scales dielectric reflections from zero to one. `specularColor` multiplies the linear RGB reflectance calculated from `ior`. Its components may exceed one. Both factors default to one, and fully metallic shading uses the base color. The intensity map uses alpha, while the color map samples RGB with sRGB decoding for authored color images. Each slot supports its own UV transform. glTF imports and GLB exports preserve these settings through `KHR_materials_specular`.

### Transmission

Set `transmission` between zero and one on a dielectric standard material. Each camera captures its opaque geometry and background for refraction. The red channel of `transmissionMap` scales the factor and supports per-slot UV transforms. `thickness` controls the refraction path in local scene units and defaults to zero for a thin sheet. The surface IOR bends the ray, roughness blurs the image, and base color tints it.

Set `dispersion` above zero to split the refracted red, green, and blue paths by wavelength. The green ray uses the surface IOR. Red bends less and blue bends more. The default of zero uses a single refracted path. glTF import and GLB export preserve the coefficient through `KHR_materials_dispersion`.

The camera capture excludes blended and transmissive geometry. Rays reaching the edge sample the nearest capture texel. glTF import and GLB export support `KHR_materials_transmission`. glTF import and export also support `KHR_materials_volume`: `thickness` is a local-space path length and `thicknessMap` multiplies it by its linear green channel. The RGB `attenuationColor` gives the light remaining after one world-space `attenuationDistance`. A zero-thickness surface or infinite attenuation distance transmits without absorption.

Each camera packs the independent transmission and thickness textures of a mapped volume into one screen-space optical image, preserving per-slot UVs, transforms and filtering. Distinct materials have independent images. The final refraction draw uses the existing transmission sampler, including when a volume also uses sheen, clearcoat, shadows and environment lighting.

`StandardMaterial.sheenColor` takes linear RGB in [0,1]. Black disables the sheen layer. `sheenRoughness` sets its width. WebGL and WebGPU evaluate the Charlie distribution under directional and punctual lights and integrate a fitted sheen response under cube environment lighting. The glTF `KHR_materials_sheen` color map contributes sRGB-decoded RGB and the roughness map contributes linear alpha. Each map supports its own UV set and transform.

`StandardMaterial.iridescence` sets the thin-film strength from zero to one.
`iridescenceIOR` defaults to 1.3 and `iridescenceThicknessRange` defaults to
[100, 400] nanometres. A linear red map scales strength and a linear green map
interpolates thickness across that range. Without a thickness map the surface
uses the maximum thickness. Both maps have independent UVs and transforms.
WebGL and WebGPU evaluate film interference under direct and environment light.
glTF import and GLB export preserve these properties through `KHR_materials_iridescence`.

A standard material's `anisotropy` ranges from zero to one. The native
`anisotropyRotation` rotates its specular lobe in the tangent plane in
radians. An optional linear map stores the tangent direction in red and
green, and scales strength with blue. The glTF reader and GLB writer adapt
these directions to the native upward V axis. `anisotropyMapFlipY` accepts
a map authored in a downward V basis. Direct lights evaluate anisotropic GGX
and environment reflections follow the bent reflection direction.

Base and clearcoat normal maps use a mesh’s authored tangent direction and
handedness when available. Without tangents, the renderer reconstructs the
frame using the selected texture coordinates. Each layer’s map can use a
downward-V convention through `normalMapFlipY` or `clearcoatNormalMapFlipY`.
The glTF importer and exporter convert between the two conventions.

`ShadowMaterial` draws the tint of a cast shadow onto the existing background. Its default tint is black, its default opacity is one, and illuminated areas preserve the destination RGBA. Use it on a mesh with `receiveShadow = true` and disable `castShadow` on a receiver that should contribute no shadow of its own. A shadow-casting directional, spot or point light supplies visibility according to the renderer's registered shadow support. The default source-over blending also works on transparent render targets. Set `color` or `opacity` to tint or soften the shadow, and use an ordinary mesh material for a visible receiver surface.

### Diffuse transmission

`diffuseTransmission` moves a fraction of the dielectric diffuse response from the lit side of a surface to its opposite side. `diffuseTransmissionColor` controls the transmitted linear RGB independently of reflected base color. The factor map uses linear alpha and the color map uses sRGB RGB. Both maps retain independent UV sets and transforms. Metalness and specular transmission reduce the remaining diffuse energy. Thin surfaces scatter locally. Volumes use the authored optical thickness and Beer–Lambert attenuation as a local approximation of transport through the medium.

Both GPU backends support directional, punctual, ambient, probe and cube environment lighting. For mapped diffuse transmission, each camera samples the authored textures into a per-material color/strength image. A second region stores occlusion and thickness when needed. The image uses the existing occlusion texture binding, preserving the baseline sampler count.

### Thickness-based subsurface scattering

`createSubsurfaceMaterial({ thicknessMap, thicknessColor, thicknessScale })` adds view-dependent light transmission to a Blinn–Phong surface. Use a linear data texture for the thickness map. The red channel scales the scattering tint. Without a texture the thickness is one. The optional albedo map and base color affect the reflected surface component.

Register the backend’s node-material pipeline before initialization. Directional, point and spot lights contribute to scattering. Point and spot illumination follows inverse-square distance, range and cone attenuation. The primary directional light can also supply a shadow mask. Set `thicknessDistortion` to bias the scattering direction toward the surface normal, `thicknessPower` to narrow the lobe, `thicknessScale` to change its strength, and `thicknessAmbient` to add an angle-independent contribution per light. `thicknessAttenuation` scales both contributions. These uniforms can change after construction with `setUniform`.

### Matcap shading

`createMatcapMaterial({ matcap, color, map })` shades each normal with the corresponding point on a capture sphere. Register the node-material pipeline for the selected GPU backend. The capture path works on geometry without UVs. With no capture texture, a grey gradient follows the projected normal as in r187. The optional albedo map uses the chosen UV channel and affine transform; vertex colors can tint it. Supply painted captures as sRGB and linear radiance as linear. Albedo and tint alpha multiply the alpha map’s green channel. The alpha map can use an independent UV transform. The material supports alpha cutoff, stochastic alpha hash and transparent blending. A graph can reuse the same coordinates with `builder.matcapUv()`. Scene snapshots resolve the material and its textures through the native resource catalog.

### Height maps

On `StandardMaterial`, setting `normalScale` or `clearcoatNormalScale` sets both tangent-space axes of that layer. Set `normalScaleY` or `clearcoatNormalScaleY` afterward to give the green channel its own signed strength. Each Y scale also accepts zero. The layer’s `normalMapFlipY` or `clearcoatNormalMapFlipY` convention applies after scaling.

Set `heightMapped` on a standard material to interpret the red channel of its normal texture as height. The signed `normalScale` controls the slope. Both GPU backends evaluate the height gradient in world space.

### Rough diffuse reflection

`StandardMaterial.retroreflectivity` blends the ordinary GGX specular response with light returned toward its source. Values range from 0 to 1. Direct lights and environment maps use this weight for the base layer, leaving clearcoat and sheen independent. Three physical material JSON preserves it.

Set `StandardMaterial.diffuseRoughness` from 0 to 1 to control EON diffuse reflection. Zero gives Lambertian reflection. Direct lights use the directional BRDF, while ambient, probe and environment lighting use its hemispherically integrated response. Specular microfacet roughness stays independent. The optional `diffuseRoughnessMap` uses linear red and supports its own UV set and transform. Both glTF import and GLB export support `KHR_materials_diffuse_roughness`.

### Depth comparisons

`Material.depthFunc` compares incoming fragment depth to stored depth when `depthTest` is enabled. Both native GPU backends default to `"lequal"`, so a later coplanar draw passes. The available predicates are `"never"`, `"less"`, `"equal"`, `"lequal"`, `"greater"`, `"notequal"`, `"gequal"`, and `"always"`. GPU mesh picking uses the same comparison. Set `depthWrite` separately to control updates to stored depth.

Triangle materials select the authored `"front"`, `"back"` or `"double"` side. The default is `"front"`. A reflected mesh transform preserves the authored front winding. Lit and standard materials shade the visible back using its outward-facing normal. Shadow casters default to the opposite side of a single-sided material. To make a thin plane cast from either light direction, set `material.shadowSide = "double"`. Double-sided transparent triangles blend their back faces before their front faces. Set `forceSinglePass: true` to draw both faces together, for example on flat foliage.

For coplanar decals, set `polygonOffset: { factor: 0, units: -4 }` on the overlay material. A negative bias pulls a triangle toward the camera in forward and reversed depth. The slope factor scales with fragment depth slope, and the integer units apply a constant offset. Set the property to `undefined` to remove it.

Integer expressions support `bitAnd`, `bitOr`, `bitXor`, `bitNot`, `shiftLeft`, and `shiftRight`. Use the same signedness for bit masks. Shift counts are unsigned values from 0 through 31, passed as a scalar for all lanes or one value per lane. Right shifts preserve the sign of signed values. Call `hash()` on a scalar uint to generate a deterministic PCG value in the unit interval.

Create a local value with `const cursor = builder.variable(initial)`. Read `cursor.value` to capture the current expression. `incrementBefore()` and `decrementBefore()` return the updated scalar or vector. `increment()` and `decrement()` capture the previous first lane as a signed 32-bit integer before updating all lanes, matching r187’s postfix conversion. Previously captured expressions retain their values.

Use `countOneBits()`, `countLeadingZeros()`, and `countTrailingZeros()` on signed or unsigned integer expressions. Each lane returns a 32-bit integer with the original signedness. Both zero-count functions return 32 for a zero lane. Use `builder.integer("ivec3", [-1, 0, 4])` for exact constants or `builder.packed("toIvec3", value)` to convert a runtime vector.

Use `builder.mix(a, b, weight)` to interpolate scalar or vector endpoints. A vector endpoint or weight sets the output width, and scalar endpoints broadcast to every lane.

Numeric shader expressions support `square()`, `cube()`, `fourthPower()`, signed `cbrt()`, `reciprocal()`, `inverseSqrt()`, `oneMinus()` and componentwise `difference(other)`. Use `lengthSq()` for a scalar or vector’s squared magnitude.

Use `shaderCotangentFrame(builder, position, normal, uv)` to derive the tangent, bitangent and normal matrix from fragment derivatives. Supply positions, unit normals and the surface-to-eye direction in the same space. For an authored basis, assemble its axes with `builder.matrixFromColumns(tangent, bitangent, normal)`. Pass either matrix to `shaderParallaxDirection`, then use `shaderParallaxUv` to displace texture coordinates. `shaderAnisotropicBentNormal` computes a reflection normal from the view direction, anisotropy bitangent, material anisotropy and roughness.

Call `matrix.inverse()` on a nonsingular mat2, mat3, or mat4 shader expression to obtain its inverse with the same dimensions.

Use `shaderTriangleNoise3d(builder, position, speed, time)` for a time-varying scalar field. The graph combines four octaves at a three-dimensional position and accepts signed speed.

Use `shaderTextureBicubicLevel(builder, "albedo", level, uv)` for cubic B-spline filtering at integer or fractional mip levels. `shaderTextureBicubic` accepts a normalized filtering strength, with zero selecting the base level. Bind a linearly filtered 2D texture with a full mip chain for positive levels. Both functions use the mesh UVs by default and respect the sampler’s wrap settings.

Use `builder.triplanarTexture("albedo", { ySampler: "top", scale: 2 })` to project textures along the three axes. Bind the named textures on the material. Omitted Y and Z samplers share the X texture. The local vertex position and normal supply the coordinates and blend weights by default. Supply `position`, `normal`, or a shader-valued `scale` to control the projections.

Use `new ShaderUniformArray("bones", "mat4", 8)` to declare eight runtime-indexed uniform matrices. Call `bones.element(builder, index)` for a shader value, then `bones.set(material, flatComponents)` to bind or update the values. The index truncates and clamps to the table bounds. Matrices use column-major order. For screen passes, pass `bones.bindings(flatComponents)` in the uniform map. Each element uses an ordinary named uniform slot; reserve the generated names (for example `bones_0`) for the array. Signed and unsigned integer scalar/vector arrays use a second slot per entry to preserve all 32 bits. Array size is limited by the graph and the backend's available uniforms.

To change only selected components, call `bones.addUpdateRange(start, count)` before `bones.set(material, flatComponents)`. Each range counts scalar entries in the full flat array. A successful set consumes the ranges for that material. Validation failure leaves both the material and the pending ranges intact. Call `bones.clearUpdateRanges()` to restore whole-array updates. These ranges limit host-side uniform edits. The renderer decides how much data to upload.

Declare a typed record with `new ShaderStructType({ tint: "vec3", id: "uint" })`. Use `type.create(builder, { tint: [0.2, 0.4, 0.6], id: 7 })` to initialize the fields. A record can read or assign an expression by field name. Earlier reads retain the value before the assignment. Use `type.element(builder, records, index)` to select a record at a shader-computed index. The graph serializes these operations as checked field expressions.

Use `type.pack(records)` for a WebGPU storage-buffer upload. `type.members` gives the byte offsets and `type.byteStride` gives the spacing between records. Pack matrices in column-major order. Each three-float column in a `mat3` occupies 16 bytes.

Use `builder.unary("sqrt", source)` for componentwise square roots of floats or vectors. The same graph operation accepts `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`, `atanh`, `sign`, `ceil`, `trunc`, `exp`, `exp2`, `log`, `log2`, `radians`, and `degrees` on both GPU backends.

Use `base.pow(exponent)`, `value.mod(divisor)`, and `y.atan2(x)` for componentwise binary shader math. Either scalar operand broadcasts to the width of the other operand. Modulo uses `value - divisor * floor(value / divisor)`, so a nonzero result has the divisor’s sign. Use a nonzero divisor. For portable powers use positive bases, or a zero base with a positive exponent. The two-argument angle returns radians in the appropriate quadrant. The origin has no defined angle.

Use `a.distance(b)` for scalar or vector distance, `a.cross(b)` for a right-handed 3D cross product, and `incident.reflect(unitNormal)` to reflect a vector. Operands must have matching dimensions.

Shader expressions also support componentwise `value.clamp(low, high)`, cubic interpolation with `value.smoothstep(low, high)`, direction refraction with `incident.refract(unitNormal, eta)`, and normal orientation with `normal.faceForward(incident, referenceNormal)`. Refraction returns a zero vector during total internal reflection.

Fragment shader expressions support `dFdx()`, `dFdy()` and `fwidth()` on floats and vectors. The derivatives measure change per pixel, with positive Y pointing up on both backends. They can drive an antialiased edge in the color graph. Vertex displacement cannot use fragment derivatives.

Use `builder.mat2([m00, m10, m01, m11])` for a column-major 2×2 matrix, or pass two `vec2` column expressions. `builder.mat2()` is identity. `builder.uniform("basis", "mat2")` binds four column-major components through either raster backend. Matrices support matrix and vector multiplication in either order, scalar scaling, addition, subtraction, transpose and determinant. Four-component values passed directly to `constant()` remain vectors.

A shader texture sample accepts `.level(lod)` to select a mip level and `.bias(offset)` to offset the derivative-selected level. Both take a scalar expression. For example, `builder.texture(map).level(2)` samples mip two. Explicit levels work in vertex displacement and fragment color. Biased samples require a fragment stage.

### Custom blending

Assign a mode from `customBlending({ equation, src, dst, equationAlpha, srcAlpha, dstAlpha, constant })` to a material’s `blendMode`. Omitted alpha settings inherit the RGB settings. The constant is an RGBA tuple in the range 0 to 1. WebGL2 requires RGB source and destination factors to use the same kind of constant when both use one. The mode is immutable and can be shared. Assign another mode to change the blend state between draws. Set `transparent` when the material needs transparent draw ordering.

Use `sample.grad(dx, dy)` to select a mip from explicit spatial gradients in the fragment stage. Supply two `vec2` gradients for a 2D or array texture and two `vec3` gradients for a volume or cube. An array sample still takes its layer from the coordinate’s third component.

Set `material.alphaToCoverage = true` to convert fragment alpha into sample coverage on a multisampled target. Covered samples participate in depth testing and writing. Standard materials with an alpha cutoff smooth the threshold over the fragment alpha derivative.

Set `StandardMaterial.alphaHash` to render partially transparent layers with normal depth writes and opaque surviving samples. Keep blending disabled. The object-space threshold uses the projected pixel footprint to choose between adjacent noise scales. Base opacity, albedo texture alpha and vertex alpha multiply before the threshold test.

Surface node graphs can call `builder.directionalShadow(worldPosition, worldNormal)` with
two world-space vec3 expressions. Its scalar result ranges from zero (occluded) to one (lit).
The graph samples the renderer’s active directional shadow, including cascades. It returns one
when no directional light casts a shadow or the mesh disables `receiveShadow`. Multiply the
lighting contribution that the caster should block by this value.

`builder.integerTexel(texture, pixel)` loads an exact RGBA8 signed or unsigned texel into a surface graph. Pixel coordinates truncate toward zero and clamp to the 2D base level. The graph receives unnormalized components in the range −128…127 for `rgba8sint` and 0…255 for `rgba8uint`. Both formats use four packed bytes per texel. Encode signed components as two’s-complement bytes. Full uploads and regional updates use the same representation.

For a centered rotation, shear, or an imported affine transform, call `material.setTextureTransform("map", { matrix, texCoord: 0 })` with a `Matrix3`. The material copies its coefficients. Supply a new binding after editing the matrix. The GLB and USDZ material exporters preserve representable scale, rotation and translation. Bake sheared coordinates into a UV stream before exporting them.

`mapTextureUv(texture, uv, out, matrix?, flipY?)` maps picking coordinates through an optional UV matrix, wraps each texture axis, and optionally converts V to a top-first image coordinate. For a centered texture rotation, build the matrix with `Matrix3.setUvTransform`. Supply the input vector as `out` to update it in place.

A surface graph can read `builder.faceDirection()` in its fragment output. It returns +1 on a front-facing primitive and −1 on a back-facing primitive, accounting for the renderer's winding state and reflected transforms. Classic double-sided Lambert and Phong graphs use it to orient the lighting normal.

Surface graphs read the second geometry UV set with `builder.attribute("uv1")`. Classic lighting accepts independent `textureCoordinates` entries for diffuse, emissive, specular, baked-light and ambient-occlusion maps, each selecting a UV channel and optional homogeneous UV matrix.

SpriteMaterial accepts an `alphaCutoff` and `alphaHash` for color draws. Both use texture alpha multiplied by tint alpha and opacity. Hashing is anchored in the sprite’s local coordinates and uses the same derivative-scaled threshold as standard surfaces. Cutout and hashed sprites use individual draws and honor their transparent blend setting.

Classic Lambert and Phong tangent-space normal maps use the geometry’s authored tangent direction and fourth-component handedness when present. Both raster backends transform the tangent and bitangent into world space per vertex and interpolate them across the face. Geometry without tangents uses the position and UV derivatives. A shared material selects the frame separately for each draw.

Set `builder.output.coverage` to a scalar expression to discard a surface fragment when its value is nonpositive. Construct the predicate before later color work to place the conditional discard first in the generated shader. A discarded fragment leaves color and depth untouched. This applies to the surface color pass.

For a constant-pixel-width dashed stroke, enable `pathUvs` on `wideLineGeometry` and assign `shaderLineDashMask(builder, { length, gap, scale, offset })` to `builder.output.coverage`. Scale multiplies local path distance before adding the signed offset. Dash length and gap use those scaled units and must sum to a positive period. Each input accepts a scalar graph expression, so editing dash uniforms takes effect without rebuilding geometry. Call `shaderLineDashDistance(builder, options)` to reuse the same scaled path coordinate for another fragment output, such as coloring a dash along its length.

Set `builder.alphaDiscard` on a surface graph to clip at a positive cutoff, apply object-space hashed alpha, or combine both. The cutoff is applied to the output alpha times material opacity. The optional smooth cutoff uses fragment derivatives for alpha-to-coverage, and the opaque option writes unit alpha for surviving samples.

`MaterialUniformGroup` shares live typed uniform storage between compatible node materials. Add named values using their shader types, bind one or more materials, and call `set` to publish a change. The release function from `bind` detaches a material at its current values. Use `copyTo(material)` to copy the current values into a compatible material. For object, render, animation-frame or manual update timing, pass the group to `ShaderUniformGroup` in `@fourjs/render`. Cloning copies the group's values; disposal detaches all borrowers. Graph-selected std140 layout and backend buffer allocation remain per material.

Use `MaterialUniformGroup.merge([defaults, overrides])` to create an unbound snapshot. For each repeated name, the last group supplies both the shader type and the value. Later edits to any group stay local to that group and its borrowers. All inputs must be live. The result owns typed numeric storage and checks compatibility when you bind it to a material.

Classic lighting samples a material-owned environment binding with the final surface normal and camera ray. Supply a native cube or a latitude–longitude 2D texture, select reflection or refraction, and combine the sampled color with the lit surface using multiply, mix or add. A borrowed environment texture can be shared across materials.

Pass an optional fifth callback to `builder.fold(count, maximum, initial, update, breakBefore)` to stop accumulating at the first nonzero predicate. It receives the current value and zero-based index before the update. Pass an options object with `breakBefore` and/or `continueBefore` to skip individual updates as well. A nonzero continue predicate preserves the accumulator for that iteration. The shader still evaluates a bounded expression graph.

Use `builder.switchValue(selector, cases, otherwise)` for a multiway selection. Each case supplies an array of scalar `labels` and a `value`. The first matching case wins, and each alternative must have the same result type. Labels can be live uniforms or expressions.

Use `value.compare("<=", limit).choose(whenTrue, whenFalse)` for runtime scalar conditions in surface or screen graphs. Comparisons support `<`, `<=`, `>`, `>=`, `==`, and `!=` and return numeric 1 or 0. Combine predicates with `and`, `or`, `xor` and `not`. Each accepts nonzero scalars as true and returns zero or one. Use `vector.any()` or `vector.all()` to reduce two to four numeric components to a scalar predicate. For component-wise vector comparisons, `vector.compareComponents(operator, rhs)` accepts a scalar or matching vector.

Pass JavaScript booleans or native `Vector2`–`Vector4` and `Matrix2`–`Matrix4` instances to `builder.constant(value)`. The graph snapshots their components and records the literal input type. `builder.constant(false).choose(yes, no)` uses the usual zero-or-one graph predicate. For raw numeric data, `builder.constant(-12, { type: "int" })` preserves integer arithmetic and `builder.constant([1, 2, 3, 4], { type: "mat2" })` specifies a column-major matrix. An unannotated four-element array produces a vec4.

Set `builder.uniform("gain", "float", "medium")` or `builder.constant(0.5, { precision: "low" })` to preserve a precision request in graph JSON. WebGL emits the requested precision for the literal or uniform, including uniform-block members. WebGPU uses 32-bit scalar and vector lanes.

Both alternatives of `choose` are evaluated before the selection. Adjacent fragments can choose different implicit-LOD texture samples while each sample retains its texture-coordinate gradients. The alternatives can also be matching 32-bit integer scalars or vectors, preserving their bits through selection. This corresponds to r187’s `uniformFlow(select(...))`, which its MaterialX noise helpers use for scalar selection and conditional negation.

Use `builder.viewport()` in a screen graph to read the active pass rectangle as physical x, y, width and height. With no destination rectangle the result is the full target extent at the origin.

In screen graphs, `builder.screenCoordinate()` gives the destination fragment center in physical pixels from the top left. `builder.screenSize()` gives the full destination extent, including when a pass writes a smaller rectangle or samples a differently sized source. Divide the coordinate by the size for normalized screen UVs.

Use `builder.withDefaultTextureUv(uv, build)` to override omitted coordinates for texture samples created inside `build`. The override can be a function of the sampler name. Explicit coordinates take precedence, and nested callbacks restore their enclosing default on exit. Use `builder.sample(callback, uv)` to evaluate a procedural sample at a coordinate or omit the coordinate for the geometry UV.

Use `builder.gatherTexture(name, uv, channel)` in a surface fragment shader to read one channel from the four texels surrounding a normalized coordinate. The result follows GPU gather order: upper left, upper right, lower right, lower left in native Y-up texture space. The channel defaults to red; valid channels are 0 through 3. Sampler wrapping applies at the edges.

Assign `builder.output.clipPosition = shaderBillboard(builder, options)` to orient geometry towards the active camera. By default the horizontal axis faces the camera and the vertical axis follows the mesh. Set `vertical: true` to face both axes towards the view, or `horizontalRotation: true` to rotate around world Y towards the eye. Supply `position` to override the billboard’s center in world space. The helper uses each mesh’s current model matrix, including nonuniform scale.

Use `shaderScreenPosition` and `shaderScreenPositionFromClip` for top-left screen coordinates. Pass those coordinates, the sampled depth, the inverse projection matrix, and the camera’s depth range to `shaderViewPosition` to reconstruct a view-space point.

Use `shaderNormalFromDepth(builder, topLeftUv, depthSampler, inverseProjection, range)` to reconstruct a signed view-space normal from nine depth texels. It selects the horizontal and vertical depth slopes that agree best with the center sample and treats off-image neighbors as zero-valued depth texels. For a screen graph, pass `"sourceDepth"` and enable the pass’s depth binding. `shaderIsBackgroundDepth(builder, depth, range)` yields a numeric predicate at or past the far clear value, including reversed depth.

For disk sampling, pass pixel coordinates to `interleavedGradientNoise(position)`. Use the result to vary the rotation in radians for `vogelDiskSample(builder, index, count, rotation)`. Sample indices start at zero.

Use `shaderVolumeNormal(builder, sampler, coordinate)` for scalar volumes. It reads the red channel on either side of each axis and returns the normalized direction toward decreasing values. Positions within 0.0001 of a face return its inward normal. Volume samplers default to the center of the unit cube when both explicit and scoped coordinates are absent. Use `shaderBlurredTexture(builder, sampler, uv, amount)` to add a fraction of the texture’s maximum mip level as a bias. A value of zero preserves the original filtering.

To sample the same volume with two filter or wrap settings in one draw, bind two `Texture` resources to separate material slots. Both resources can use the same `TextureSource.data` array. Set `filter` and `wrap` on each source, and call `markDirty()` on both resources after an in-place texel edit. The renderer uploads each resource separately.

Use `builder.textureSize(name, level, dimension)` to read a bound texture’s mip width and height as a `vec2` in a vertex or fragment expression. The defaults query level zero of a 2D texture. Use `builder.maxMipLevel(name, dimension)` for the base-two logarithm of the larger base-level dimension, including fractional values for non-power-of-two textures.

Use `builder.loadTexel(name, xy, level)` to fetch one unfiltered color texel in a surface shader. Coordinates are zero-based for the selected mip and truncate to integers. Supply a valid coordinate and an allocated mip level. The level defaults to zero. Pass `"array"` or `"3d"` as the fourth argument and supply three coordinates to address an array layer or a volume slice. Array layers persist across mip levels, while a volume’s depth shrinks along with its width and height.

On WebGPU, `builder.findStorage(name, type, count, value, length)` searches for an exact scalar or vector match, returning the first index or -1. The optional prefix length defaults to the declared count.

On WebGPU, `builder.sumStorage(name, type, count, length)` sums a prefix of a read-only storage binding. The scalar length can vary per fragment. The loop truncates fractions, clamps the length to the declared count and starts with a zero scalar or vector.

A `ShaderStorageBuffer("vec3", count)` exposes tightly packed XYZ triples to the CPU. Call `markUpdated()` after edits. WebGPU pads each triple to the 16-byte WGSL array stride on upload. A compute buffer attached directly with `bindNodeStorage` uses the native stride and must allocate at least `count * 16` bytes.

Set `material.visible = false` to hide every surface or geometry group using the material. Children of an affected mesh retain their own visibility. Hidden surfaces are excluded from GPU picking and shadow draws. CPU triangle raycasts can still query their geometry.

`createDistanceMaterial({ referencePosition, nearDistance, farDistance })` measures world-space distance from an authored point. It writes the near-to-far interval as red values from zero to one and clamps distances outside the interval. Update `referencePosition` and `distanceRange` through the material's uniforms to move the reference or change its range. Three stores the point light outside MeshDistanceMaterial JSON, so `parseThreeMaterial` accepts `distanceReference` for those values. The defaults match the origin and the r187 point-shadow camera interval of 0.5 to 500. A displacement map samples red at each vertex using its own UV coordinates and moves the vertex along the normalized object-space normal. Set the `displacement` uniform to `[scale, bias]` to update both the silhouette and the radial measurement. Register the node-material pipeline for the active backend.

Set `flatShading: true` in `createClassicLightingMaterial` to shade each Lambert or Phong triangle with its geometric normal. This also works without a vertex normal stream. Tangent-space normal maps and bump maps perturb the resulting face normal. Three material JSON imports the same setting. `shaderPhongShininess(expression)` returns the exponent used by the lighting graph. Uniform and graph-authored exponents both have a lower bound of 0.0001.

Return a `lightingModel` from the graph-input callback to replace the material’s direct and indirect response. The callbacks build shader expressions. Each directional, spot or point light supplies its direction toward the source and linear incident RGB, including its distance falloff and shadow. A black or inactive light contributes zero. The indirect callback receives the accumulated diffuse irradiance after light maps and ambient occlusion. Both use incident units in which a Lambert response divides by π. The optional `finish` callback receives the sum of outgoing radiance before the material adds emission or blends its environment map. Surface position, shading normal and view direction are in world space.

```ts
const material = createClassicLightingMaterial(
  { model: "lambert" },
  (graph) => ({
    lightingModel: {
      direct(surface, direction, incident) {
        const wrap = surface.normal
          .dot(direction)
          .multiply(0.5)
          .add(0.5)
          .saturate();
        return incident
          .multiply(surface.color)
          .multiply(wrap)
          .multiply(1 / Math.PI);
      },
      indirect(surface, irradiance) {
        return irradiance.multiply(surface.color).multiply(0.5 / Math.PI);
      },
      finish(_surface, outgoing) {
        return outgoing.multiply(graph.uniform("gain", "float"));
      },
    },
    uniforms: { gain: 1 },
  }),
);
```

Point and spot light responses use the scene light's authored distance-decay exponent, including zero for constant intensity inside the distance window. `builder.light("punctualDecay", index)` reads that exponent as a float. Omitting decay retains an inverse-square response. The classic shader floors the attenuation denominator at 0.01 and fades to zero at a positive range using the squared quartic cutoff.

Classic lighting passes angularly filtered RGB radiance to `direct`. The filter supports circular and rectangular beams, RGB slides, and IES profiles. Use `builder.lightProfile(slot, worldPosition)` to read this filter on its own in a surface fragment. Register photometric lighting on the renderer before using an image or an IES map. [Rendered r187 comparisons](../../tests/browser/fixtures/projector-page.mjs)

Use `lightingModel.directRectArea(surface, light)` to shade rectangular emitters. The frame supplies the world-space center, oriented half-width and half-height vectors, and the emitted linear RGB radiance. The emitting side points opposite `halfWidth.cross(halfHeight)`. The vectors include the emitter’s dimensions and world transform. Return the outgoing radiance for that rectangle, including any geometric falloff or integration. Omitting this callback gives a rectangle zero contribution on classic graph materials. Directional, point and spot emitters still use `direct`. [Area-light graph and matching r187 subclass](../../tests/browser/fixtures/surface-area-lighting-page.mjs)

Return `shadow: { slot, visibility }` from the graph-input callback of `createClassicLightingMaterial` to modify one light’s contribution. Supply a bound shadow slot and a float visibility or linear RGB transmission. The graph multiplies that light’s depth-map visibility by the authored value. Ambient illumination, emissive color and other lights retain their own responses. `graph.lightShadow(slot, worldPosition, worldNormal)` exposes the same depth-map sample to custom surface graphs. [Binding a light object](../render/README.md)

Use the `indirectLighting` callback on `createClassicLightingMaterial` to apply ambient visibility to a single material. Its optional linear RGB `irradiance` represents incoming diffuse light that already accounts for its own occlusion. The graph applies visibility to ambient and baked light, adds the supplied irradiance, then applies the material’s AO map to both. Direct light and emissive color retain their original intensities. Construct a separate material for a transparent variant. Its graph skips the callback and preserves material AO.

```ts
const material = createClassicLightingMaterial({
  model: "lambert",
  indirectLighting(graph) {
    const lighting = graph.texture(irradianceAndVisibility);
    return {
      visibility: lighting.swizzle("w"),
      irradiance: lighting.swizzle("xyz"),
    };
  },
});
```

Use `blendShaderColors(builder, mode, base, blend)` inside a surface or screen graph. The `burn`, `dodge`, `screen` and `overlay` modes combine two RGB vectors component by component. The `source-over` mode takes two straight-alpha RGBA vectors and returns straight-alpha RGBA. As in r187, its RGB result is undefined when both input alphas are zero.

Use `value.remap(inLow, inHigh)` to map a scalar or vector from its source range to zero through one. Supply output endpoints to map into a different interval. The default extrapolates beyond the source range. Set the final `clamp` argument to true to clamp the normalized value before applying the output endpoints. Each source interval needs a nonzero width.

Use `normal.packNormalToRGB()` to encode a signed vec3 direction as linear RGB and `rgb.unpackRGBToNormal()` to decode it. For two-channel tangent-space normals, `xy.unpackNormal()` expects signed XY and reconstructs nonnegative Z. XY outside the unit disc produces zero Z and preserves both input coordinates.

Use `builder.oscillator(wave, phase)` for a unit-period sine, square, triangle or sawtooth wave in the zero-to-one range. Omit the phase to use render time in seconds, or supply a scalar expression to set the frequency and phase.

Shader color adjustments include luminance (grayscale), saturation, vibrance, hue rotation in radians, posterization and ASC CDL slope/offset/power/saturation. Luminance defaults to linear Rec. 709 weights and accepts custom RGB coefficients. CDL uses the original input luminance and preserves alpha.

Use `depthSafeShaderUv` when a displaced screen texture sample could show an object in front of a refracting surface. Supply the undistorted UV, the proposed UV and a callback that reads scene depth at the proposed location. Surface graphs use raster depth by default. In a screen pass, provide the surface depth in the same projection as the source, and set `reversedDepth` when the source uses reversed depth.

Use `rotateShaderUv` and `spherizeShaderUv` to transform two-dimensional shader coordinates around a pivot. Both default to the center of the unit square. `spriteSheetShaderUv` wraps signed frame indices over a grid in top-row-first order. `equirectShaderUv` and `equirectShaderDirection` convert between unit directions and panorama coordinates with +X at the center.

`shaderShapeCircle(builder, uv, { alphaToCoverage, samples })` returns a scalar mask for a circle inscribed in the unit UV square. The default uses the mesh UV and includes points exactly on the radius. Pass the material's coverage flag and render target sample count when building a graph for a multisampled draw. The softened edge then follows the screen-space change of squared radius. [Rendering comparison](../../tests/browser/fixtures/shader-circle-page.mjs)

For unit-interval shaping, `shaderParabola` controls the peak with a power, `shaderGain` adjusts contrast about the midpoint, and `shaderPowerCurve` accepts asymmetric positive powers. `shaderSinc` evaluates the phase-shifted sinc and guards the peak against division by zero.

Use `rotateShaderPosition(builder, point, rotation, order)` for rotations about the origin. Pass a scalar angle for 2D points or three Euler angles for 3D points. Angles are in radians and the default order is `XYZ`.

Use `builder.bitcast(value, type)` to reinterpret the bits of a 32-bit scalar or each lane of an equally wide vector. For example, `builder.bitcast(-1, "uint")` produces the unsigned word `0xbf800000`.

Use `ShaderSubBuilds` when a reusable expression depends on the part of the material being built. For example, declare a fragment with `builds.fragment(["surface", "normal"], layer => ...)` and call it inside `builds.withLayer("normal", fragment)`. Calls outside the declared layers share the default expression. Nested calls use the last declared matching layer. Each variant can still read live uniforms and textures.

Create a `ShaderFragmentScope` for a builder and call `resolve(factory)` to construct a shared part of the graph once. For example, multiple effects can reuse one sampled texture expression and binding. Keep the same factory function for each use. A child scope can read an expression built by its parent. Fragments built in the child stay local. The cache stores graph expressions. Uniform values and texture samples still update when the renderer evaluates those expressions. Use `isolate(false)` to rebuild even when a parent already holds that expression.

```ts
const fragments = new ShaderFragmentScope(material);
const sample = ({ builder }: ShaderFragmentScope) => builder.texture(texture);
const base = fragments.resolve(sample);
const child = fragments.isolate();
const shared = child.resolve(sample); // Same expression and texture binding as base.
const separate = child.isolate(false).resolve(sample); // A new binding.
```

Use `overrideShaderInputs(destination, graph, result, overrides)` to reuse an expression from a saved graph with local input replacements. The map keys are source node IDs and the values are same-typed expressions from the destination builder. Choose an intermediate node or the saved color output. To transform an original input, instantiate its node with an empty map and use that expression in the replacement. The helper copies live dependencies once, preserves resource names and resolves compile-time selections using the saved graph's defines. Bind any imported sampler or uniform on the resulting material.

```ts
const source = new NodeMaterialBuilder();
const strength = source.uniform("strength", "float");
source.output.color = source.vec4(strength, strength, 0, 1);
const graph = source.graph();

const destination = new NodeMaterialBuilder();
const energy = destination.uniform("energy", "float");
destination.output.color = overrideShaderInputs(
  destination,
  graph,
  graph.color,
  new Map([[strength.nodeId, energy.multiply(0.5)]]),
);
```

Read `fn.inputs` to list a `ShaderFunction`’s arguments in call order. Each entry exposes its `name` and exact shader `type`, including signed and unsigned integer slots. The input list and its entries are immutable. Use `fn.resultType` for the return type. Material uniforms remain available through `material.reflection.uniforms` and `material.getUniform(name)`. For vertex-to-fragment values, `analyzeShaderGraph(graph).varyingSources` lists the source nodes and `nodeTypes` gives their numeric types. The renderers interpolate floating-point values and use flat interpolation for integers.

Name live inputs when declaring them, for example `b.uniform("redGain", "float")` and `b.uniform("greenGain", "float")`. After building, set either value with `material.setUniform(name, value)`. Both backends keep the names distinct in reflection. [r187 binding comparisons](../fourjs/tests/shader-binding-names.test.mjs)

Use `ShaderFunction.overload(...functions)` to dispatch a reusable call by caller domain, argument count and type. Pass the builder first and then the arguments. Exact parameter matches win, with declaration order resolving ties. Scalar and vector conversions follow TSL lane selection, splatting and padding. Pass an explicit matrix expression for a matrix parameter.

`shaderMeshPositions(builder, { modelView, projection, orthographic })` supplies interpolated position expressions for mesh shading. It returns geometry, local, previous-local, world, view and homogeneous clip coordinates, plus normalized world and view directions. Configure the graph’s vertex offset or clip override before requesting its positions. With a clip override, `clip` reads the authored vertex output and `view` reconstructs its view-space position. The `projected` member retains the ordinary model-view-projection result. Supply `local` or `previous` to use authored vertex poses. Orthographic fragments face the positive view Z axis, while perspective fragments face the view origin.

Use `shaderMeshNormals(builder, { viewPosition, viewMatrix, modelViewNormal, side, flatShading })` to read local normals, view and world geometry normals, and side-aware shading normals. The `viewPosition` expression should interpolate the view-space vertex position. Supply `local` for a deformed normal stream. Pass `hasNormals: false` for geometry without normals to use +Y for local reads and face derivatives for shading. Supply `surface` and `clearcoat` for authored material normals in view space. For a standalone normal transform, `shaderTransformNormal(builder, normal, matrix)` accepts a 3×3 or 4×4 matrix and defaults to the current model transform.

Pass the results of `shaderMeshNormals` to `shaderMeshTangents` with the view position, view matrix and model-view matrix. The returned geometry tangent carries its original handedness in W. View and world tangents account for nonuniform model scales. For meshes without tangent attributes, set `hasTangents: false` to derive view-space tangents and bitangents from surface UV gradients.

To give a `ShaderFunction` an integer input, include its name in `parameters` and map that name to an integer constant's node ID in `integerParameters`. A call substitutes the caller's typed expression for that slot. Overload resolution requires matching width and signedness for integer parameters, preserving all 32 bits in every lane.

### Shader clipping planes

`applyShaderClipping(builder, position, { union, intersection, mode })` accepts a surface position and arrays of four-component plane equations in the same coordinate space. An equation keeps points for which `dot(normal, position) + constant >= 0`. A union clips at any rejecting plane. An intersection clips where all its planes reject the point. Assign the output color first when using `"alpha"` mode. It smooths each edge using the pixel-space distance derivative and modulates fragment alpha.

`"hardware"` mode writes up to eight union planes through `builder.output.clipDistances`. WebGPU requests the optional `clip-distances` feature when the adapter advertises it. WebGL2 checks `WEBGL_clip_cull_distance` on the first clipped draw and uses hardware clipping within the device limit. When the active backend cannot clip those planes in hardware, it interpolates the signed distances and discards fragments outside the planes. Custom graphs can supply their own vertex-computable float expressions to the same output. Intersection planes and unions exceeding eight planes use fragment coverage.

Surface graphs can read `builder.builtin("fragmentCoordinate")` for lower-left physical pixel centers, `builder.builtin("fragmentDepth")` for window depth, and `builder.builtin("frontFacing")` for a zero-or-one facing value.

### Shading point coordinates

A surface graph's `builder.pointUV()` reads the lower-left coordinates within a WebGL point primitive. WebGPU point-list primitives have a fixed size of one pixel, whose center is `(0.5, 0.5)`. For sized points on either backend, construct a `ShaderPointMaterial` with the graph, set its `size` and `sizeAttenuation`, then pass it to `PointCloud`. Use `builder.pointUV("sprite")` for the coordinates across each generated camera-facing square.

For a GPU-authored width per particle, draw a centered unit quad per instance. Assign `shaderPointSpriteClipPosition(builder, center, pixelSize, viewportSize)` to `builder.output.clipPosition`. The center can be a local-space instance attribute. The size can be any vertex-computable scalar or pair of physical pixel dimensions. Use the active viewport width and height, available through `ShaderCameraBindings.read("viewport").swizzle("zw")` in the render package. The projected quad keeps its screen-space size as the camera moves.

### Box-projected reflections

For reflections inside a box-shaped room, pass a world-space ray, the full box size, its capture center and the fragment's world position to `shaderParallaxCorrectNormal`. Feed the returned direction to a cube sampler. The box is axis-aligned and the shaded surface lies inside it.

### Shader fog factors

Use `shaderMeshPositions` with the current model-view transform to supply `points.view.swizzle("z").negate()` as forward camera depth and `points.world.swizzle("y")` as world height. The range, exponential-density and exponential-height factors can feed any graph expression. The height factor vanishes at and above the threshold, and rises as either camera depth or distance below the threshold grows. `shaderFog(builder, outputRGBA, fogRGB, factor)` mixes linear color and preserves the output alpha.

For MaterialX shader graphs, `materialXAtan2(builder, y, x)` takes Y first. `materialXSafePower` and `materialXContrast` use the first component of their primary input as r187 does. `materialXSmoothstep` steps at the high edge when bounds coincide or are reversed. `materialXConditional` accepts the `ifgreater`, `ifgreatereq` and `ifequal` operators. `materialXSeparate` reads a numbered component or an output name such as `outg`. Imported float, vector and color graphs use the same operations with typed MaterialX ports.

### MaterialX procedural noise

Use `materialXPerlin(builder, point, { channels: 3 })` for signed gradient color or `materialXCell(builder, point, 3)` for one repeatable RGB value per integer cell. Both accept a `vec2` or `vec3` expression and default to UV coordinates. Perlin accepts amplitude and pivot expressions. A fourth channel samples an offset lattice.

`materialXFractal(builder, point, { channels, octaves, lacunarity, diminish, amplitude })` sums signed gradient noise. Scalar `vec2` input selects the planar field. A `vec3` selects the volume field. Vector outputs use volume noise, with planar coordinates promoted to zero depth. Amplitude starts at one, diminishes each octave, and the final result uses the supplied amplitude. Each sample evaluates at most 32 octaves.

`materialXWorley(builder, point, { channels, jitter, style, metric })` returns the nearest feature distances. Metric 0 gives Euclidean distance, 1 squared Euclidean, 2 Manhattan, and 3 Chebyshev. Scalar distance uses Euclidean. For three channels, style 1 returns the winning cell color. For a scalar it returns the winning cell value. Choose a `vec2` to search nine planar neighbors or a `vec3` to search 27. A zero depth still selects the volume.

`materialXUnifiedNoise(builder, mode, point, options)` combines coordinate frequency and offset, jitter, color range and optional clamping. Modes 0 through 3 select Perlin, cell, Worley and fractal noise. The mode may be a live scalar expression. Supply a numeric mode to build only that field. The input coordinates, frequency, offset, jitter and output interval can vary per fragment. These functions also support vertex displacement and saved graphs.

The raster checks compare native WebGL2 and WebGPU output with r187 and an independent numeric evaluator. RGB and RGBA fractal fields use the r187 WebGPU reference for both native renderers. The r187 RGBA fragment shader can exhaust SwiftShader during WebGL2 compilation.

### Vertex interpolation

Use `builder.interpolate(value)` to evaluate a scalar or vector in the vertex stage. Floating-point results use perspective-correct interpolation and integers use flat interpolation. Pass `"flat"` for a constant value across each primitive or `"centroid"` for centroid sampling of a floating-point result. Reusing the same expression with different modes shares the vertex calculation. The fragment stage receives a separate field for each mode.

### Shader program ownership

Dispose a material when its last drawable stops using it. This marks the
material disposed and updates resource accounting. Multiple materials may
still use the same shader graph. Even different graphs can emit the same
source. A renderer can also acquire a graph directly for a screen effect.

WebGL and WebGPU track those graphs through weak references. Each backend
checks for collected owners when the compiled cache grows by more than
64 entries past its last sweep. Without weak references the renderer keeps
the entries until teardown. A quiet cache may retain unused entries after
the last material is disposed. Dispose the renderer when finished with the
device or context to release its caches deterministically.
