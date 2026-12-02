/**
 * Independent expected values for the r187 `nodes/code` comparisons. Plain
 * arithmetic only: no renderer, no `three`, and no fourJS import, so a snippet
 * compiled wrongly fails even when both renderers agree.
 */

/** Column inputs each row evaluates at; all values are exact in binary16. */
export const CODE_NODE_INPUTS = [0.5, 0.25, 0.125];

/** The `ExpressionNode` / `expression` snippets, as (r, g, b) triples. */
export const EXPRESSION_TRIPLES = [
  [0.25, 0.5, 0.75],
  [0.5, 0.25, 0.125],
  [0.125, 0.375, 0.625],
];

/**
 * `vec4(x, x + 0.25, 1 - x, 1)` — the body of the `vec4 fade(float x)`
 * declaration the `FunctionNode` row calls.
 */
export function expectedFade(x) {
  return [x, x + 0.25, 1 - x, 1];
}

/**
 * `vec4(addQuarter(x), 0.5, 0.75, 1)` with `float addQuarter(float x)` returning
 * `x + 0.25` — the `call` and `FunctionCallNode` rows.
 */
export function expectedAddQuarterLane(x) {
  return [x + 0.25, 0.5, 0.75, 1];
}

/** The scalar `x + 0.25` those two rows name in the ledger. */
export function expectedAddQuarter(x) {
  return x + 0.25;
}

/**
 * `vec4(quarter(x), 0.5, 0.75, 1)` with `float quarter(float x)` returning
 * `x * 0.25` — the function the `CodeNode` and `code` rows pass as an include.
 */
export function expectedQuarterLane(x) {
  return [x * 0.25, 0.5, 0.75, 1];
}

/** The scalar a `CodeNode` include contributes, `x * 0.25`. */
export function expectedQuarter(x) {
  return x * 0.25;
}

/** `vec4(r, g, b, 1)` for an `expression` triple. */
export function expectedExpression([r, g, b]) {
  return [r, g, b, 1];
}
