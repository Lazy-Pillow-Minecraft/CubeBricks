# Molang support library

[Documentation](README.en.md) · [简体中文](MOLANG.md) · [README](../README.md) · [Architecture](../ARCHITECTURE.en.md)

## Layers and offline dependency

The interpreter is the MIT-licensed [@bridge-editor/molang 2.0.2](https://github.com/bridge-core/molang). Its official ESM distribution and license are vendored in `src/vendor/molang/`. Installed builds and browser preview use the same pinned version without a CDN or bundler.

- `src/common/molang/runtime.js`: independent environments, query registration, variables, cached expressions, and diagnostics; no animation, DOM, or editor-state dependency.
- `ast.js`: structure, write-access, and execution-budget guards.
- `builtins.js`: upstream math adaptations for dice rolls, random integers, and angle interpolation, leaving the third-party file unchanged.
- `source.js`: coordinate-sign conversion that negates a program's return values rather than wrapping statements in arithmetic parentheses; compatibility with older sign wrappers.
- `src/animation/preview/pose-sampler.js`: animation-time queries and cached group poses.

Dependencies flow from vendor to common Molang to animation. Future consumers should create their own runtime and register their own queries, rather than importing an animation controller or sharing one mutable global interpreter.

## Public API

```js
import { MolangRuntime } from './src/common/molang/runtime.js';

let previewSpeed = 1;
const runtime = new MolangRuntime({
  queries: { anim_time: 0, speed: () => previewSpeed },
  variables: { strength: 2 },
  context: { enabled: 1 }
});
runtime.registerQuery('anim_time', 0.5);
const value = runtime.evaluate('math.sin(q.anim_time * 180) * v.strength', {
  fallback: 0,
  thisValue: 0,
  location: { feature: 'example' }
});
```

Use `setQueries`/`registerQuery` for constants or host query callbacks, `setContext` for read-only context, `setVariables`/`getVariable` for variables, and `setArrays` for arrays. Full names and q/v/t/c aliases are supported. Consumers can use `captureVariables`/`restoreVariables` when recomputing or resetting a preview.

`evaluate` returns a finite number or the specified fallback. `diagnostics` contains bounded, deduplicated issues with optional source locations. `clearDiagnostics` and `clearCache` reset those stores. The default cache holds 256 ASTs; each expression has a 32768-operation budget, with source and structure limits. Failed assignment programs roll back their variable writes, and failures do not produce per-frame dialogs.

Queries and context are read-only to expressions. Temporary variables clear before each expression; ordinary variables belong to one runtime. Execution uses an AST, not JavaScript eval or Function compilation. Host callbacks are supplied explicitly by application code through queries.

## Animation integration

### Keys, transitions and target formats

This guide describes 0.2.4-beta. Key values/expressions and transition segments are separate data. Incoming/outgoing values affect their adjacent intervals independently; disabling differences caches rather than discards outgoing edits. Viewport edits target incoming by default and outgoing with Alt at drag start. See the [user guide](USER_GUIDE.en.md).

BBModel writes executable standard keys alongside CB source-curve metadata: standard data supports external playback, metadata retains editing state. Generated Java animation connects through interfaces and does not replace a model-layer export. See [file purposes](FORMATS_AND_RECOVERY.en.md).

Java Modded Entity also supports Molang functions and expression keys. Numeric and drawing-only playback needs no expression environment; expressions are evaluated on demand. Bezier, control-point splines and analytic slices are evaluated directly without Fourier approximation. Fitting controls and the Variables card are hidden; JSON animation import remains available. Animation export translates parsed expressions to Java source, with external query / context bindings supplied through Environment. Unsupported syntax stops export instead of silently dropping expressions.

Variables is an Animation-only dock card, stacked with Scene Hierarchy by default and detachable. Its card and tab are hidden in Edit, UV and Paint modes. Each entry has a field, display name, description, and value. Entries can be added or removed, are saved with the project, and support undo/redo. Fields accept `query.custom_speed`, `variable.move_turn`, `temp.offset`, `context.strength`, or `q`/`v`/`t`/`c` aliases; an unqualified name uses `variable`. Names and descriptions are labels; expressions refer to the field.

New entries receive a name such as `variable_1` and default to writable `variable` bindings. The type dropdown offers `variable`, `temp`, `query`, and `context`; the field editor accepts the member after the prefix. Variable and temporary values use wrapping multiline Molang editors with highlighting, completion, indentation, and numeric input, without spin buttons or wheel adjustment. Queries and contexts retain numeric controls. Each card can collapse to its name, full field on the left, and current-frame value on the right, with its description as a tooltip over the card. Values reuse the existing animation evaluation rather than executing expressions again. Disclosure changes do not create model history.

Expression variables evaluate in dependency order each animation frame, independently of their list order, and repeated same-frame reads reuse the result. Source text persists with the project. `temp`/`t` bindings are prepared afresh for each expression; mutations do not leak into the next expression. Circular dependencies use a numeric fallback and report a diagnostic instead of hanging preview.

Extract Common Numbers scans Molang in all project animations and replaces repeated numbers whose digit count exceeds the adjacent threshold (5 by default; signs and decimal points do not count). Strings, comments, timestamps, geometry values and inactive XYZ caches are excluded from repetition counts. One undo restores the entire extraction. Extracted numeric variables persist with the project and are written back as numeric values in native JSON and BBmodel exports, including the exported-Molang preview path.

Automatically sliced built-in easing functions precompute fixed endpoints, denominators and coefficients and reuse the interval parameter, removing unnecessary general-purpose compensation and fallback branches from editable formulas. User-written source stays unchanged.

`drawing-curve.js` stores Bezier/control-point geometry and independent per-mode XYZ definitions. `fourier-fit.js` fits a sine series to the departure from the endpoint line. Shared XYZ fits one normalized curve and evaluates each axis as `a + (b - a) * (x + offset)`; independent XYZ adds each axis's fitted offset to its actual-value endpoint line. The first split converts controls by each axis's amplitude. Endpoint offsets are exactly zero. Sampling and export execute the same fitted Molang with the angle convention documented in [Molang Math Functions](https://github.com/MicrosoftDocs/minecraft-creator/blob/main/creator/Reference/Content/MolangReference/Examples/MolangConcepts/MathFunctions.md). Fits, spline solves and generated sources are cached by immutable authoring objects, never refitted during playback or stored in history. History retains only controls and settings. Colored curves show the exact authoring geometry; gray curves show the approximation, with error checked on a denser grid.

Importing `.bbmodel` or Bedrock animations collects referenced custom fields, merging aliases and preserving existing names, descriptions, and values. Official queries, engine-defined variables, contexts, temporaries, comments, and string literals are excluded. The offline filter follows [Microsoft's query list](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/molangreference/examples/molangconcepts/queryfunctions) and the [Molang reference](https://mojang.github.io/bedrock-samples/Molang.html); recognizing an official name does not imply simulating its game data. Reopening `.cbmodel` restores its saved list without reintroducing manually deleted bindings.

`query` and `context` values are numeric test references for CB preview only and do not accept expressions. They persist in `.cbmodel` but are excluded from native animation and `.bbmodel` exports. References in the original expressions still export normally; the actual game environment must supply their values.

These values feed editor previews, the read-only result, completion, and warnings for all animations. Query/context inputs are read-only; variable values initialize preview state and reset when seeking or changing projects. Duplicate checks recognize aliases. Built-in clock fields and query functions cannot be overridden. Entries are retained in `.cbmodel`, not native animation JSON, and do not replace the game's data providers.

Move, scale, and rotate in Frame Properties each have their own expand control: one title row followed by full-width X, Y, and Z rows. The upper fields stay on one line; long Molang expressions have a horizontal scrollbar and support Shift+wheel scrolling. Numeric fields retain their existing wheel adjustment.

Selecting a field opens a linked editor in the space below; either editor can update the same property. Single-line Molang is initially displayed with statement line breaks and indentation below, while existing multiline source keeps its layout. Selecting or viewing a field does not rewrite a keyframe. A lighter read-only first row shows the current frame's evaluated value using the animation sampling cache, without repeating variable assignments; this row is hidden for numeric values. Enter continues indentation, Tab indents, and Shift+Tab outdents.

Queries, variables, functions, numbers, and operators use different syntax colors. Suggestions appear at the text caret, accounting for indentation, wrapping, and scrolling; use Up/Down to choose, Tab to insert, and Esc to dismiss. Edits update the preview, preserve the original source, and group a continuous text edit into one undo step.

Expressions are evaluated in position, rotation, scale, and pre/post values. Transitions belong to the lines between adjacent keys: select a key to edit its values or Molang, or select a line to edit its easing and parameters. Curve families and In/Out/InOut directions have separate rows of icon buttons, with names in tooltips. Expanded rows show a curve icon in each nonlinear connector; when zoomed out too far to fit the icon, the connector becomes a wave. Linear connectors stay straight, and collapsed rows neither display nor select connectors. All 33 built-in GeckoLib easings and splines are supported, plus hold-until-next-key. InOut curves cover the whole interval, and elastic/bounce/overshoot curves retain their excursions beyond endpoint values. Native `blend_weight` affects pose blending; `anim_time_update` controls playback advancement.

Custom transitions accept Molang easing functions with the local progress parameter `x`, defaulting to `y=x`. The editor normalizes `(f(x)-f(0))/(f(1)-f(0))` before mapping to actual endpoint values; the plot shows actual motion. Equal function endpoints use numerical peak normalization and jump to 1 at the endpoint. Axes with equal keyframe endpoints accept a peak offset relative to their starting value. Constant functions hold at 0 until the endpoint. Common and independent axis formulas are stored separately. Click a plotted curve to select an axis; repeated clicks cycle overlapping curves in X/Y/Z order. Automatically sliced curves expose editable easing formulas too, independently from the complete movement function.

Axes whose keyframe endpoints and function endpoints both match return naturally to the start, without a final jump to 1. This is evaluated per axis and applies to both preview and export.

Closed functions with only downward excursions normalize by the trough magnitude while retaining their negative direction relative to the start. For example, `abs(x-.5)` maps its midpoint to a negative extremum instead of flattening the curve.

Peak mapping follows the sharing switch and displays only the common value or the selected axis's value. Inactive common/XYZ mappings are retained independently. All Molang editors support wrapping selected text in parentheses, square brackets or braces. Evaluation uses exact trig results at exact quadrant angles, and export protects exact zero points before roots can amplify rounding residue; there is no blanket threshold that discards small values.

The Bedrock entity creation dialog and project options share a GeckoLib switch, saved with the project, that affects export only. Animation JSON prefers destination-key `easing/easingArgs` for Gecko. Bedrock exports encode other curves as Molang with separate incoming/outgoing weight compensation to cancel the outer linear interpolation. Mixed splines use their four-point weights without leaking a node's spline setting into another interval. Gecko pre/post cases use time-dependent two-sided expressions without inserting artificial 0.001-second keys.

With GeckoLib disabled, selecting a connector exposes “Preview exported Molang results” at the upper right of its properties. The model uses a temporary animation produced by the actual export/import path, and the chart shows the evaluated X/Y/Z values over that interval. Turn it off to return to built-in easing. The switch is saved per project and restored when switching or reopening projects; it neither rewrites keys nor enters history. The temporary animation is regenerated only after data changes, and playback reuses compiled expressions.

Animation JSON imports read Gecko `vector/easing/easingArgs`; model `.bbmodel` imports read keyframe `easing/easingArgs` and both data points. Legacy node interpolation is migrated to the affected intervals. Projects and `.bbmodel` retain independent segment data. Export preserves dynamic expressions instead of freezing preview values, and replaces interval-progress queries with explicit interval time calculations for Gecko. Bezier and control-point curves export as Fourier-fitted Molang, and editor playback executes that same approximation.

| Query | Preview meaning |
| --- | --- |
| `query.anim_time` | Current animation time in seconds, converted using the editing FPS. |
| `query.life_time` | Preview lifetime; seeking restarts at the requested time and playback loops keep accumulating it. |
| `query.delta_time` | Seconds in the current playback update; zero for manual seeking. |
| `query.key_frame_lerp_time` | Ratio in the keyframe interval currently being sampled. |

Other game queries must be registered by their consumer. The editor does not fabricate movement, health, equipment, blocks, or an entity world. An original-color warning icon beside each animation name in the list exposes issues and source details on hover. Unselected animations are also checked for syntax and missing queries without executing expressions or changing preview state. Expressions can provide explicit defaults with `??`.

Common missing-data, syntax, delimiter, argument, assignment, result-type, and execution-limit errors use the current UI language, and tooltips refresh when the language changes. Field names, operators, and original source remain intact. Unrecognized future engine errors retain their original details. Language packs can override explanations through `ui.molang-error-*` and `ui.molang-type-*` keys.

Rendering, handles, and property reads reuse a frame's cached poses instead of repeating assignments. Recomputing an edited frame restores its starting variables; seeking and changing clips/projects reset preview state. Random sampling is stable at the same frame, and uniform random scale is evaluated once for all axes.

Active animation sampling plans retain their compiled programs independently of the general AST cache capacity. Expression rollback and same-frame recomputation record actual variable and array-cell writes, preserving aliases without copying the entire environment for each expression or frame. Sequential playback uses channel cursors; seeking uses binary search.

Original expressions remain in project data and native metadata. Preview values are never written over keys, recorded in history, or baked into exports. [Animation particle events](PARTICLES.en.md) now use an independent simulator sharing the common Molang parser/runtime, with separate mutable scopes. Sound and timeline event dispatch, delays, entity-relative rotation, animation controllers, and in-game wiring are not implemented. This is not a complete Minecraft runtime.

## Updating and validation

See the [vendor README](../src/vendor/molang/README.md) for reproduction and checksum details. The import script accepts only the pinned official archive and copies its ESM build and license.

```sh
npm run test:molang
npm run test:animation-easing
npm run test:animation
npm run check
```

Coverage includes math/angle units, aliases, queries, variable scopes, null coalescing, cache isolation, failure fallback and loop budgets, plus animation timing, interpolation, weights, uniform randomness, playback, source preservation, and file roundtrips.
