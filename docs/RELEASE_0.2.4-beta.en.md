# CubeBricks 0.2.4-beta release notes

[简体中文](RELEASE_0.2.4-beta.md) · [Back to README](../README.md)

Release date: November 30, 2026. Installer: `CubeBricks-v0.2.4-beta-win-x64-setup.exe`.

## November 30 rebuild

- Fixed repeated format solving during transform drags in nested Java symmetry stacks. Each evaluation shares adapted modifiers, source cubes and stack results; bounds checks deduplicate identical transforms. Regression cases cover up to eight nested layers.
- Bounds and rotation checks use the same signed geometry as baking without creating full model objects, UUIDs, UV faces or editing metadata. Repeated rotation decompositions use a bounded cache.
- The fixed Java limit guide no longer validates the entire project on every redraw. Painting symmetry anchors leave model geometry intact; modelling anchors reuse their unchanged input for the duration of a drag and adapt the selected modifier only.
- Drags reconnect to live anchor objects after a format rollback restores snapshots.
- Restored intrinsic widths, labels and arrows in auto-sized pickers while preserving fixed-width controls and scrolling overflow. Tests cover the actual painting symmetry panel and multiple themes, appearances and interface scales.
- Expanded the tutorial website into a product site with features, a Blockbench workflow comparison, downloads, checksums, release notes and project information.

The complete comparison with the previous beta follows.

Compared with the **original 0.2.3-beta released on November 21**, including intervening hotfixes and subsequent development. Users of the November 26 hotfix should focus on animation curves, key operations, bones and particles, Java/BBModel animation exchange, and the new languages.

## Animation transitions and custom curves

- Transitions are editable objects between keys, independent of key values, Molang and incoming/outgoing data. GeckoLib easings, splines, steps and hold-until-next-key are supported, with separate in/out/in-out icon controls.
- Bedrock Entity creation and project options share a GeckoLib export switch. It changes export behavior without changing editing controls; animation import reads the corresponding easing data.
- Bedrock export without GeckoLib can translate otherwise unsupported easings into Molang, compensating interpolation separately on each side of a key. Incoming and outgoing transitions may differ.
- A project-persisted toggle previews actual exported Molang instead of the built-in curve. Changing it does not create a history entry.
- The property panel displays the curve. Nonlinear timeline segments show an easing icon and badge, or a small wave when space is limited. Linear segments stay straight. Collapsed tracks retain their through-line while hiding transitions and their hit areas; dragging keys updates segments immediately.
- Custom curves offer function, Bézier and control-point editors, with shared or independent axes and retained settings when switching between them.
- Functions support `x`, endpoint normalization, closed functions, and shared/per-axis extrema offsets. Offsets are relative to the motion value, preserve the function’s sign, and handle endpoint floating-point errors.
- Bézier and control-point curves offer Fourier order, error, sample and smoothing controls. Colored lines show the original, gray lines show the fit. Bedrock preview uses fitted Molang without enabling Molang preview for unrelated curves.
- Adjacent Bézier handles can share direction while retaining independent lengths. Both segments must use the same shared-axis state. Endpoints show symmetry and the opposite handle direction; Ctrl-drag snaps to reference directions.
- Add control points directly on a curve. Overlapping curves cycle in XYZ order on click; dragging creates and moves a new point. Reset, read-only Molang, horizontal scrolling and formula expansion are available.
- Inserting a key splits its transition first. Exactly representable pieces keep native easing; others become editable functions. Shift inserts default transforms with the same preservation rules. Unsliced splines remain splines.

## Timeline and key operations

- Selecting a group expands independent position, scale and rotation tracks; selecting a key selects its group. Added centered eased focus, expansion/collapse animation, alternating theme-tinted rows and separate selection highlights.
- Expand All is a global persistent setting. A collapsed key prioritizes the current tool’s channel; multiselection includes all channels at that position. Properties show the selected channel only and do not combine multiple selected keys.
- Scrub only in the ruler; left-drag below it selects keys. Shift adds, Ctrl removes, and Shift-click supports row/column ranges. Middle-drag directly pans the canvas; the checkerboard moves at 0.75 speed.
- Move selected keys together while preserving spacing, or Ctrl-drag a non-earliest key to scale time relative to the earliest. Changes preview during dragging and commit on release; later keys win at overlapping positions.
- Animation cards and keys have context menus and Ctrl+C/X/V/D. Single-group copies can target the selected group; multi-group copies match names. The earliest pasted key aligns with the playhead and extends the end frame as needed.
- Copy one transition independently and paste to multiple segments. Alt restricts marquee and Shift/Ctrl selection to transitions. Copying transitions with both endpoint keys remains supported.
- Animation cards cycle through return-to-start, hold-last-frame and loop using their trailing button. Scrubbing pauses playback; other edits preserve playback, and nonlooping clips still finish naturally.
- New names use `animation.project_name.animation_number`, with offline transliteration or `untitled` fallback.
- Added incoming/outgoing key differences. Viewport edits target the incoming side by default; Alt at drag start targets outgoing and enables differences on an ordinary key. Preview follows the side being edited.
- Disabling differences caches outgoing data for re-enabling. Cached data survives project saves, copies and mirrors but does not affect playback or native export while disabled. Drag-created keys split the existing transition before applying the drag offset.
- The animation toolbox can mirror selected keys to matching left/right groups, reflecting X position and Y/Z rotation while handling expressions, custom curves and transitions between selected endpoints. The operation is undoable.

## Molang and variables

