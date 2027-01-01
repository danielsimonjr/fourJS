import { isBuiltinType, toFloatType } from "./TranspilerUtils.js";

const ASSIGNMENT_OPS = new Set([
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "<<=",
  ">>=",
]);

/** Base class for every node in the shader transpiler AST. */
export class ASTNode {
  readonly isASTNode = true;
  parent: ASTNode | null = null;

  /** Attaches this node to its parent AST node. */
  initialize(parent: ASTNode | null = null): this {
    this.parent = parent;
    return this;
  }

  /** Returns the immediate parent node, or `null` for the root program. */
  getParent(): ASTNode | null {
    return this.parent;
  }

  /** Walks parent links to return the enclosing {@link Program}, if any. */
  getProgram(): Program | null {
    if (this instanceof Program) return this;
    return this.parent ? this.parent.getProgram() : null;
  }

  /** Returns the inferred GLSL type of this node, or `null` when unknown. */
  getType(): string | null {
    return null;
  }

  /** Returns true if this node is or contains an assignment expression. */
  hasAssignment(): boolean {
    return false;
  }

  /** Returns true when this node evaluates to a numeric value. */
  isNumericExpression(): boolean {
    return false;
  }
}

/** Root AST container holding top-level declarations, comments, and functions. */
export class Program extends ASTNode {
  readonly isProgram = true;
  body: ASTNode[] = [];
}

/** Preserved single-line or block source comment node. */
export class Comment extends ASTNode {
  readonly isComment = true;
  comment: string;

  constructor(comment: string) {
    super();
    this.comment = comment;
  }
}

/** Expression statement wrapper. */
export class Expression extends ASTNode {
  readonly isExpression = true;
  expression: ASTNode;

  constructor(expression: ASTNode) {
    super();
    this.expression = expression;
  }

  override getType(): string | null {
    return this.expression.getType();
  }

  override hasAssignment(): boolean {
    return this.expression.hasAssignment();
  }
}

/** Numeric literal node (`float`, `int`, or `uint`). */
export class Number extends ASTNode {
  readonly isNumber = true;
  value: string;
  type: string;

  constructor(
    value: string,
    type = value.includes(".") || /[eE]/.test(value) ? "float" : "int",
  ) {
    super();
    this.value = value;
    this.type = type;
  }

  override getType(): string {
    return this.type;
  }

  override isNumericExpression(): boolean {
    return true;
  }
}

/** String literal node. */
export class String extends ASTNode {
  readonly isString = true;
  value: string;

  constructor(value: string) {
    super();
    this.value = value;
  }
}

/** Identifier reference node resolved by {@link Linker}. */
export class Accessor extends ASTNode {
  readonly isAccessor = true;
  property: string;
  type: string | null = null;
  declaration: ASTNode | null = null;

  constructor(property: string) {
    super();
    this.property = property;
  }

  override getType(): string | null {
    if (this.type) return this.type;
    if (this.declaration) return this.declaration.getType();
    return null;
  }
}

/** Static member/swizzle access (`.x`, `.rgb`, `.field`). */
export class StaticElement extends ASTNode {
  readonly isStaticElement = true;
  value: string;

  constructor(value: string) {
    super();
    this.value = value;
  }
}

/** Dynamic index access (`[expr]`). */
export class DynamicElement extends ASTNode {
  readonly isDynamicElement = true;
  value: ASTNode;

  constructor(value: ASTNode) {
    super();
    this.value = value;
  }
}

/** Chained member/index access expression (`a.xy[0]`). */
export class AccessorElements extends ASTNode {
  readonly isAccessorElements = true;
  object: ASTNode;
  elements: (StaticElement | DynamicElement)[];

  constructor(
    object: ASTNode,
    elements: (StaticElement | DynamicElement)[] = [],
  ) {
    super();
    this.object = object;
    this.elements = elements;
  }

  override getType(): string | null {
    const last = this.elements[this.elements.length - 1];
    if (last instanceof StaticElement && /^[xyzwrgba]{1,4}$/.test(last.value)) {
      const len = last.value.length;
      return len === 1 ? "float" : `vec${len}`;
    }
    return this.object.getType();
  }
}

/** Prefix or postfix unary expression (`-a`, `!flag`, `i++`). */
export class Unary extends ASTNode {
  readonly isUnary = true;
  type: string;
  expression: ASTNode;
  after: boolean;

  constructor(type: string, expression: ASTNode, after = false) {
    super();
    this.type = type;
    this.expression = expression;
    this.after = after;
  }

