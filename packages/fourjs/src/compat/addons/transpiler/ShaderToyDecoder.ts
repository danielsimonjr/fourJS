import {
  Accessor,
  FunctionDeclaration,
  Return,
  VariableDeclaration,
} from "./AST.js";
import GLSLDecoder from "./GLSLDecoder.js";

/**
 * GLSL decoder specialization for ShaderToy shaders (`mainImage(out vec4 fragColor, in vec2 fragCoord)`).
 */
class ShaderToyDecoder extends GLSLDecoder {
  override parseFunction(): FunctionDeclaration {
    const fn = super.parseFunction();
    if (fn.name === "mainImage" && fn.params.length >= 2) {
      const colorParam = fn.params[0];
      fn.type = "vec4";
      fn.params = fn.params.slice(1);
      fn.body.unshift(new VariableDeclaration("vec4", colorParam.name));
      fn.body.push(new Return(new Accessor(colorParam.name)));
    }
    return fn;
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default ShaderToyDecoder;
