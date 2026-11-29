# Feature Overview

[Documentation](README.en.md) · [简体中文](FEATURES.md) · [README](../README.md) · [User guide](USER_GUIDE.en.md) · [Formats and recovery](FORMATS_AND_RECOVERY.en.md)

This page describes **0.2.4-beta** workflows and limits. CubeBricks remains in beta; version-to-version changes live in the [release history](RELEASES.md).

## Format support at a glance

| Project | Current workflow | Native files and animation |
| --- | --- | --- |
| Java Block/Item | Version-constrained modeling, per-face UVs and painting | Model JSON; no group animation |
| Bedrock Entity | Group hierarchy, modeling, painting and animation | Geometry/animation JSON; optional GeckoLib export |
| Bedrock Block | Range-constrained modeling and painting | Geometry JSON; no group animation |
| Java Modded Entity | Box UVs, integer Cube dimensions, group rotation and animation | Java model layers and animation source; animation JSON import |
| Minecraft Skin | Painting on entity templates | Original UVs, texture export; no geometry editing or group animation |
| Generic Model / standalone Image | Placeholder home entries | Complete workflows not available |

## Modeling and scene hierarchy

- Cube geometry is the foundation. The editor also supports groups, locators, nodes, 2D/3D Bezier curves, and procedural shapes including polygonal prisms, dodecahedra, and soccer-ball-like truncated icosahedra. Shapes can retain their parameters while storing overrides to generated cubes.
- The hierarchy supports multiselection, range selection, search, grouping, drag reordering, and quick navigation. Detailed rows expose visibility, locking, automatic UV, UV normalization, and export flags.
- Move, Scale, Rotate, Move Pivot, Vertex Snap, intersection display, Knife, and Face Select cover different geometry interactions. Move and Rotate can use local, parent, or global reference frames; moving a pivot compensates geometry placement.
- Cubes, groups, and Shapes can apply position and rotation independently as a new editing baseline. Their property fields return to zero without changing the visible model; Restore brings the applied values back to the fields. Exports use the composed final pose.
- UV editing is part of Edit mode by default but can be split into a separate mode. Optional Blockbench-style viewport controls use left-drag to orbit, right-drag to pan, and Shift + left-drag to box-select.
- Groups and individual elements can carry modifier stacks. The built-in symmetry modifier supports XYZ mirrors, radial copies, and mandala patterns; it can be stacked repeatedly, previewed, and baked one modifier at a time. `.bbmodel` export expands procedural results into compatible cubes and groups.
- Real-time operators are separate from modifiers. The current Paint Symmetry operator relates matching faces and checks corresponding UV edge lengths; it creates no additional scene elements.

## Viewport and workspace

- Perspective, orthographic, and dedicated six-direction axis views are available. Axis views are orthographic only; the camera supports pan, orbit, zoom, and eased focus.
- Wireframe, solid, textured, and normal display modes are available. Grid, gizmos, outlines, and model surfaces each use an appropriate rendering path.
- The main viewport supports reference images, a visual-only player reference, transparent-background model capture, and separate faded rendering for locked objects or modifier results.
- Model capture preview offers optional automatic cropping with a visible crop outline. Saving or copying uses the crop only while enabled; the full image remains available.
- Multiple projects can stay open as tabs. Dock panels on the left, right, and bottom can detach, snap back, merge into tabbed panels, collapse, and resize.
- Twelve themes support light/dark/system variants. Eleven bundled UI languages work offline and remember the manual choice. Styled selects scroll their selected labels only when they actually overflow.

## UVs, textures, and layers

