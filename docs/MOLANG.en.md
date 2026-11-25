# Molang support library

[简体中文](MOLANG.md) · [README](../README.md) · [Architecture](../ARCHITECTURE.en.md)

## Layers and offline dependency

The interpreter is the MIT-licensed [@bridge-editor/molang 2.0.2](https://github.com/bridge-core/molang). Its official ESM distribution and license are vendored in `src/vendor/molang/`. Installed builds and browser preview use the same pinned version without a CDN or bundler.

- `src/common/molang/runtime.js`: independent environments, query registration, variables, cached expressions, and diagnostics; no animation, DOM, or editor-state dependency.
- `ast.js`: structure, write-access, and execution-budget guards.
- `builtins.js`: upstream math adaptations for dice rolls, random integers, and angle interpolation, leaving the third-party file unchanged.
- `source.js`: coordinate-sign conversion that negates a program's return values rather than wrapping statements in arithmetic parentheses; compatibility with older sign wrappers.
- `src/animation/pose-sampler.js`: animation-time queries and cached group poses.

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

Variables is an independent dock card, stacked with Scene Hierarchy by default and detachable. Each entry has a field, display name, description, and numeric value. Entries can be added or removed, are saved with the project, and support undo/redo. Fields accept `query.custom_speed`, `variable.move_turn`, `context.strength`, or `q`/`v`/`c` aliases; an unqualified name uses `variable`. Names and descriptions are labels; expressions refer to the field.

These values feed editor previews, the read-only result, completion, and warnings for all animations. Query/context inputs are read-only; variable values initialize preview state and reset when seeking or changing projects. Duplicate checks recognize aliases. Built-in clock fields and query functions cannot be overridden. Entries are retained in `.cbmodel`, not native animation JSON, and do not replace the game's data providers.

Move, scale, and rotate in Frame Properties each have their own expand control: one title row followed by full-width X, Y, and Z rows. The upper fields stay on one line; long Molang expressions have a horizontal scrollbar and support Shift+wheel scrolling. Numeric fields retain their existing wheel adjustment.

Selecting a field opens a linked editor in the space below; either editor can update the same property. Single-line Molang is initially displayed with statement line breaks and indentation below, while existing multiline source keeps its layout. Selecting or viewing a field does not rewrite a keyframe. A lighter read-only first row shows the current frame's evaluated value using the animation sampling cache, without repeating variable assignments; this row is hidden for numeric values. Enter continues indentation, Tab indents, and Shift+Tab outdents.

Queries, variables, functions, numbers, and operators use different syntax colors. Suggestions appear at the text caret, accounting for indentation, wrapping, and scrolling; use Up/Down to choose, Tab to insert, and Esc to dismiss. Edits update the preview, preserve the original source, and group a continuous text edit into one undo step.

Expressions are evaluated in position, rotation, scale, and pre/post values with linear or Catmull-Rom sampling. Native `blend_weight` affects pose blending; `anim_time_update` controls playback advancement.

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

Original expressions remain in project data and native metadata. Preview values are never written over keys, recorded in history, or baked into exports. Sound/particle and timeline event dispatch, delays, entity-relative rotation, animation controllers, and in-game wiring are not implemented. This is not a complete Minecraft runtime.

## Updating and validation

See the [vendor README](../src/vendor/molang/README.md) for reproduction and checksum details. The import script accepts only the pinned official archive and copies its ESM build and license.

```sh
npm run test:molang
npm run test:animation
npm run check
```

Coverage includes math/angle units, aliases, queries, variable scopes, null coalescing, cache isolation, failure fallback and loop budgets, plus animation timing, interpolation, weights, uniform randomness, playback, source preservation, and file roundtrips.
