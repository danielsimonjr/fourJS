import {
  ASTNode,
  Accessor,
  AccessorElements,
  Break,
  Comment,
  Conditional,
  Continue,
  Discard,
  Expression,
  For,
  FunctionCall,
  FunctionDeclaration,
  Number as NumberNode,
  Operator,
  Program,
  Return,
  StaticElement,
  String as StringNode,
  StructDefinition,
  Switch,
  Ternary,
  Unary,
  Uniform,
  VariableDeclaration,
  Varying,
  While,
} from "./AST.js";

const WGSL_TYPE_MAP: Readonly<Record<string, string>> = {
  void: "",
  bool: "bool",
  int: "i32",
  uint: "u32",
  float: "f32",
  vec2: "vec2f",
  vec3: "vec3f",
  vec4: "vec4f",
  ivec2: "vec2i",
  ivec3: "vec3i",
  ivec4: "vec4i",
  uvec2: "vec2u",
  uvec3: "vec3u",
  uvec4: "vec4u",
  bvec2: "vec2<bool>",
  bvec3: "vec3<bool>",
  bvec4: "vec4<bool>",
  mat2: "mat2x2f",
  mat3: "mat3x3f",
  mat4: "mat4x4f",
  sampler2D: "texture_2d<f32>",
  sampler3D: "texture_3d<f32>",
  samplerCube: "texture_cube<f32>",
};

const TEXTURE_FUNCTIONS = new Set([
  "texture",
  "texture2D",
  "textureCube",
  "textureLod",
  "texture2DLod",
]);

/**
 * Emits WGSL shader source code from a parsed {@link Program} AST.
 */
class WGSLEncoder {
  tab = "\t";

  /** Converts a GLSL type identifier to its WGSL type name. */
  getWgslType(type: string): string {
    return Object.hasOwn(WGSL_TYPE_MAP, type) ? WGSL_TYPE_MAP[type] : type;
  }

  /** Returns a blank separator line when `code` is non-empty. */
  emitExtraLine(code: string): string {
    return code.length > 0 ? "\n" : "";
  }

  /** Emits a WGSL single-line comment. */
  emitComment(node: Comment, indent = ""): string {
    return `${indent}// ${node.comment}`;
  }

  /** Emits a WGSL `textureSample` / `textureSampleLevel` call for GLSL texture sampling. */
  emitTextureAccess(node: FunctionCall): string {
    const tex = node.params[0] ? this.emitExpression(node.params[0]) : "tex";
    const uv = node.params[1]
      ? this.emitExpression(node.params[1])
      : "vec2f(0.0)";
    if (node.name === "textureLod" || node.name === "texture2DLod") {
      const lod = node.params[2] ? this.emitExpression(node.params[2]) : "0.0";
      return `textureSampleLevel(${tex}, ${tex}_sampler, ${uv}, ${lod})`;
    }
    return `textureSample(${tex}, ${tex}_sampler, ${uv})`;
  }

  /** Emits a WGSL expression string from any AST expression node. */
  emitExpression(node: ASTNode): string {
    if (node instanceof Expression) return this.emitExpression(node.expression);
    if (node instanceof NumberNode) return node.value;
    if (node instanceof StringNode) return `"${node.value}"`;
    if (node instanceof Accessor) return node.property;
    if (node instanceof AccessorElements) {
      let out = this.emitExpression(node.object);
      for (const el of node.elements) {
        out +=
          el instanceof StaticElement
            ? `.${el.value}`
            : `[${this.emitExpression(el.value)}]`;
      }
      return out;
    }
    if (node instanceof Unary) {
      const inner = this.emitExpression(node.expression);
      return node.after ? `${inner}${node.type}` : `${node.type}${inner}`;
    }
    if (node instanceof Operator) {
      return `${this.emitExpression(node.left)} ${node.type} ${this.emitExpression(node.right)}`;
    }
    if (node instanceof Ternary) {
      return `select(${this.emitExpression(node.right)}, ${this.emitExpression(node.left)}, ${this.emitExpression(node.cond)})`;
    }
    if (node instanceof FunctionCall) {
      if (TEXTURE_FUNCTIONS.has(node.name)) {
        return this.emitTextureAccess(node);
      }
      const mapped = Object.hasOwn(WGSL_TYPE_MAP, node.name)
        ? WGSL_TYPE_MAP[node.name]
        : node.name === "mod"
          ? "fract"
          : node.name;
      const args = node.params.map((p) => this.emitExpression(p)).join(", ");
      return `${mapped}(${args})`;
    }
    return "";
  }

  /** Emits a WGSL `struct` type definition. */
  emitStructDefinition(node: StructDefinition, indent = ""): string {
    const members = node.members
      .map((m) => `${indent}${this.tab}${m.name}: ${this.getWgslType(m.type)},`)
      .join("\n");
    return `${indent}struct ${node.name} {\n${members}\n${indent}};`;
  }

  /** Emits WGSL `let` / `var` variable declaration(s). */
  emitVariables(node: VariableDeclaration, indent = ""): string {
    const lines: string[] = [];
    let cursor: VariableDeclaration | null = node;
    while (cursor) {
      const keyword = cursor.immutable ? "let" : "var";
      const wgslType = this.getWgslType(cursor.type);
      const init = cursor.value
        ? ` = ${this.emitExpression(cursor.value)}`
        : "";
      lines.push(`${indent}${keyword} ${cursor.name}: ${wgslType}${init};`);
      cursor = cursor.next;
    }
    return lines.join("\n");
  }

