import type { Program } from "./AST.js";
import Linker from "./Linker.js";

/** Decoder interface producing a {@link Program} AST from shader source text. */
export interface TranspilerDecoder {
  parse(source: string): Program;
}

/** Encoder interface emitting target source text from a {@link Program} AST. */
export interface TranspilerEncoder {
  emit(program: Program): string;
}

/**
 * Composable shader transpiler chaining a source decoder, lexical {@link Linker},
 * and target code encoder (for example GLSL → TSL or GLSL → WGSL).
 */
class Transpiler {
  decoder: TranspilerDecoder;
  encoder: TranspilerEncoder;
  linker: Linker;

  constructor(decoder: TranspilerDecoder, encoder: TranspilerEncoder) {
    this.decoder = decoder;
    this.encoder = encoder;
    this.linker = new Linker();
  }

  /** Decodes, links, and encodes shader source text into the target language. */
  parse(source: string): string {
    const program = this.decoder.parse(source);
    this.linker.process(program);
    return this.encoder.emit(program);
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default Transpiler;