- Batch UV rearrangements create `.cbuv` records with history diamonds and file-reveal actions. A separate home toolbox remaps multiple PNG groups, merges source textures, and repeats the last image of shorter input lists. See [UV remap tools](UV_REMAP.en.md).
- Export opens a format window for editable `.cbmodel`, interchange `.bbmodel`, and supported native JSON/Java. Java block models and Bedrock geometry support JSON round-trips. Modded entities export Java model layers; unchanged CubeBricks-generated files can be verified and reimported. Native export saves textures before the model and records relative paths/resource names in a companion index.
- Textures support independent Save and Save As. A right-side save icon marks new, copied, or edited unsaved content; untouched imports remain clean. Pixel checks run in the background and ignore PNG re-encoding differences.
- `.bbmodel` export bakes tiled and flipbook textures. Tiled faces share a periodic plane per source, reusing UV areas wherever their phases overlap. Single-texture formats merge every texture, use the least common multiple of animation frame counts and the mean FPS, and disable interpolation. Multi-texture formats retain separate images and animation settings. Box-only formats keep fixed box nets. Export baking leaves the source project intact.
- Cubes may use per-face or box UVs. In per-face mode, faces can independently choose a texture, rotate or mirror UVs, be culled, and have UV coordinates edited. Texture mode switches between Default and Tiled; Flipbook is a separate attribute available with either. Mode and layer-creation controls remain fixed while scrolling.
- UV fields show X/Y origin and width/height. In Tiled mode they specify offsets and the entire face's pixel extent, with the intact source texture repeating across it. These per-face parameters support batch editing and are separate from ordinary UVs. Large faces split only for rendering, with derived textures capped at 1024px. UV Preview auto-focus can switch to the face's assigned texture.
- Flipbook expands the layer editor with a frame list and connection space. Frames support adding, deleting, copying, reordering, and many-to-many links; right-click to disconnect. The top-right port connects the entire layer list, and overflowing ports snap to its right border. Frames remember child visibility and paint layers; left edges mark membership. The timeline has clickable frame ticks, FPS, and interpolation. Each texture plays independently, with playback changed only by its play/pause button. PNG import reads a sibling `.png.mcmeta` and converts the sheet into flat image layers and linked frames of the correct size. Disabling Flipbook restores global visibility and retains its settings without stretching the texture into a strip.
- Texture layers support image layers and groups, reordering, visibility, opacity, blend modes, tone mapping, and independent mask sources. Context menus offer Merge Down and Delete; merging applies the upper layer's blend result. Creation controls remain visible while scrolling, and deep group nesting exposes horizontal scrolling. A dedicated layer editor shows the full texture beside the selected layer.
- New textures can be generated as texture templates, solid-color templates, or blank images. Template generation uses the project's base snap resolution for UV allocation, assigns at least 1 px to nonzero edges, can cull zero-area faces, and offers box UVs, padding, power-of-two dimensions, or custom size multiples.
- **Preserve layer structure** is enabled by default for texture templates. It remaps each source layer's pixels into the newly assigned UVs while retaining groups, order, visibility, blend settings, and mask relationships. Multiple source textures become separate groups. Turning the option off uses the previous flattened-image workflow. Box UVs default to off where per-face UVs are allowed; formats that require box UVs still enforce that rule.
- **Do Not Share UVs** defaults to on and assigns each face its own region. Disabling it allows matching source/old-UV faces to reuse regions across cubes.
- The texture view supports face multiselection and UV movement or resizing. UV Preview shows selected content, face-direction coloring, and rotation/mirror markers.

## Painting and color

- Paint on a 2D texture or directly on 3D model faces with Brush, Shape Drawing, Fill, Gradient, Eyedropper, and Selection. Brushes support square or round tips, antialiasing, opacity, continuous cross-face strokes, and brush depth. Faces without an assigned texture do not silently acquire one.
- Hold `Ctrl` while painting in 3D to project virtual screen pixels onto visible faces. The virtual pixel height is configurable in Settings. Live previews update layer composites and the texture atlas in affected regions.
- Selections support rectangle, brush and lasso, with Shift adding and Ctrl subtracting. Floating pixels can move, scale, flip or rotate and commit on placement; 3D pixels remain on their original face even when handles extend beyond it. See the [user guide](USER_GUIDE.en.md).
- White outlines preview brush coverage. Shift connects the preceding endpoint, requiring the same face in 3D. Even-size symmetry, tiled seams and antialiasing use the corresponding coverage rules.
- Palettes support discrete colors, gradients, and 3D color-space curves. A single palette can be imported or exported as `.cbcmap`. The color picker offers square, circular, and triangular HSV interfaces.
- In Paint mode, the hierarchy still supports finding, selecting, focusing, and toggling visibility/lock state. Model geometry changes require Edit mode.

