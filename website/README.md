# Website

[The landing page](index.html) links to the editor, demos, guides and the API. Edit
the page directly. Keep links relative so the site works at both `/` and
`/fourJS/`.

## What Pages publishes

The [Pages workflow](../.github/workflows/docs.yml) assembles the site on
`main`. Its `paths-ignore` list skips unrelated changes. A manual run can
rebuild the site.

| Destination        | Source                                                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`       | [Landing page](index.html)                                                                                                          |
| `editor/`          | [Scene editor](../examples/editor/), built with Vite at the Pages base path plus `/editor/`                                         |
| `guides/`          | [Guide catalog](../docs/guides/README.md) and sibling Markdown files, converted by [the guide renderer](../tools/render-guides.mjs) |
| `api/`             | TypeDoc output from `bun run docs`                                                                                                  |
| `examples/<name>/` | The workflow’s `EXAMPLES` list, built with Vite using the Pages base path                                                           |

The local `bun run examples:build` command includes Canvas 2D, glTF and soft
bodies. Pages publishes three alternate URLs to the 2D scene and
physics playground. When adding a demo, check the [example catalog](../examples/README.md),
the workflow and the landing page together.

The [Rockefeller Center](rockefeller.jpg), [Skyreef](skyreef.jpg), [Starfall Pier](starfall-pier.jpg) and [Periapsis](periapsis.jpg) covers show the running examples in Chromium. The workflow copies all four images with the landing page.

## Verify guide navigation

Run these commands from the repository root. The temporary directory serves
the landing page and guides. The workflow also builds the demos and API.

```sh
bun install --frozen-lockfile
bun run check-docs
site=$(mktemp -d)
cp website/index.html website/rockefeller.jpg website/skyreef.jpg website/starfall-pier.jpg website/periapsis.jpg "$site/"
bun tools/render-guides.mjs --out="$site/guides"
bunx vite "$site"
```

To test a demo locally, follow [Running one](../examples/README.md#running-one).
The [quick start](../README.md#quick-start-93) explains the imports used in the examples.