- Expressions now execute in preview, including time, frame interval, interpolation progress, animation weight and time advancement. Per-frame result reuse avoids repeated variable accumulation and unstable random results.
- Added syntax colors, caret-position completion, Up/Down selection, Tab insertion, indentation and wrapping selected text in brackets. Original fields remain single-line; a larger editor supports long expressions and shows the current evaluated result.
- Variables include `variable`, `temp`, `query` and `context`, with name, field, description and value. Writable fields accept expressions; read-only query values are local test inputs, excluded from native animation JSON export.
- Animation import collects custom fields while excluding defined official fields. Variables support persistent collapse, compact current values and description tooltips; the card appears only in applicable animation modes.
- Repeated-number extraction uses a configurable length threshold, initially more than five characters. Generated variables use `num_number`, references use `v.`, and new entries start collapsed.
- Warnings beside animation names collect syntax, missing-field and resource issues, including unselected clips. Added translated diagnostics and corrected animation/variable SVG rendering.

## Java and BBModel animation exchange

- Java Modded Entity retains JSON animation import and Molang functions/keys. Bézier, control-point and analytic sliced curves evaluate directly; irrelevant fitting controls and the variables card are hidden.
- Export animations as Java source. Molang is translated through its syntax tree; generated environment and pose interfaces connect external queries and model transforms. Unsupported syntax blocks export explicitly.
- Fixed `.bbmodel` animation translation. Standard executable keyframes, incoming/outgoing values and interpolation formulas are exported alongside CB’s editable curve metadata; exported motion does not depend on private metadata.
- Corrected rotation signs and curve exchange across legacy and newer BBModel axis conventions.

## Independent bones and particle preview

- Added Bone elements containing branching joint trees. Select them in the outliner, enter editing to select joints, add branches, delete nodes and use the standard move/plane/rotation gizmos.
- Joint position and rotation properties affect downstream branches. New joints support world, parent-group and local axis snapping.
- Added node counts, selection highlights, outlines and perspective rings with fixed screen spacing. Bones retain shading and offer styled above/depth-tested/below display modes.
- Bone editing displays other geometry as a combined 65%-alpha layer. Fixed overlapping transparency, occlusion and intermittent visibility. Double-click empty space to finish.
- Bedrock animation particle events use bundled resources or imported definitions/textures, locator attachment, common emitter shapes, motion, facing, color and blending.
- Particles support playback, pause, seeking and loop reconstruction, reuse the common Molang environment, and stay separate from model selection and mesh export.

## UV, painting, history and rendering

- Bulk UV rearrangements and template generation create `.cbuv` records in the project. History diamonds locate the corresponding files; `.cbmodel` carries the records.
- The home toolbox offers batch texture remapping with `.cbuv`/PNG drops, multiple source groups, positional pairing, last-image repetition for shorter lists and colored before/after UV comparisons. Background inverse sampling handles rotation, mirroring and tiling without overwriting source images.
- Brush coverage uses white pixel outlines. Shift can connect the previous stroke endpoint, evaluating brush shape and antialiasing over the entire line. Fixed even-size symmetry, missing first previews and giant white artifacts at certain angles.
- Briefly suppress Shift-wheel size changes after Shift-middle panning. Numeric/select wheel input requires 0.2 seconds of uninterrupted hover; successive scrolling does not reset it.
- Positive inflation now shrinks negative-size axes individually, consistently across preview, modifiers, baking and export.
- Fixed thin grid and selection lines under Mipmap rendering while preserving depth and normal screen-space width.
- Further separated and reused animation sampling, curves, matrices, mesh batches and undo caches to reduce evaluation, geometry rebuilding and UI work.
- History requests have timeouts, progress renewal and worker-exit recovery. Replacement waits for the old worker to exit, preventing concurrent stale writes/retries. Fingerprinting runs in the background.
- Fixed missing project covers, empty captures replacing covers, and rotation handles exceeding their gray ring. The gray ring follows perspective and gizmos stay undistorted by animated scale.
- Edit/Paint/Animate modes are remembered independently during each project’s current session; reopening uses its format default. Improved skin checkerboard theming, icons, buttons and dock visibility.

## Interface and offline languages

- Styled dropdowns globally, including dynamically created controls and dialogs. Only overflowing selected labels scroll back and forth, without widening controls. Fixed vertical cropping in settings.
- Added Japanese, Korean, Spanish, Brazilian Portuguese, French, German, Russian and Italian, each covering 1,793 UI messages. Translations are locally authored and bundled for offline use.
- Added system-language matching, persisted manual choice, dynamic messages and native file-dialog localization. Language names remain in their own language; external packs can override bundled translations.
- Fixed UI extraction dropping existing IDs after literal text was replaced with translation-key references.

## Current boundaries

- Bone elements do not yet bind to or drive model geometry; modifier attachment is not available.
- Particles are accessed through animation events, without a separate management UI. Ordinary preview has no Minecraft terrain/world/equipment environment; some queries need test values and dynamic item/block atlases use approximate previews.
- Sound events, animation controllers and game entity integration remain unfinished. Particle visuals are not claimed to match the game engine frame for frame.
- Bedrock Bézier/control-point Fourier output depends on fitting settings; Java uses the original curves. Generated Java animations still need integration with the target mod’s model interfaces.

## Short upload note

0.2.4-beta improves GeckoLib easing, Molang and three custom-curve editors; adds incoming/outgoing key values, mirrored key copying and Java animation source export; fixes BBModel animation exchange; introduces independent bone editing, animation particle preview and `.cbuv` batch remapping. It improves timeline, sampling, history and brush previews, fixes signed inflation and Mipmap lines, styles dropdowns and adds eight offline UI languages. Bone binding, sound events and animation controllers remain in development.
