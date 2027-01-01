# Hand-written reference content

`repo-tools api` writes one reference page for each public export. A file in this folder replaces parts of one page:

```text
docs/reference/content/<entry id>/<export>.json
```

The entry ids are in the `api` section of `repo-tools.config.json`. The entry `math` is the package `@danielsimonjr/fourjs-math`.

Run `bun run docs:reference` to write the pages to `docs/reference/exports` and the website to `site/reference`. Git does not track these two folders. The Docs workflow builds the website on each push to `main`. The command needs `@danielsimonjr/repo-tools` 2.18.2 or later, installed globally.

An example in this folder uses the published package names and records its real output.
