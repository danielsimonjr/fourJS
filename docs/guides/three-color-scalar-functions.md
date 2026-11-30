# Three.js r187 color and scalar functions

The counts cover public callable members defined by each upstream family, including iterable color access. A fourJS color is an RGB tuple in the caller’s working space. Applications can share a ColorManagement context or configure separate contexts.

## Color (36)

| r187 callable                         | Native operation                                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| set                                   | Copy a tuple, decode a number with unpackRgbHex, or parse and convert a CSS string according to its input type |
| setScalar                             | Fill the tuple with the scalar                                                                                 |
| setHex                                | unpackRgbHex                                                                                                   |
| setRGB                                | colorSpaceToWorking([r, g, b], source)                                                                         |
| setHSL                                | hslToRGB followed by colorSpaceToWorking for an explicit source                                                |
| setStyle, setColorName                | parseColorRGB then colorSpaceToWorking for CSS sRGB or the selected source                                     |
| clone, copy                           | Spread the tuple into a new array, or copy its three components into the destination                           |
| copySRGBToLinear, convertSRGBToLinear | ColorManagement.convert from srgb to srgb-linear on a copy or in place                                         |
| copyLinearToSRGB, convertLinearToSRGB | ColorManagement.convert from srgb-linear to srgb on a copy or in place                                         |
| getHex, toJSON                        | packRgbHex                                                                                                     |
| getHexString                          | Format packRgbHex in base 16 padded to six digits                                                              |
| getHSL                                | Convert a copy to the requested space then call rgbToHSL                                                       |
| getRGB                                | workingToColorSpace on a copy                                                                                  |
| getStyle                              | formatRgbStyle                                                                                                 |
| offsetHSL                             | offsetRgbHSL                                                                                                   |
| add, addColors, addScalar             | Vector3.fromArray followed by add, addVectors or addScalar and toArray                                         |
| sub                                   | Vector3.sub followed by max with the zero vector and toArray                                                   |
| multiply, multiplyScalar              | Vector3.multiply or multiplyScalar then toArray                                                                |
| lerp, lerpColors                      | Vector3.lerp or lerpVectors then toArray                                                                       |
| lerpHSL                               | lerpRgbHSL                                                                                                     |
| setFromVector3                        | Vector3.toArray into the RGB destination                                                                       |
| applyMatrix3                          | Vector3.fromArray followed by applyMatrix3 and toArray                                                         |
| equals                                | Compare the three numeric components                                                                           |
| fromArray, toArray                    | Copy three components at the supplied offset                                                                   |
| fromBufferAttribute                   | Read three decoded attribute components at the vertex index                                                    |
| Symbol.iterator                       | Iterate the native RGB tuple                                                                                   |

Color exchange, HSL interpolation, aliasing, and CSS formatting have direct reference tests. CSS parsing accepts the fourJS syntax documented by the color package. [Color interchange tests](../../packages/math/tests/color-scalar-reference.test.ts) · [Tuple recipe tests](../../packages/math/tests/color-tuple-recipes.test.mjs) · [CSS and transfer tests](../../packages/math/tests/color.test.ts) · [HSL tests](../../packages/math/tests/hsl.test.ts)

## ColorManagement (8)

| r187 callable                                 | Native operation                                                        |
| --------------------------------------------- | ----------------------------------------------------------------------- |
| convert                                       | ColorManagement.convert                                                 |
| workingToColorSpace, colorSpaceToWorking      | Same-name methods on the context                                        |
| getPrimaries, getTransfer, getToneMappingMode | Same-name methods on the context                                        |
| getLuminanceCoefficients                      | Returns the three coefficients as a tuple                               |
| define                                        | Registers named primary, transfer and matrix definitions on the context |

Tests exercise custom primaries, extended ranges and disabled conversion. [Color management tests](../../packages/math/tests/color-management.test.ts)

## MathUtils (22)

| r187 callable                                                                                  | Native operation                                                                                    |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| clamp, euclideanModulo, mapLinear, inverseLerp, lerp, damp, pingpong, smoothstep, smootherstep | Same-name MathUtils functions                                                                       |
| degToRad, radToDeg, isPowerOfTwo, ceilPowerOfTwo, floorPowerOfTwo                              | Same-name MathUtils functions                                                                       |
| normalize, denormalize                                                                         | Same-name MathUtils functions for normalized integer attributes and float storage                   |
| setQuaternionFromProperEuler                                                                   | Standalone setQuaternionFromProperEuler                                                             |
| seededRandom                                                                                   | createMulberry32(seed).nextFloat01() on a persistent stream. Construct another stream to restart it |
| generateUUID                                                                                   | sampleUuid(stream)                                                                                  |
| randInt                                                                                        | lo + floor(u × (hi − lo + 1)) for one uniform draw u                                                |
| randFloat                                                                                      | lo + u × (hi − lo)                                                                                  |
| randFloatSpread                                                                                | range × (0.5 − u)                                                                                   |

The random sequence, range recipes and generated UUID strings are checked against r187 with identical uniform samples. [Scalar tests](../../packages/math/tests/math-utils.test.ts) · [Proper Euler tests](../../packages/math/tests/proper-euler.test.ts) · [Random sequence tests](../../packages/math/tests/color-scalar-reference.test.ts)