  /** Emits a WGSL `if` / `else if` / `else` conditional chain. */
  emitConditional(node: Conditional, indent = ""): string {
    const cond = node.cond ? this.emitExpression(node.cond) : "true";
    const body = this.emitBody(node.body, indent + this.tab);
    let out = `${indent}if (${cond}) {\n${body}\n${indent}}`;
    let branch = node.elseConditional;
    while (branch) {
      if (branch instanceof Conditional) {
        const c = branch.cond ? this.emitExpression(branch.cond) : "true";
        const b = this.emitBody(branch.body, indent + this.tab);
        out += ` else if (${c}) {\n${b}\n${indent}}`;
        branch = branch.elseConditional;
      } else {
        const b = this.emitBody(branch, indent + this.tab);
        out += ` else {\n${b}\n${indent}}`;
        branch = null;
      }
    }
    return out;
  }

  /** Emits a WGSL `for` loop statement. */
  emitFor(node: For, indent = ""): string {
    let init = "";
    if (node.initialization instanceof VariableDeclaration) {
      init = this.emitVariables(node.initialization, "").replace(/;$/, "");
    } else if (node.initialization) {
      init = this.emitExpression(node.initialization);
    }
    const cond = node.condition ? this.emitExpression(node.condition) : "";
    const after = node.afterthought
      ? this.emitExpression(node.afterthought)
      : "";
    const body = this.emitBody(node.body, indent + this.tab);
    return `${indent}for (${init}; ${cond}; ${after}) {\n${body}\n${indent}}`;
  }

  /** Emits a WGSL `while` or `loop { ... if (!(cond)) { break; } }` statement. */
  emitWhile(node: While, indent = ""): string {
    const cond = this.emitExpression(node.condition);
    const body = this.emitBody(node.body, indent + this.tab);
    if (node.isDoWhile) {
      return `${indent}loop {\n${body}\n${indent}${this.tab}if (!(${cond})) { break; }\n${indent}}`;
    }
    return `${indent}while (${cond}) {\n${body}\n${indent}}`;
  }

  /** Emits a WGSL `switch` statement. */
  emitSwitch(node: Switch, indent = ""): string {
    const cases = node.cases
      .map((branch) => {
        const body = this.emitBody(branch.body, indent + this.tab + this.tab);
        const header = branch.isDefault
          ? "default"
          : `case ${branch.conditions.map((c) => this.emitExpression(c)).join(", ")}`;
        return `${indent}${this.tab}${header}: {\n${body}\n${indent}${this.tab}}`;
      })
      .join("\n");
    return `${indent}switch (${this.emitExpression(node.discriminant)}) {\n${cases}\n${indent}}`;
  }

  /** Emits a WGSL `fn` declaration. */
  emitFunction(node: FunctionDeclaration, indent = ""): string {
    const params = node.params
      .map((p) => {
        const t = this.getWgslType(p.type);
        const paramType =
          p.qualifier === "out" || p.qualifier === "inout"
            ? `ptr<function, ${t}>`
            : t;
        return `${p.name}: ${paramType}`;
      })
      .join(", ");
    const ret = this.getWgslType(node.type);
    const retClause = ret ? ` -> ${ret}` : "";
    const body = this.emitBody(node.body, indent + this.tab);
    return `${indent}fn ${node.name}(${params})${retClause} {\n${body}\n${indent}}`;
  }

  /** Emits a newline-joined sequence of WGSL statements. */
  emitBody(body: readonly ASTNode[], indent = ""): string {
    const lines: string[] = [];
    for (const stmt of body) {
      if (stmt instanceof Comment) lines.push(this.emitComment(stmt, indent));
      else if (stmt instanceof Uniform) {
        lines.push(
          `${indent}var<uniform> ${stmt.name}: ${this.getWgslType(stmt.type)};`,
        );
      } else if (stmt instanceof Varying) {
        lines.push(
          `${indent}var<private> ${stmt.name}: ${this.getWgslType(stmt.type)};`,
        );
      } else if (stmt instanceof StructDefinition) {
        lines.push(this.emitStructDefinition(stmt, indent));
      } else if (stmt instanceof VariableDeclaration) {
        lines.push(this.emitVariables(stmt, indent));
      } else if (stmt instanceof FunctionDeclaration) {
        lines.push(this.emitFunction(stmt, indent));
      } else if (stmt instanceof Conditional) {
        lines.push(this.emitConditional(stmt, indent));
      } else if (stmt instanceof For) {
        lines.push(this.emitFor(stmt, indent));
      } else if (stmt instanceof While) {
        lines.push(this.emitWhile(stmt, indent));
      } else if (stmt instanceof Switch) {
        lines.push(this.emitSwitch(stmt, indent));
      } else if (stmt instanceof Return) {
        lines.push(
          stmt.value
            ? `${indent}return ${this.emitExpression(stmt.value)};`
            : `${indent}return;`,
        );
      } else if (stmt instanceof Break) lines.push(`${indent}break;`);
      else if (stmt instanceof Continue) lines.push(`${indent}continue;`);
      else if (stmt instanceof Discard) lines.push(`${indent}discard;`);
      else {
        const expr = this.emitExpression(stmt);
        if (expr) lines.push(`${indent}${expr};`);
      }
    }
    return lines.join("\n");
  }

  /** Emits complete WGSL source text from a {@link Program} AST. */
  emit(program: Program): string {
    return this.emitBody(program.body, "");
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default WGSLEncoder;