## Bone animation

- Animation-capable formats provide Animation Manager, Frame Properties, and a bottom keyframe timeline. Animation selects groups; move, rotation, and matrix scale write keys, while pivot edits still change the base model.
- A selected group expands position/scale/rotation tracks. Marquee/range selection, grouped key movement and Ctrl-proportional time scaling are available. Selection is independent of playback position; scrubbing pauses, while other edits retain playback.
- Playback can return to the start, hold the last frame, or loop. Fractional times and full rotation turns are retained, and editing FPS changes preserve seconds.
- Edit keys separately from transition segments. Keys offer incoming/outgoing values and Alt editing of the outgoing side; disabling differences retains its data. Segments support GeckoLib easings and function/Bézier/control-point curves, independent axes, splitting and copying.
- Bedrock Entity imports/exports `.animation.json`, with GeckoLib as a project export option. Java Modded Entity imports animation JSON and exports Java animation source. `.bbmodel` carries executable standard animation fields plus CB curve-editing metadata.
- Molang provides coloring, caret completion, multiline editing, variables and evaluated results, including `blend_weight` and `anim_time_update`. Bedrock drawn curves use configurable Fourier fitting; Java entities evaluate original curves and translate expressions to Java. See [Molang support](MOLANG.en.md).
- The animation toolbox mirrors selected keys to matching left/right groups. `.cbmodel` and history retain editable source data.
- Per-group mesh caches update matrices during playback and retain separate Edit-mode caches.

## Independent bones and particles

- Bone elements contain branching joint trees with position/rotation properties, branch creation/deletion, standard gizmos, axis snapping and perspective selection rings. Above/depth/below display modes are available; other geometry uses combined 65%-alpha rendering during bone editing.
- These bones do not yet bind to or drive geometry. Bone editing is not skinning or rig binding.
- Bedrock animation particle events use bundled or imported resources, locator attachment and common motion/facing rules. There is no separate particle manager. Sound, animation controllers and game entity integration remain unfinished. See [particle preview](PARTICLES.en.md).

## Projects and extension points

- `.cbmodel` saves model data, textures, and optional operation history. `.bbmodel` supports Blockbench interchange. The working directory keeps a recoverable operation journal; archive export can include or omit history.
- The radial history viewer shows all retained branches, with equal sectors for terminal nodes, hover details, state checkout, and separate node/branch deletion. History limits clear the oldest global sequence numbers; surviving detached branches use dashed links to a virtual center.
- History nodes support six geometric marks, custom colors, and name labels with fixed screen sizes. `R` focuses the selected point and `Shift+R` resets the view. History and UV Preview share a low-contrast checkerboard background.
- A registry defines model formats. Java Block/Item has three version-specific rotation rules, forced back-face culling, and element-coordinate bounds. Bedrock Block has a dynamic 30 px size constraint. Both show a complete boundary guide in the viewport. Modded Entity requires box UVs, integer cube dimensions, and group rotation rather than cube rotation.
- Bundled Skin templates preserve Java/Bedrock version variants and omit humanoid armor variants sharing player armor textures. Choose game textures or UV-preserving six-face templates with live model previews. The library is a bundled version snapshot, not a feed that automatically tracks new game releases.
- Java Block/Item has no Animation mode; its Display Settings page is currently a placeholder. Skin projects are paint-only.
- External [Shape packs](../SHAPE_PACKS.en.md) and [language/font packs](../RESOURCE_PACKS.en.md) load through the pack manager. External modifier or operator packs are not available yet.
