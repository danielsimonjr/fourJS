import {
  ASTNode,
  Accessor,
  AccessorElements,
  Conditional,
  DynamicElement,
  Expression,
  For,
  FunctionCall,
  FunctionDeclaration,
  Operator,
  Program,
  Return,
  Switch,
  Ternary,
  Unary,
  Uniform,
  VariableDeclaration,
  Varying,
  While,
} from "./AST.js";

/**
 * Lexical scope resolver linking identifiers and function calls to declarations
 * across a parsed {@link Program} AST.
 */
class Linker {
  blocks: Map<string, ASTNode>[] = [];

  /** Pushes a new lexical symbol table onto the active scope stack. */
  addBlock(): Map<string, ASTNode> {
    const scope = new Map<string, ASTNode>();
    this.blocks.push(scope);
    return scope;
  }

  /** Pops the innermost lexical symbol table from the scope stack. */
  removeBlock(): Map<string, ASTNode> | undefined {
    return this.blocks.pop();
  }

  /** Looks up the nearest bound declaration for `property` in active lexical scopes. */
  evalProperty(property: string): ASTNode | null {
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const found = this.blocks[i].get(property);
      if (found) return found;
    }
    return null;
  }

  #define(name: string, node: ASTNode): void {
    const current = this.blocks[this.blocks.length - 1];
    if (current) current.set(name, node);
  }

  /** Links a {@link Uniform} declaration into the active scope. */
  processUniform(node: Uniform): void {
    this.#define(node.name, node);
  }

  /** Links a {@link Varying} declaration into the active scope. */
  processVarying(node: Varying): void {
    this.#define(node.name, node);
  }

  /** Links a chained {@link VariableDeclaration} and its initializers. */
  processVariables(node: VariableDeclaration): void {
    let cursor: VariableDeclaration | null = node;
    while (cursor) {
      if (cursor.value) this.processExpression(cursor.value);
      this.#define(cursor.name, cursor);
      cursor = cursor.next;
    }
  }

  /** Links a {@link FunctionDeclaration}, its parameters, and its body block. */
  processFunction(node: FunctionDeclaration): void {
    this.#define(node.name, node);
    this.addBlock();
    for (const param of node.params) {
      this.#define(param.name, param);
    }
    this.processBody(node.body);
    this.removeBlock();
  }

  /** Links a {@link Conditional} branch tree. */
  processConditional(node: Conditional): void {
    if (node.cond) this.processExpression(node.cond);
    this.addBlock();
    this.processBody(node.body);
    this.removeBlock();
    if (node.elseConditional instanceof Conditional) {
      this.processConditional(node.elseConditional);
    } else if (Array.isArray(node.elseConditional)) {
      this.addBlock();
      this.processBody(node.elseConditional);
      this.removeBlock();
    }
  }

  /** Links a {@link For} or {@link While} loop statement. */
  processForWhile(node: For | While): void {
    this.addBlock();
    if (node instanceof For) {
      if (node.initialization instanceof VariableDeclaration) {
        this.processVariables(node.initialization);
      } else if (node.initialization) {
        this.processExpression(node.initialization);
      }
      if (node.condition) this.processExpression(node.condition);
      if (node.afterthought) this.processExpression(node.afterthought);
      this.processBody(node.body);
    } else {
      this.processExpression(node.condition);
      this.processBody(node.body);
    }
    this.removeBlock();
  }

  /** Links a {@link Switch} statement and all of its case blocks. */
  processSwitch(node: Switch): void {
    this.processExpression(node.discriminant);
    for (const branch of node.cases) {
      for (const cond of branch.conditions) {
        this.processExpression(cond);
      }
      this.addBlock();
      this.processBody(branch.body);
      this.removeBlock();
    }
  }

  /** Recursively resolves identifiers and types within an expression AST node. */
  processExpression(node: ASTNode): void {
    if (node instanceof Expression) {
      this.processExpression(node.expression);
      return;
    }
    if (node instanceof Accessor) {
      const decl = this.evalProperty(node.property);
      if (decl) {
        node.declaration = decl;
        node.type = decl.getType();
      }
      return;
    }
    if (node instanceof AccessorElements) {
      this.processExpression(node.object);
      for (const el of node.elements) {
        if (el instanceof DynamicElement) {
          this.processExpression(el.value);
        }
      }
      return;
    }
    if (node instanceof Unary) {
      this.processExpression(node.expression);
      return;
    }
    if (node instanceof Operator) {
      this.processExpression(node.left);
      this.processExpression(node.right);
      return;
    }
    if (node instanceof Ternary) {
      this.processExpression(node.cond);
      this.processExpression(node.left);
      this.processExpression(node.right);
      return;
    }
    if (node instanceof FunctionCall) {
      const decl = this.evalProperty(node.name);
      if (decl instanceof FunctionDeclaration) {
        node.declaration = decl;
      }
      for (const arg of node.params) {
        this.processExpression(arg);
      }
      return;
    }
    if (node instanceof Return && node.value) {
      this.processExpression(node.value);
    }
  }

  /** Links every statement in a block body in order. */
  processBody(body: readonly ASTNode[]): void {
    for (const stmt of body) {
      if (stmt instanceof Uniform) this.processUniform(stmt);
      else if (stmt instanceof Varying) this.processVarying(stmt);
      else if (stmt instanceof VariableDeclaration) this.processVariables(stmt);
      else if (stmt instanceof FunctionDeclaration) this.processFunction(stmt);
      else if (stmt instanceof Conditional) this.processConditional(stmt);
      else if (stmt instanceof For || stmt instanceof While) {
        this.processForWhile(stmt);
      } else if (stmt instanceof Switch) this.processSwitch(stmt);
      else this.processExpression(stmt);
    }
  }

  /** Links all declarations and expressions in a root {@link Program}. */
  process(program: Program): Program {
    this.blocks = [];
    this.addBlock();
    this.processBody(program.body);
    this.removeBlock();
    return program;
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default Linker;
