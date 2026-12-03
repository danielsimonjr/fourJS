import { readFileSync } from "node:fs";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import GLSLDecoder from "three/addons/transpiler/GLSLDecoder.js";
import TSLEncoder from "three/addons/transpiler/TSLEncoder.js";

/** Emits the r187 TSL module for a trusted GLSL file parsed by GLSLDecoder. */
const compiler = new Transpiler(new GLSLDecoder(), new TSLEncoder());
process.stdout.write(compiler.parse(readFileSync(process.argv[2], "utf8")));
