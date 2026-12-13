# CubeBricks 0.2.5-beta release notes

[简体中文](RELEASE_0.2.5-beta.md) · [Back to README](../README.md)

Released December 13, 2026. Installer: `CubeBricks-v0.2.5-beta-win-x64-setup.exe`. These notes cover changes since 0.2.4 Beta, including intervening hotfixes.

## Modeling and batch conversion

- Added an inverted-shell outline modifier for cubes, procedural shapes and groups. It previews adjustable thickness, trims overlapping faces and packs compatible surfaces into cubes with unused faces hidden. Diagonal cuts are approximated with rectangles.
- Polygonal prisms, dodecahedra and soccer balls now default to Z-fighting correction. They support zero-thickness surfaces, shape-level snapping vertices and texture templates that distinguish outer edges from joins. Assigning a texture preserves subdivision edits and UVs.
- The home toolbox can batch-convert `.cbmodel` and `.bbmodel` files. BBModel export bakes procedural geometry and modifiers.
- Right-click project cards to edit properties, duplicate projects or convert their formats. Format conversion defaults to a new copy.

## Textures, painting and particles

- Standalone texture projects support 3×3 tiling, rotated seamless previews, painting across tile boundaries, directional symmetry and scaled preview export. Their three fill modes are saved separately from model painting.
- Symmetry Smear reapplies existing pixels through paint symmetry, with options for all layers and transparent pixels. Hold E to erase temporarily or use Shift+E to toggle erasing.
- Double-tap blank viewport space with a pen, then drag to orbit. Hold Space and drag with the pen to pan. Unrelated contacts and accidental hold menus no longer interrupt a pen's gizmo drag.
- Added a Bedrock particle project with JSON import, emitter and particle editing, and playback controls.

## Animation and project reliability

- Fixed reversed motion, keyframe endpoint errors and Molang parsing differences in some Blockbench and GeckoLib animation exports. Supported GeckoLib transitions keep native easing, and other transitions can use Molang with interpolation compensation.
- Fixed missing elements in some BBModel exports and swapped UV dimensions when regenerating texture templates for rotated faces.
- Improved live group gizmos, numeric input focus, texture edges and mipmapped display. With Blockbench controls enabled, dragging blank space in paint mode orbits the view.
- Opening a model file from the system reuses the existing window and adds a project tab. Reworked history snapshot saving, recovery and resource cleanup.

## Android development preview

- Added an Android subproject that shares the desktop editor core. It supports separate portrait and landscape docking layouts, touch transforms, viewport gestures, two-finger undo, three-finger redo and saving to an authorized project folder.
- This release ships a Windows x64 installer. See the [Android subproject](../android/README.md) for source build instructions.
