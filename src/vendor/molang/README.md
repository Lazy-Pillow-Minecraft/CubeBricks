# @bridge-editor/molang 2.0.2

Upstream: https://github.com/bridge-core/molang (MIT; see LICENSE).

`molang.js` is the unmodified `dist/molang.es.js` from the official npm package.
It is shipped locally so browser preview and installed builds use the same
version without a CDN, Node integration, or a bundler. Application code imports
the adapter in `common/molang/`, not this file directly.

To reproduce the vendored files from the repository root:

```sh
npm pack @bridge-editor/molang@2.0.2 --pack-destination build --ignore-scripts
node scripts/vendor-molang.mjs build/bridge-editor-molang-2.0.2.tgz
```

The import script verifies the npm archive's pinned SHA-512 before copying the
ESM file and license. Updating the version requires reviewing the adapter tests
and changing that pin; do not edit the upstream distribution to fix app behavior.
