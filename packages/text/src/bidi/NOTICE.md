# Third-party notice — paragraph bidi (`packages/text/src/bidi/`)

The embedding-level resolver, bracket pairing helpers, encoded BidiBrackets
map, and character-map decoder in this directory are adapted from
**bidi-js 1.1.0** (https://github.com/lojjic/bidi-js), MIT License,
Copyright (c) 2021 Jason Johnston.

fourJS does not depend on the `bidi-js` npm package at runtime. The
adaptation uses Unicode 15.1.0 `DerivedBidiClass` for character types
instead of bidi-js’s packed type table, and treats AL as R in I1.

The full MIT license text is in `LICENSE-bidi-js.txt` next to this file.

Unicode 15.1.0 data files (`DerivedBidiClass.txt`, `BidiTest.txt`,
`BidiCharacterTest.txt`) are © Unicode, Inc., used under the Unicode
License Agreement for Data Files and Software
(https://www.unicode.org/license.txt).
