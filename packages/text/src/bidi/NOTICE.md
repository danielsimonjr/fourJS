# Third-party notice — paragraph bidi (`packages/text/src/bidi/`)

The embedding-level resolver, bracket pairing helpers, encoded BidiBrackets
map, and character-map decoder in this directory are adapted from
**bidi-js 1.1.0** (https://github.com/lojjic/bidi-js), MIT License,
Copyright (c) 2021 Jason Johnston.

fourJS does not depend on the `bidi-js` npm package at runtime. The
resolver in `embedding-levels.js` differs from bidi-js 1.1.0 in these ways:

- Character types come from Unicode 15.1.0 `DerivedBidiClass` instead of
  bidi-js’s packed type table.
- AL is treated as R in I1.
- Each step takes time linear in the text. The matching PDI of every isolate
  initiator (BD9) is found in one pass before the paragraphs are resolved, the
  level runs of an isolating run sequence (BD13) are found without searching
  back, W2 is one forward pass over a sequence, and L1 does not reset a
  position twice. bidi-js rescans the text at each of these steps, which is
  quadratic for long runs of separators, isolates or digits.
- Every paragraph is resolved on its own. The level before an isolating run
  sequence (sos), the level of a leading LRE, RLE, LRO, RLO, PDF or BN, and
  the L1 reset of trailing whitespace stop at the start of their paragraph. In
  bidi-js these read or write the end of the paragraph before, so a paragraph
  could take levels from its neighbour when their directions differ.

A single paragraph resolves to the same levels as in bidi-js 1.1.0.

The full MIT license text is in `LICENSE-bidi-js.txt` next to this file.

Unicode 15.1.0 data files (`DerivedBidiClass.txt`, `BidiTest.txt`,
`BidiCharacterTest.txt`) are © Unicode, Inc., used under the Unicode
License Agreement for Data Files and Software
(https://www.unicode.org/license.txt).
