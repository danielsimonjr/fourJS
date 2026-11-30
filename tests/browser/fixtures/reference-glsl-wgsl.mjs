import { readFileSync } from "node:fs";
import Transpiler from "three/addons/transpiler/Transpiler.js";
import GLSLDecoder from "three/addons/transpiler/GLSLDecoder.js";
import WGSLEncoder from "three/addons/transpiler/WGSLEncoder.js";
const compiler = new Transpiler(new GLSLDecoder(), new WGSLEncoder());
process.stdout.write(compiler.parse(readFileSync(process.argv[2], "utf8")));