  override getType(): string | null {
    if (this.type === "!") return "bool";
    return this.expression.getType();
  }

  /** Returns true for mutating increment/decrement unary operators. */
  isAssignment(): boolean {
    return this.type === "++" || this.type === "--";
  }

  override hasAssignment(): boolean {
    return this.isAssignment() || this.expression.hasAssignment();
  }

  override isNumericExpression(): boolean {
    return this.type !== "!" && this.expression.isNumericExpression();
  }
}

/** Binary operator expression (arithmetic, comparison, logical, or assignment). */
export class Operator extends ASTNode {
  readonly isOperator = true;
  type: string;
  left: ASTNode;
  right: ASTNode;

  constructor(type: string, left: ASTNode, right: ASTNode) {
    super();
    this.type = type;
    this.left = left;
    this.right = right;
  }

  /** Returns true when this operator mutates its left-hand operand. */
  isAssignment(): boolean {
    return ASSIGNMENT_OPS.has(this.type);
  }

  override hasAssignment(): boolean {
    return (
      this.isAssignment() ||
      this.left.hasAssignment() ||
      this.right.hasAssignment()
    );
  }

  override getType(): string | null {
    if (["==", "!=", "<", ">", "<=", ">=", "&&", "||"].includes(this.type)) {
      return "bool";
    }
    const lt = this.left.getType();
    const rt = this.right.getType();
    if (!lt) return rt;
    if (!rt) return lt;
    if (lt.startsWith("vec") || lt.startsWith("mat")) return lt;
    if (rt.startsWith("vec") || rt.startsWith("mat")) return rt;
    if (lt === "float" || rt === "float") return toFloatType(lt);
    return lt;
  }

  override isNumericExpression(): boolean {
    return (
      ["+", "-", "*", "/", "%"].includes(this.type) &&
      (this.left.isNumericExpression() || this.right.isNumericExpression())
    );
  }
}

/** Conditional ternary expression (`cond ? left : right`). */
export class Ternary extends ASTNode {
  readonly isTernary = true;
  cond: ASTNode;
  left: ASTNode;
  right: ASTNode;

  constructor(cond: ASTNode, left: ASTNode, right: ASTNode) {
    super();
    this.cond = cond;
    this.left = left;
    this.right = right;
  }

  override getType(): string | null {
    return this.left.getType() ?? this.right.getType();
  }
}

/** Local or global variable declaration, optionally chained via `next`. */
export class VariableDeclaration extends ASTNode {
  readonly isVariableDeclaration = true;
  type: string;
  name: string;
  value: ASTNode | null;
  next: VariableDeclaration | null;
  immutable: boolean;
  arraySize: string | null = null;

  constructor(
    type: string,
    name: string,
    value: ASTNode | null = null,
    next: VariableDeclaration | null = null,
    immutable = false,
  ) {
    super();
    this.type = type;
    this.name = name;
    this.value = value;
    this.next = next;
    this.immutable = immutable;
  }

  override getType(): string {
    return this.type;
  }

  /** Returns true when this declaration has an initializer value. */
  isAssignment(): boolean {
    return this.value !== null;
  }

  override hasAssignment(): boolean {
    return this.value !== null;
  }
}

/** Shader `uniform` declaration node. */
export class Uniform extends ASTNode {
  readonly isUniform = true;
  type: string;
  name: string;

  constructor(type: string, name: string) {
    super();
    this.type = type;
    this.name = name;
  }

  override getType(): string {
    return this.type;
  }
}

/** Shader `varying` / `in` / `out` interface declaration node. */
export class Varying extends ASTNode {
  readonly isVarying = true;
  type: string;
  name: string;

  constructor(type: string, name: string) {
    super();
    this.type = type;
    this.name = name;
  }

  override getType(): string {
    return this.type;
  }
}

/** Field inside a {@link StructDefinition}. */
export class StructMember extends ASTNode {
  readonly isStructMember = true;
  type: string;
  name: string;

  constructor(type: string, name: string) {
    super();
    this.type = type;
    this.name = name;
  }

  override getType(): string {
    return this.type;
  }
}

/** Shader `struct` type declaration node. */
export class StructDefinition extends ASTNode {
  readonly isStructDefinition = true;
  name: string;
  members: StructMember[];

  constructor(name: string, members: StructMember[] = []) {
    super();
    this.name = name;
    this.members = members;
  }
}

