import {
  ASTNode,
  Accessor,
  AccessorElements,
  Break,
  Comment,
  Conditional,
  Continue,
  Discard,
  DynamicElement,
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
import { isBuiltinType } from "./TranspilerUtils.js";

const TSL_TYPE_MAP: Readonly<Record<string, string>> = {
  float: "float",
  int: "int",
  uint: "uint",
  bool: "bool",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
  ivec2: "ivec2",
  ivec3: "ivec3",
  ivec4: "ivec4",
  uvec2: "uvec2",
  uvec3: "uvec3",
  uvec4: "uvec4",
  bvec2: "bvec2",
  bvec3: "bvec3",
  bvec4: "bvec4",
  mat2: "mat2",
  mat3: "mat3",
  mat4: "mat4",
};

const TSL_METHOD_MAP: Readonly<Record<string, string>> = {
  "+": "add",
  "-": "sub",
  "*": "mul",
  "/": "div",
  "%": "mod",
  "==": "equal",
  "!=": "notEqual",
  "<": "lessThan",
  ">": "greaterThan",
  "<=": "lessThanEqual",
  ">=": "greaterThanEqual",
  "&&": "and",
  "||": "or",
};

const ASSIGN_METHOD_MAP: Readonly<Record<string, string>> = {
  "=": "assign",
  "+=": "addAssign",
  "-=": "subAssign",
  "*=": "mulAssign",
  "/=": "divAssign",
  "%=": "modAssign",
};

const TSL_BUILTIN_FUNCTIONS = new Set([
  "abs",
  "acos",
  "all",
  "any",
  "asin",
  "atan",
  "ceil",
  "clamp",
  "cos",
  "cross",
  "degrees",
  "dFdx",
  "dFdy",
  "distance",
  "dot",
  "exp",
  "exp2",
  "faceforward",
  "floor",
  "fract",
  "fwidth",
  "inversesqrt",
  "length",
  "log",
  "log2",
  "max",
  "min",
  "mix",
  "mod",
  "normalize",
  "pow",
  "radians",
  "reflect",
  "refract",
  "round",
  "sign",
  "sin",
  "smoothstep",
  "sqrt",
  "step",
  "tan",
  "texture",
  "texture2D",
  "trunc",
]);

/**
 * Emits Three.js / fourJS TSL JavaScript source code from a parsed {@link Program} AST.
 */
class TSLEncoder {
  tab = "\t";
  imports = new Set<string>();
  global = new Set<string>();
  reference = false;
  iife = false;

  /** Records a named import to include in the emitted `import { ... } from 'three/tsl'` header. */
  addImport(name: string): void {
    if (name && !this.global.has(name)) {
      this.imports.add(name);
    }
  }

  /** Returns a blank separator line when `code` is non-empty. */
  emitExtraLine(code: string): string {
    return code.length > 0 ? "\n" : "";
  }

  /** Returns true when `name` is referenced anywhere inside `body`. */
  isVariableUsed(name: string, body: readonly ASTNode[]): boolean {
    const visit = (node: ASTNode | null | undefined): boolean => {
      if (!node) return false;
      if (node instanceof Accessor) return node.property === name;
      if (node instanceof AccessorElements) {
        return (
          visit(node.object) ||
          node.elements.some(
            (el) => el instanceof DynamicElement && visit(el.value),
          )
        );
      }
      if (node instanceof Expression) return visit(node.expression);
      if (node instanceof Unary) return visit(node.expression);
      if (node instanceof Operator)
        return visit(node.left) || visit(node.right);
      if (node instanceof Ternary) {
        return visit(node.cond) || visit(node.left) || visit(node.right);
      }
      if (node instanceof VariableDeclaration) {
        return visit(node.value) || visit(node.next);
      }
      if (node instanceof FunctionCall) return node.params.some(visit);
      if (node instanceof Return) return visit(node.value);
      if (node instanceof Conditional) {
        const elseHit =
          node.elseConditional instanceof Conditional
            ? visit(node.elseConditional)
            : Array.isArray(node.elseConditional)
              ? node.elseConditional.some(visit)
              : false;
        return visit(node.cond) || node.body.some(visit) || elseHit;
      }
      if (node instanceof For) {
        return (
          visit(node.initialization) ||
          visit(node.condition) ||
          visit(node.afterthought) ||
          node.body.some(visit)
        );
      }
      if (node instanceof While) {
        return visit(node.condition) || node.body.some(visit);
      }
      if (node instanceof Switch) {
        return (
          visit(node.discriminant) ||
          node.cases.some((c) => c.conditions.some(visit) || c.body.some(visit))
        );
      }
      return false;
    };
    return body.some(visit);
  }

  /** Emits a comment line in TSL output. */
  emitComment(node: Comment, indent = ""): string {
    return `${indent}// ${node.comment}`;
  }

  /** Emits a `uniform(type)` TSL declaration. */
  emitUniform(node: Uniform, indent = ""): string {
    this.addImport("uniform");
    this.global.add(node.name);
    return `${indent}export const ${node.name} = uniform( '${node.type}' );`;
  }

  /** Emits a `varying(type)` TSL declaration. */
  emitVarying(node: Varying, indent = ""): string {
    this.addImport("varying");
    this.global.add(node.name);
    return `${indent}const ${node.name} = varying( '${node.type}' );`;
  }

  /** Emits a TSL `struct(...)` layout declaration. */
  emitStructDefinition(node: StructDefinition, indent = ""): string {
    this.addImport("struct");
    this.global.add(node.name);
    const members = node.members
      .map((m) => `${indent}${this.tab}${m.name}: '${m.type}'`)
      .join(",\n");
    return `${indent}export const ${node.name} = struct( {\n${members}\n${indent}}, '${node.name}' );`;
  }

  /** Emits a TSL `select(cond, left, right)` ternary expression. */
  emitTernary(node: Ternary): string {
    this.addImport("select");
    return `select( ${this.emitExpression(node.cond)}, ${this.emitExpression(node.left)}, ${this.emitExpression(node.right)} )`;
  }

  /** Emits a TSL expression string from any AST expression node. */
  emitExpression(node: ASTNode): string {
    if (node instanceof Expression) return this.emitExpression(node.expression);
    if (node instanceof NumberNode) return node.value;
    if (node instanceof StringNode) return `'${node.value}'`;
    if (node instanceof Accessor) return node.property;
    if (node instanceof AccessorElements) {
      let out = this.emitExpression(node.object);
      for (const el of node.elements) {
        if (el instanceof StaticElement) {
          out += `.${el.value}`;
        } else {
          out += `.element( ${this.emitExpression(el.value)} )`;
        }
      }
      return out;
    }
    if (node instanceof Unary) {
      const inner = this.emitExpression(node.expression);
      if (node.type === "++") {
        return node.after
          ? `${inner}.increment()`
          : `${inner}.incrementBefore()`;
      }
      if (node.type === "--") {
        return node.after
          ? `${inner}.decrement()`
          : `${inner}.decrementBefore()`;
      }
      if (node.type === "!") {
        this.addImport("not");
        return `not( ${inner} )`;
      }
      if (node.type === "-") {
        return `${inner}.negate()`;
      }
      return inner;
    }
    if (node instanceof Operator) {
      const left = this.emitExpression(node.left);
      const right = this.emitExpression(node.right);
      if (Object.hasOwn(ASSIGN_METHOD_MAP, node.type)) {
        return `${left}.${ASSIGN_METHOD_MAP[node.type]}( ${right} )`;
      }
      if (Object.hasOwn(TSL_METHOD_MAP, node.type)) {
        const method = TSL_METHOD_MAP[node.type];
        this.addImport(method);
        return `${method}( ${left}, ${right} )`;
      }
      return `(${left} ${node.type} ${right})`;
    }
    if (node instanceof Ternary) return this.emitTernary(node);
    if (node instanceof FunctionCall) {
      const fnName = node.name === "texture2D" ? "texture" : node.name;
      if (isBuiltinType(fnName) && Object.hasOwn(TSL_TYPE_MAP, fnName)) {
        this.addImport(TSL_TYPE_MAP[fnName]);
      } else if (TSL_BUILTIN_FUNCTIONS.has(node.name)) {
        this.addImport(fnName);
      }
      const args = node.params.map((p) => this.emitExpression(p)).join(", ");
      return `${fnName}( ${args} )`;
    }
    return "";
  }

  /** Emits local variable declaration(s) using TSL `.toVar()` / `.toConst()`. */
  emitVariables(node: VariableDeclaration, indent = ""): string {
    const lines: string[] = [];
    let cursor: VariableDeclaration | null = node;
    while (cursor) {
      const tslType = TSL_TYPE_MAP[cursor.type] ?? cursor.type;
      if (Object.hasOwn(TSL_TYPE_MAP, cursor.type)) {
        this.addImport(tslType);
      }
      const valueExpr = cursor.value
        ? `${tslType}( ${this.emitExpression(cursor.value)} )`
        : `${tslType}()`;
      const suffix = cursor.immutable ? ".toConst()" : ".toVar()";
      lines.push(`${indent}const ${cursor.name} = ${valueExpr}${suffix};`);
      cursor = cursor.next;
    }
    return lines.join("\n");
  }

  /** Emits a TSL `If(...).ElseIf(...).Else(...)` statement chain. */
  emitConditional(node: Conditional, indent = ""): string {
    this.addImport("If");
    const cond = node.cond ? this.emitExpression(node.cond) : "true";
    const body = this.emitBody(node.body, indent + this.tab);
    let out = `${indent}If( ${cond}, () => {\n${body}\n${indent}} )`;
    let branch = node.elseConditional;
    while (branch) {
      if (branch instanceof Conditional) {
        const c = branch.cond ? this.emitExpression(branch.cond) : "true";
        const b = this.emitBody(branch.body, indent + this.tab);
        out += `.ElseIf( ${c}, () => {\n${b}\n${indent}} )`;
        branch = branch.elseConditional;
      } else {
        const b = this.emitBody(branch, indent + this.tab);
        out += `.Else( () => {\n${b}\n${indent}} )`;
        branch = null;
      }
    }
    return `${out};`;
  }

  /** Emits a TSL `Loop(...)` block for structured loop statements. */
  emitLoop(
    spec: string,
    body: readonly ASTNode[],
    indent = "",
    paramName?: string,
  ): string {
    this.addImport("Loop");
    const inner = this.emitBody(body, indent + this.tab);
    const param = paramName ? `( { ${paramName} } )` : "()";
    return `${indent}Loop( ${spec}, ${param} => {\n${inner}\n${indent}} );`;
  }

  /** Emits a TSL `Loop` for a GLSL `for` loop. */
  emitFor(node: For, indent = ""): string {
    const initVar =
      node.initialization instanceof VariableDeclaration
        ? node.initialization.name
        : undefined;
    const cond = node.condition ? this.emitExpression(node.condition) : "true";
    return this.emitLoop(cond, node.body, indent, initVar);
  }

  /** Emits a TSL `Loop` for a GLSL `while` loop. */
  emitWhile(node: While, indent = ""): string {
    return this.emitLoop(
      this.emitExpression(node.condition),
      node.body,
      indent,
    );
  }

  /** Emits a TSL `Loop` for a GLSL `do { ... } while (cond)` loop. */
  emitDoWhile(node: While, indent = ""): string {
    this.addImport("If");
    this.addImport("Break");
    this.addImport("not");
    const inner = this.emitBody(node.body, indent + this.tab);
    const guard = `${indent}${this.tab}If( not( ${this.emitExpression(node.condition)} ), () => { Break(); } );`;
    this.addImport("Loop");
    return `${indent}Loop( true, () => {\n${inner}\n${guard}\n${indent}} );`;
  }

  /** Dispatches loop emission for either a {@link For} or {@link While} node. */
  emitForWhile(node: For | While, indent = ""): string {
    if (node instanceof For) return this.emitFor(node, indent);
    return node.isDoWhile
      ? this.emitDoWhile(node, indent)
      : this.emitWhile(node, indent);
  }

  /** Emits a TSL `Switch(...).Case(...).Default(...)` statement. */
  emitSwitch(node: Switch, indent = ""): string {
    this.addImport("Switch");
    let out = `${indent}Switch( ${this.emitExpression(node.discriminant)} )`;
    for (const branch of node.cases) {
      const inner = this.emitBody(branch.body, indent + this.tab);
      if (branch.isDefault) {
        out += `.Default( () => {\n${inner}\n${indent}} )`;
      } else {
        const conds = branch.conditions
          .map((c) => this.emitExpression(c))
          .join(", ");
        out += `.Case( ${conds}, () => {\n${inner}\n${indent}} )`;
      }
    }
    return `${out};`;
  }

  /** Emits a TSL `Fn(...)` function declaration. */
  emitFunction(node: FunctionDeclaration, indent = ""): string {
    this.addImport("Fn");
    this.global.add(node.name);
    const paramNames = node.params.map((p) => p.name);
    const signature =
      paramNames.length > 0 ? `( [ ${paramNames.join(", ")} ] )` : "()";
    const body = this.emitBody(node.body, indent + this.tab);
    const layout = node.layout
      ? `, { name: '${node.name}', type: '${node.type}', inputs: [ ${node.params.map((p) => `{ name: '${p.name}', type: '${p.type}' }`).join(", ")} ] }`
      : "";
    return `${indent}export const ${node.name} = /*#__PURE__*/ Fn( ${signature} => {\n${body}\n${indent}}${layout} );`;
  }

  /** Emits an `overloadingFn([...])` wrapper for overloaded GLSL functions. */
  emitOverloadingFunction(
    name: string,
    overloads: readonly FunctionDeclaration[],
    indent = "",
  ): string {
    this.addImport("overloadingFn");
    const items = overloads
      .map((fn, index) =>
        this.emitFunction(
          new FunctionDeclaration(
            fn.type,
            `${name}_${index}`,
            fn.params,
            fn.body,
          ),
          indent,
        ),
      )
      .join("\n\n");
    const refs = overloads.map((_, index) => `${name}_${index}`).join(", ");
    return `${items}\n\n${indent}export const ${name} = /*#__PURE__*/ overloadingFn( [ ${refs} ] );`;
  }

  /** Emits a newline-joined sequence of TSL statements. */
  emitBody(body: readonly ASTNode[], indent = ""): string {
    const lines: string[] = [];
    for (const stmt of body) {
      if (stmt instanceof Comment) lines.push(this.emitComment(stmt, indent));
      else if (stmt instanceof Uniform)
        lines.push(this.emitUniform(stmt, indent));
      else if (stmt instanceof Varying)
        lines.push(this.emitVarying(stmt, indent));
      else if (stmt instanceof StructDefinition) {
        lines.push(this.emitStructDefinition(stmt, indent));
      } else if (stmt instanceof VariableDeclaration) {
        lines.push(this.emitVariables(stmt, indent));
      } else if (stmt instanceof FunctionDeclaration) {
        lines.push(this.emitFunction(stmt, indent));
      } else if (stmt instanceof Conditional) {
        lines.push(this.emitConditional(stmt, indent));
      } else if (stmt instanceof For || stmt instanceof While) {
        lines.push(this.emitForWhile(stmt, indent));
      } else if (stmt instanceof Switch) {
        lines.push(this.emitSwitch(stmt, indent));
      } else if (stmt instanceof Return) {
        lines.push(
          stmt.value
            ? `${indent}return ${this.emitExpression(stmt.value)};`
            : `${indent}return;`,
        );
      } else if (stmt instanceof Break) {
        this.addImport("Break");
        lines.push(`${indent}Break();`);
      } else if (stmt instanceof Continue) {
        this.addImport("Continue");
        lines.push(`${indent}Continue();`);
      } else if (stmt instanceof Discard) {
        this.addImport("Discard");
        lines.push(`${indent}Discard();`);
      } else {
        const expr = this.emitExpression(stmt);
        if (expr) lines.push(`${indent}${expr};`);
      }
    }
    return lines.join("\n");
  }

  /** Emits a complete TSL ES module with sorted `three/tsl` imports from a {@link Program}. */
  emit(program: Program): string {
    this.imports.clear();
    this.global.clear();
    const body = this.emitBody(program.body, "");
    const importList = [...this.imports].sort();
    const header =
      importList.length > 0
        ? `import { ${importList.join(", ")} } from 'three/tsl';\n\n`
        : "";
    return `${header}${body}`;
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default TSLEncoder;
