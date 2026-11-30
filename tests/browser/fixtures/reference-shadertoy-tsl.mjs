import { readFileSync } from "node:fs";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import ShaderToyDecoder from "three/addons/transpiler/ShaderToyDecoder.js";
import TSLEncoder from "three/addons/transpiler/TSLEncoder.js";
const compiler = new Transpiler(new ShaderToyDecoder(), new TSLEncoder());
process.stdout.write(compiler.parse(readFileSync(process.argv[2], "utf8")));
