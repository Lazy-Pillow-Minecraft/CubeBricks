# CubeBricks 0.2.3-beta-hotfix-20261126 release notes

[简体中文](RELEASE_0.2.3-beta-hotfix-20261126.md) · [Back to README](../README.md)

Release date: November 26, 2026. Installer: `CubeBricks-v0.2.3-beta-hotfix-20261126-win-x64-setup.exe`.

The baseline is the **original 0.2.3-beta released on November 21, 2026**. These notes include every intervening hotfix and today's changes, rather than comparing only with the previous hotfix. Animation mode, the keyframe timeline, three loop types, and Bedrock animation JSON interchange were already in that beta.

## Molang preview and editing

- Animation Molang now executes in preview instead of only being preserved. Position, rotation, scale, `pre/post`, linear and Catmull-Rom sampling, `blend_weight`, and `anim_time_update` are supported.
- An offline runtime supplies animation time, lifetime, delta time, and keyframe interpolation queries. Rendering, handles, and properties share each frame's results so variables are not incremented repeatedly; random results remain stable within that frame.
- Position, scale, and rotation channels now expand with disclosure triangles. Expanded channels use a heading followed by separate X, Y, and Z rows. The original fields remain single-line, with horizontal scrolling and Shift + wheel support.
- Selecting a field opens a linked multiline editor below it. Molang statements are formatted with line breaks and indentation; Enter continues indentation, Tab indents, and Shift + Tab outdents. Existing multiline source keeps its formatting.
- Syntax highlighting and caret-positioned completion support Up/Down, Tab to insert, and Esc to dismiss. A shaded read-only row shows the current frame's evaluated result. Merely selecting or inspecting a field creates no history; a continuous text edit is one undo step.
- Fixed coordinate-sign conversion, scalar and random scale, and interchange of expressions containing assignments and returns. Source expressions remain intact instead of being replaced with preview values.

## Custom variables and diagnostics

- Added a Variables dock, initially stacked with Scene Hierarchy and independently detachable. Entries have a field, display name, description, and value, with add/remove, undo, and project persistence.
- Supports `query`, `variable`, `context`, and their `q/v/c` aliases. Unqualified names become variables. Bindings feed preview, result display, completion, and missing-data checks; built-in time queries cannot be overridden.
- Syntax and missing-query checks also cover inactive animations. Original-color warning icons beside animation list names expose details on hover without opening each animation.
- Removed the static preservation/default-value notices. Common Molang diagnostics now have Simplified Chinese, Traditional Chinese, and English translations, refreshed when the language changes; fields and source text remain unchanged.
- Replaced create/import/export animation and new-variable actions with SVGs. Only new variable receives an additional plus badge. Fixed the relative mask paths that prevented all four icons from rendering.

## Animation performance and editing stability

- Further batch cached group meshes to reduce draw calls while preserving translucent order. Playback updates matrices without repeatedly uploading vertices.
- Separated pose sampling, compiled sampling plans, matrices, mesh batches, and state restoration. Sequential playback uses sampling cursors, seeking uses binary lookup, and constant channels and compiled programs are reused.
- Timeline rows, keys, and rulers update within the visible range and reuse interface nodes. Unchanged properties are not rewritten every frame.
- Animation undo updates affected animation data while retaining unchanged tracks and geometry caches, reducing large-model copies and repeated work when switching back to Edit mode.
- Fixed drag-preview versus release differences at fractional frames and with animation weights. Only edited channels change; untouched axes retain their expressions.

## Brush previews, connected strokes, and symmetry

- Added a thicker white outline of the brush's pixel coverage, visible before the first stroke.
- Remember the previous stroke endpoint. Shift-starting another stroke connects a straight line when both 3D endpoints are on the same face; painting in the 2D texture view has no face requirement. Endpoints use pixel centers.
- Valid connections show the line and brush boundary before painting. Brush shape, opacity, and antialiasing are computed for the complete line rather than a series of separate dabs.
- Fixed asymmetric coverage from even-sized brushes.
- A short guard after Shift + middle-button panning prevents accidental Shift + wheel brush resizing without delaying panning itself.
- Fixed giant white preview polygons at particular angles and positions by clipping visible segments before generating fixed-screen-width outlines, while retaining normal occlusion.

## UV change records and batch remapping

- Batch UV rearrangements and texture-template generation create `.cbuv` mappings in the project's `uv_remaps/` folder. Records distinguish changed, added, removed, and preserved UVs.
- Corresponding history nodes receive diamond markers and a context action to reveal the record. Undo and history trimming do not delete these independent files; `.cbmodel` exports retain them with or without history.
- Added an Other category and Toolbox below the home screen's model list. The separate toolbox window currently provides batch UV remapping and needs no open model.
- Drag in `.cbuv` and PNG files. Merged records expose one input group per old texture. Inputs are paired by index, with shorter groups repeating their last image; entries can be appended, removed, and reordered.
- Added old/new UV wireframe comparisons. The old texture uses a red/yellow/blue/green corner gradient; new edges retain their original-location colors to reveal movement, rotation, and mirroring. New UVs use gray dashed edges.
- Background inverse nearest-neighbor sampling handles rotation, mirroring, and tiling, distinguishes logical UV size from physical resolution, and uses the highest input scale across sources. New regions remain transparent; outputs avoid overwriting existing files and leave original images unchanged.
- Template generation and history commit remain one complete operation, preventing project switches or partially saved layouts during asynchronous work. Unique record names prevent collisions after reopening archives with reset history numbering.

## History and recovery

- Background history requests now have inactivity deadlines extended by progress. Unresponsive workers, abnormal exits, and message failures release pending operations instead of leaving history windows or undo waiting indefinitely.
- Old workers are stopped and joined before replacement, preventing concurrent writes during retries. Late messages from an old worker cannot interfere with its replacement.
- Fixed cleanup after archive import, history loading, progress callback errors, failure, and cancellation.
- Moved history fingerprint calculation to a background client with timeout/failure fallback, reducing synchronous interface work.

## Interface and packaging

- Numeric fields and dropdowns require 0.2 seconds of continuous hover before wheel changes activate, reducing accidental edits while scrolling panels. Step buttons and dragging remain immediate.
- Added a separator between the animation list and its settings, and completed translations for home tool categories, pixel-selection actions, and new interfaces.
- Added `build-hotfix.bat` to build an installer from the current base version plus `hotfix-YYYYMMDD`. Added English and Chinese Molang and UV-remapping guides, with related workflow and architecture updates.

## Current limits

Molang preview is not a complete Minecraft runtime. Entity, world, and equipment data require custom preview bindings. Bindings are saved in `.cbmodel`, not native animation JSON. Sound/particle and timeline event dispatch, delay rules, entity-relative rotation, animation controllers, and in-game integration remain incomplete.

## Short upload note

0.2.3-beta-hotfix-20261126: Since 0.2.3-beta, adds live Molang preview, highlighting, caret completion, multiline editing, and project variables, plus automatic `.cbuv` records, history links, and multi-texture batch UV remapping. Improves animation sampling, mesh batching, timeline updates, and undo; fixes hanging history requests, even-sized brush symmetry, giant white previews, and animation/variable SVGs; adds Shift-connected strokes and hover protection for wheel edits.