/** Typed parameter in a {@link FunctionDeclaration}. */
export class FunctionParameter extends ASTNode {
  readonly isFunctionParameter = true;
  type: string;
  name: string;
  qualifier: string | null;
  immutable: boolean;

  constructor(
    type: string,
    name: string,
    qualifier: string | null = null,
    immutable = false,
  ) {
    super();
    this.type = type;
    this.name = name;
    this.qualifier = qualifier;
    this.immutable = immutable;
  }

  override getType(): string {
    return this.type;
  }
}

/** Function definition node with typed parameters and statement body. */
export class FunctionDeclaration extends ASTNode {
  readonly isFunctionDeclaration = true;
  type: string;
  name: string;
  params: FunctionParameter[];
  body: ASTNode[];
  layout = true;

  constructor(
    type: string,
    name: string,
    params: FunctionParameter[] = [],
    body: ASTNode[] = [],
  ) {
    super();
    this.type = type;
    this.name = name;
    this.params = params;
    this.body = body;
  }

  override getType(): string {
    return this.type;
  }
}

/** Function or type-constructor call expression (`vec3(a, b, c)`). */
export class FunctionCall extends ASTNode {
  readonly isFunctionCall = true;
  name: string;
  params: ASTNode[];
  declaration: FunctionDeclaration | null = null;

  constructor(name: string, params: ASTNode[] = []) {
    super();
    this.name = name;
    this.params = params;
  }

  override getType(): string | null {
    if (isBuiltinType(this.name)) return this.name;
    if (this.declaration) return this.declaration.type;
    if (["dot", "length", "distance", "determinant"].includes(this.name)) {
      return "float";
    }
    if (this.params.length > 0) return this.params[0].getType();
    return null;
  }
}

/** Function `return` statement node. */
export class Return extends ASTNode {
  readonly isReturn = true;
  value: ASTNode | null;

  constructor(value: ASTNode | null = null) {
    super();
    this.value = value;
  }
}

/** `if` / `else if` / `else` conditional statement node. */
export class Conditional extends ASTNode {
  readonly isConditional = true;
  cond: ASTNode | null;
  body: ASTNode[];
  elseConditional: Conditional | ASTNode[] | null;

  constructor(
    cond: ASTNode | null = null,
    body: ASTNode[] = [],
    elseConditional: Conditional | ASTNode[] | null = null,
  ) {
    super();
    this.cond = cond;
    this.body = body;
    this.elseConditional = elseConditional;
  }
}

/** Case or default branch inside a {@link Switch} statement. */
export class SwitchCase extends ASTNode {
  readonly isSwitchCase = true;
  conditions: ASTNode[];
  body: ASTNode[];
  isDefault: boolean;

  constructor(
    conditions: ASTNode[] = [],
    body: ASTNode[] = [],
    isDefault = false,
  ) {
    super();
    this.conditions = conditions;
    this.body = body;
    this.isDefault = isDefault;
  }
}

/** `switch` statement node. */
export class Switch extends ASTNode {
  readonly isSwitch = true;
  discriminant: ASTNode;
  cases: SwitchCase[];

  constructor(discriminant: ASTNode, cases: SwitchCase[] = []) {
    super();
    this.discriminant = discriminant;
    this.cases = cases;
  }
}

/** `for` loop statement node. */
export class For extends ASTNode {
  readonly isFor = true;
  initialization: ASTNode | null;
  condition: ASTNode | null;
  afterthought: ASTNode | null;
  body: ASTNode[];

  constructor(
    initialization: ASTNode | null = null,
    condition: ASTNode | null = null,
    afterthought: ASTNode | null = null,
    body: ASTNode[] = [],
  ) {
    super();
    this.initialization = initialization;
    this.condition = condition;
    this.afterthought = afterthought;
    this.body = body;
  }
}

/** `while` or `do { ... } while (...)` loop statement node. */
export class While extends ASTNode {
  readonly isWhile = true;
  condition: ASTNode;
  body: ASTNode[];
  isDoWhile: boolean;

  constructor(condition: ASTNode, body: ASTNode[] = [], isDoWhile = false) {
    super();
    this.condition = condition;
    this.body = body;
    this.isDoWhile = isDoWhile;
  }
}

/** Loop or switch `break` statement node. */
export class Break extends ASTNode {
  readonly isBreak = true;
}

/** Loop `continue` statement node. */
export class Continue extends ASTNode {
  readonly isContinue = true;
}

/** Fragment `discard` statement node. */
export class Discard extends ASTNode {
  readonly isDiscard = true;
}
