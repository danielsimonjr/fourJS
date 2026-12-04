---
"@fourjs/render": patch
---

Record contact shadows as a documented r187 absence (#1388). The pinned
three@0.187.0 ships no contact-shadow module in `examples/jsm/postprocessing`
(30 modules, none matching /contact/i) and no contact-shadow export anywhere
in the package — the word appears only in comment lines in three example
files. r187's contact-shadow example composes the effect from existing
pieces (an orthographic depth render plus HorizontalBlurShader and
VerticalBlurShader); fourJS has native equivalents for those composing
pieces, but no pixel parity is claimed and no pass is invented. A new
package test audits the installed package and the ledger row; TODO.md drops
the open contact-shadow claim. No package behaviour changed — audit and
docs only, ledger delta 0.
