# tools/api-docs

Zero-dependency HTML renderer for the committed Markdown API reference under
`docs/reference/`, vendored from `danielsimonjr/api-docs-gen`.

```sh
node tools/api-docs/render.mjs            # writes site/reference/
node tools/api-docs/render.mjs --check    # verify rendered HTML without writing
```

Generated HTML under `site/reference/` is gitignored and built on demand (or
at GitHub Pages deploy time into `_site/reference/`).
