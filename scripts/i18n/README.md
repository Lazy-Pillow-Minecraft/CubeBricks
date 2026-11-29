# Bundled interface translations

`core.tsv`, `labels.tsv`, `details.tsv`, `diagnostics.tsv`, `help.tsv` and
`commands.tsv` contain locally authored translations. Each row has an English
source (or `@stable-id-without-ui-prefix`) followed by Japanese, Korean, Spanish,
Brazilian Portuguese, French, German, Russian and Italian, separated by ` | `.
`patterns.tsv` contains manually authored reusable phrases with numbered slots.

Run `npm run i18n:build` to compile these sources into the eight static locale
modules in `src/common/i18n/locales`. The build performs no network requests.
Technical identifiers and numbered substitution slots must stay unchanged.
Prefer a complete explicit row when a phrase needs different grammar; explicit
translations take priority over reusable commands and phrases.

Run `npm run i18n:extract` after changing UI source strings, then translate new
IDs and run `npm run test:i18n`. The tests verify complete ID coverage, matching
slots, system-language detection, language-pack overrides, native dialogs, and
switching/reloading an isolated offscreen renderer. They do not control the user’s
desktop or open their projects.
