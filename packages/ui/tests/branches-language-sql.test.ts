import { describe, expect, it } from "vitest";
import {
  analyzeSqlText,
  formatSqlText,
} from "../src/editor/language/sql-language-service.js";

describe("SQL square brackets", () => {
  it.each([
    ["select ARRAY[lower('] select ')];", "SELECT ARRAY[lower('] select ')];"],
    ["select array [lower('] from ')];", "SELECT array [lower('] from ')];"],
    ["select tags[idx('] from ')];", "SELECT tags[idx('] from ')];"],
    [`select "t"[i('] from ')];`, `SELECT "t"[i('] from ')];`],
    ["select m[a][b('] from ')];", "SELECT m[a][b('] from ')];"],
    ["select (f())[i('] from ')];", "SELECT (f())[i('] from ')];"],
    [
      "select ARRAY[[lower('] select ')]];",
      "SELECT ARRAY[[lower('] select ')]];",
    ],
    [
      "select ARRAY[[a], [lower('] select ')]];",
      "SELECT ARRAY[[a], [lower('] select ')]];",
    ],
    ["select t[x[1] + i('] from ')];", "SELECT t[x[1] + i('] from ')];"],
    [
      "select ARRAY /* note */ [lower('] select ')];",
      "SELECT ARRAY /* note */ [lower('] select ')];",
    ],
    [
      "select ARRAY/* a */ /* b */\n[lower('] select ')];",
      "SELECT ARRAY/* a */ /* b */\n[lower('] select ')];",
    ],
    [
      "select ARRAY -- note\n  [lower('] select ')];",
      "SELECT ARRAY -- note\n  [lower('] select ')];",
    ],
  ])("keeps strings inside an array in %s", (source, formatted) => {
    expect(formatSqlText(source)).toBe(formatted);
    expect(analyzeSqlText(source).diagnostics).toEqual([]);
  });

  it.each([
    ["two spaces", "  "],
    ["a tab", "\t"],
    ["mixed spaces", " \t "],
  ])(
    "keeps strings inside an array after a comment that ends with %s",
    (_, end) => {
      for (const newline of ["\n", "\r\n"]) {
        const array = `[lower('] select ')];`;
        expect(
          formatSqlText(`select ARRAY -- note${end}${newline}${array}`),
        ).toContain(array);
        expect(formatSqlText(`select ARRAY /* note${end}*/ ${array}`)).toBe(
          `SELECT ARRAY /* note${end}*/ ${array}`,
        );
      }
    },
  );

  it.each([
    ["select [select] from dbo.[from];", "SELECT [select] FROM dbo.[from];"],
    ["select[order] from [table];", "SELECT[order] FROM [table];"],
    ["[select]", "[select]"],
    [
      "select ARRAY[[a], [b]], [from] from [t];",
      "SELECT ARRAY[[a], [b]], [from] FROM [t];",
    ],
    ["select ARRAY[1; select [from];", "SELECT ARRAY[1; SELECT [from];"],
    ["select /* ARRAY */ [from];", "SELECT /* ARRAY */ [from];"],
    ["select 'ARRAY' [from];", "SELECT 'ARRAY' [from];"],
  ])("keeps bracket identifiers in %s", (source, formatted) => {
    expect(formatSqlText(source)).toBe(formatted);
  });
});
