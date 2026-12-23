// Compare the evaluator with recorded results of GitHub's own implementation,
// the npm package @actions/expressions 0.3.62. tools/reference/README.md
// describes how to record them again.
import assert from "node:assert/strict";
import test from "node:test";
import { recorded } from "./reference/recorded.mjs";
import { evaluateExpression } from "./workflow-expressions.mjs";

const reference = recorded(import.meta.url);

const contexts = {
  github: {
    event_name: "Pull_Request",
    head_ref: "parity/some-ledger",
    count: 8,
    half: 1.5,
    text: "8",
    spaced: " 8 ",
    hex: "0x8",
    yes: "true",
    accent: "É",
    dotless: "ı",
    on: true,
    off: false,
    nothing: null,
    list: ["push", "PULL_REQUEST", 8, null, true],
    event: { pull_request: { "changed-files": 8, labels: [{ name: "x" }] } },
  },
  inputs: {},
};
const functions = { always: () => true };

const operands = [
  ...["null", "true", "false", "0", "1", "8", "-1.5"],
  ...["''", "'0'", "'1'", "'8'", "'true'", "'NULL'", "'NaN'"],
  ...["'pull_request'", "'i'", "'é'", "'it''s'"],
  "github",
  "github.missing",
  "inputs.missing.deeper",
  ...Object.keys(contexts.github).map((key) => `github.${key}`),
];

/** Evaluate, and shorten a returned object to its type. */
function outcome(expression, evaluate = evaluateExpression) {
  const value = evaluate(expression, contexts, functions);
  if (Array.isArray(value)) return "<array>";
  return typeof value === "object" && value ? "<object>" : value;
}

for (const operator of ["==", "!=", "<", "<=", ">", ">=", "&&", "||"])
  test(`${operator} matches GitHub for every pair of values`, () => {
    for (const left of operands)
      assert.deepEqual(
        operands.map((right) => outcome(`${left} ${operator} ${right}`)),
        reference(`${left} ${operator}`),
        `${left} ${operator} ...`,
      );
  });

for (const name of ["contains", "startsWith"])
  test(`${name}() matches GitHub for every pair of values`, () => {
    for (const left of operands)
      assert.deepEqual(
        operands.map((right) => outcome(`${name}(${left}, ${right})`)),
        reference(`${name}(${left})`),
        `${name}(${left}, ...)`,
      );
  });

test("precedence, grouping, negation and access match GitHub", () => {
  for (const expression of [
    "true || false && false",
    "(true || false) && false",
    "1 == 1 && 'b' || 'c'",
    "null && 'b' || 'c'",
    "!true == false",
    "!(true == false)",
    "!!github.list",
    "1 < 2 == true",
    "3 > 2 > 1",
    "false == 1 > 2",
    "1 == 1 == 1",
    "'a' == 'A' != false",
    "0 || '' || null",
    "'x' && github.missing",
    "GITHUB.Event['PULL_REQUEST'].Changed-Files",
    "github.event.pull_request.labels[0].name",
    "github.event.pull_request.labels['0']['NAME']",
    "github.list[1.5]",
    "github.list[-1]",
    "github.list[99]",
    "github.list['x']",
    "github.list[null]",
    "github.list.push",
    "github.text[0]",
    "github[github.list]",
    "github[true]",
    "(github.event).pull_request.labels[github.off].name",
    "github.constructor",
    "github.null",
    "ALWAYS() && Contains('ABC', 'b')",
    "always()\n  && startsWith( 'ABC' ,'ab' )",
    "github.count<=8&&github.count>7",
  ])
    assert.deepEqual(outcome(expression), reference(expression), expression);
});

test("a wrapper is optional and every pair of quotes is one quote", () => {
  assert.equal(evaluateExpression("${{ 'a' == 'A' }}"), true);
  assert.equal(evaluateExpression("  1 == 2 "), false);
  assert.equal(evaluateExpression("'''a'''"), "'a'");
});

test("anything unsupported throws, also in a branch that is not reached", () => {
  for (const [expression, error] of [
    ["true || success()", /Unknown function 'success'/],
    ["false && fromJSON('1')", /Unknown function 'fromJSON'/],
    ["true || env.HOME", /Unknown context 'env'/],
    ["push", /Unknown context 'push'/],
    ["contains('a')", /takes 2 arguments, not 1/],
    ["always(1)", /takes 0 arguments, not 1/],
    ["github.list.*", /Unsupported expression syntax/],
    ["github.list[*]", /Unsupported expression syntax/],
    ["1e3", /Unsupported expression syntax/],
    ["0x1F", /Unsupported expression syntax/],
    ["1 + 1", /Unsupported expression syntax/],
    ["a = b", /Unsupported expression syntax/],
    ["true & true", /Unsupported expression syntax/],
    ['"text"', /Unsupported expression syntax/],
    ["'text", /Unsupported expression syntax/],
    ["${{ 1 }}-${{ 2 }}", /Unsupported expression syntax/],
    ["", /Unexpected end/],
    ["(1", /Unexpected end/],
    ["1 2", /Unexpected '2'/],
    ["1)", /Unexpected '\)'/],
    ["github.", /Unexpected end/],
    ["github.[0]", /Unexpected '\['/],
    ["'a'.b", /Unexpected '\.'/],
    ["== 1", /Unexpected '=='/],
    ["contains('a',)", /Unexpected '\)'/],
  ])
    assert.throws(
      () => evaluateExpression(expression, contexts, functions),
      error,
      expression,
    );
});
