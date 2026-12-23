# Security policy

## Reporting a vulnerability

Report a suspected vulnerability privately. Do not open a public issue or pull request
for it.

Use GitHub's private reporting form:
<https://github.com/danielsimonjr/fourJS/security/advisories/new>
(the repository's **Security** tab, then **Report a vulnerability**).

If the form is not available to you, open an issue that asks for a private contact and
contains no details of the problem.

Include what you can of the following:

- the package and version, or the commit
- the input or steps that trigger the problem (a small file or script is ideal)
- what happens, and what you expected to happen

## Scope

fourJS is a library that applications embed. Reports are in scope when content that an
application loads through fourJS can harm the application or its users. Examples are a
model, image, font, scene, snapshot or replay file that makes a loader read or write
out of bounds, never finish, or allocate without limit, and text or markup that reaches
the page unescaped.

The build, test and release tooling in this repository (`.github/`, `tools/`) is also in
scope.

Code that an application passes to fourJS on purpose is out of scope. Custom shader
source, scripts and plugins run with the application's own privileges by design.

## Supported versions

Fixes are made on `main` and released in the next version of each affected package.
Earlier versions do not receive separate fixes.
