import type { LayoutGlyph } from "./layout.js";

// Unicode 15.1 DerivedJoiningType, Arabic blocks. Join-causing characters
// connect their neighbors without taking a positional form themselves.
const dual =
  /[\u0620\u0626\u0628\u062A-\u062E\u0633-\u063F\u0641-\u0647\u0649-\u064A\u066E-\u066F\u0678-\u0687\u069A-\u06BF\u06C1-\u06C2\u06CC\u06CE\u06D0-\u06D1\u06FA-\u06FC\u06FF\u0750-\u0758\u075C-\u076A\u076D-\u0770\u0772\u0775-\u0777\u077A-\u077F\u0886\u0889-\u088D\u08A0-\u08A9\u08AF-\u08B0\u08B3-\u08B8\u08BA-\u08C8]/u;
const right =
  /[\u0622-\u0625\u0627\u0629\u062F-\u0632\u0648\u0671-\u0673\u0675-\u0677\u0688-\u0699\u06C0\u06C3-\u06CB\u06CD\u06CF\u06D2-\u06D3\u06D5\u06EE-\u06EF\u0759-\u075B\u076B-\u076C\u0771\u0773-\u0774\u0778-\u0779\u0870-\u0882\u088E\u08AA-\u08AC\u08AE\u08B1-\u08B2\u08B9]/u;
const causing = /[\u0640\u0883-\u0885\u200D]/u;

/** Assign Arabic positional feature masks in logical order before GSUB. */
export function assignForms(
  glyphs: LayoutGlyph[],
  scalars: readonly string[],
): void {
  let previous: LayoutGlyph | undefined;
  let connects = false;
  for (const [index, c] of scalars.entries()) {
    const glyph = glyphs[index];
    const joiner = causing.test(c);
    if (
      !joiner &&
      c !== "\u200c" &&
      /[\p{Mn}\p{Me}\p{Cf}]/u.test(c) &&
      !/[\u0600-\u0605\u06dd\u08e2]/u.test(c)
    )
      continue;
    const canContinue = dual.test(c);
    const takesForm = canContinue || right.test(c);
    const joined = connects && (takesForm || joiner);
    if (joined && previous)
      previous.form = previous.form === "fina" ? "medi" : "init";
    if (takesForm) glyph.form = joined ? "fina" : "isol";
    previous = takesForm ? glyph : undefined;
    connects = canContinue || joiner;
  }
}
