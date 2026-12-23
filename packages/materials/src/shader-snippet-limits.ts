/**
 * Bounds shared by the authoring-time snippet parsers (`shader-code-nodes.ts`,
 * `shader-js.ts`). Both are recursive-descent parsers whose trees are walked
 * recursively afterwards, so an unbounded source would end in the engine's
 * stack-overflow error instead of a parse error.
 */

/** Deepest nesting of parentheses, call arguments and unary signs in one expression. */
export const MAX_SNIPPET_NESTING = 256;

/** Most operands (values, signs, swizzles) one expression may hold; a graph holds no more nodes. */
export const MAX_SNIPPET_OPERANDS = 1024;
