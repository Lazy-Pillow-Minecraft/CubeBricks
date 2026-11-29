# CubeBricks Resource Packs

[Documentation](docs/README.en.md) · [简体中文](RESOURCE_PACKS.md) · [README](README.md) · [Add-on pack index](docs/ADDON_PACKS.en.md) · [Shape pack authoring](SHAPE_PACKS.en.md)

This guide describes **0.2.4-beta**. Manage packs under **Settings → General → Manage Resource Packs**. **Open folder** opens the selected category. Choose language under General and font under Appearance.

Eleven languages are bundled offline: Simplified/Traditional Chinese, English, `ja`, `ko`, `es`, `pt-BR`, `fr`, `de`, `ru`, `it`. The default follows the system; manual choice persists. Bundled languages and system fonts need no extra pack.

Shape, language, and font packs share a management window but live in separate workspace folders: `shapepacks/`, `languagepacks/`, and `fontpacks/`. Removing a pack moves its files to `removed-packs/`, from which they can be restored manually. Ordering controls load priority within a pack category; if language codes conflict, the higher-priority pack registers first. Packs may show a hot-reload `↻` button. Their `hotReload` setting controls whether it appears, defaulting to enabled.

## Language packs

A language pack can be a single JSON file. This example overrides part of the bundled French translation; French itself needs no pack installation:

```json
{
  "code": "fr",
  "label": "Français",
  "hotReload": true,
  "translations": {
    "ui.settings": "Paramètres",
    "ui.new": "Nouveau",
    "ui.save": "Enregistrer",
    "ui.preparing-facecount": "Préparation de {0} faces…"
  }
}
```

`code` is a language tag and translations use stable `ui.*` IDs. The catalog contains IDs and Traditional/Simplified Chinese/English source strings; `src/common/i18n/locales/` holds the additional translations. Preserve numbered slots such as `{0}` and `{1}`. Legacy source-key packs remain readable; use IDs for new packs.

Same-code packs can override selected entries in the eight newly bundled languages, leaving other entries built-in. Completely new external languages fall back to source text for missing entries. Each code appears once; removing an override restores the bundled version.

ZIP language packs are also accepted. Put `language.json` at the root, or use `package.json` with `code`, `label`, and optional `translationsFile`, plus a `translations.json` file. One enclosing folder inside the ZIP is allowed.

`npm run i18n:extract` maintains source entries and stable IDs. Local tables in `scripts/i18n/` compile with `npm run i18n:build` to `src/common/i18n/locales/`; `npm run test:i18n` checks coverage, slots and switching. Extraction retains existing key references after literal source text is removed. See [translation authoring](scripts/i18n/README.md).

## Font packs

Fusion Pixel is now a separate [Fusion-Pixel-12px.zip](packs/Fusion-Pixel-12px.zip), outside the installer. To try it, select **Font packs → Add pack** in the pack manager, choose the ZIP, then select **Fusion Pixel 12px** under **Settings → Appearance → Interface font**. You can also use **Open folder** to place the ZIP in `fontpacks/`, then click **Refresh**. A previous built-in pixel-font selection switches to this pack when present; otherwise the system font is used.

Individual `.ttf`, `.otf`, `.woff`, or `.woff2` files can be installed directly. For multi-file fonts, place font files anywhere inside a ZIP. You may add `package.json` to specify the displayed name and version:

```json
{ "name": "My font", "version": "1.0.0", "hotReload": true }
```

For multi-file fonts, the app prefers filenames carrying `zh_hant`, `zh_hans`, `ja`, or `ko` for the active interface language, then uses a `latin` file and finally falls back to system fonts. The Fusion Pixel pack shows how to name separate glyph subsets.

## Shape packs

See [Shape pack authoring](SHAPE_PACKS.en.md) for ZIP layout and JavaScript definitions. The manager can install ZIPs; existing folder packs are still read from `shapepacks/`. Shape packs execute JavaScript, so install only trusted code.
