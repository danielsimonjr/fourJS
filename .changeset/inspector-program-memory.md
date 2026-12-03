---
"@fourjs/diagnostics": minor
"fourJS": minor
---

Report inspector program variant counts and general buffer and texture byte
totals from an application description. `summarizeBackendMemory` and
`countProgramVariants` total the resources a caller says it uploaded, and
`MemoryInspector` accepts an optional third argument that supplies them, adding
three backend rows and `sample().backend`. Multisample targets include their
resolve image. Driver residency and physical GPU totals remain out of scope.
