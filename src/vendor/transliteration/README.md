# transliteration 2.7.0

Upstream: https://github.com/yf-hk/transliteration (MIT; see LICENSE).

`transliteration.js` is the unmodified official `dist/browser/bundle.esm.min.js`.
It provides offline Unicode-to-Latin transliteration for generated animation
names. No startup download, Node integration or bundler is required.

To reproduce these files from the repository root:

```sh
npm pack transliteration@2.7.0 --pack-destination build --ignore-scripts
node scripts/vendor-transliteration.mjs build/transliteration-2.7.0.tgz
```

The import script verifies the archive's pinned SHA-512 before copying the
browser build and license. Keep application naming rules in `animation/naming.js`;
do not modify the upstream distribution to change generated names.
