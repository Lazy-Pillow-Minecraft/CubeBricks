---
title: Features and format support
description: Explore CubeBricks modifiers, layered painting, animation curves, UV remapping and Minecraft model formats.
---

# Keep the process editable

CubeBricks is a desktop workspace for Minecraft models, textures and group animation. The current release is **0.2.4 Beta for Windows x64**.

## Modeling

Build with cubes, groups, locators, procedural shapes and 2D/3D Bézier elements. XYZ symmetry, radial and mandala distribution, and element-copy modifiers preserve the relationship between the source and its generated geometry. Bake that relationship when you need real elements.

Minecraft format constraints participate in editing. Java block rotation rules depend on the selected version; Bedrock blocks use a constrained size range.

<Screenshot src="/screenshots/modifier-xyz.png" alt="A source structure with its XYZ symmetry modifier" />

## Painting and layers

Paint in the 2D texture view or directly on the model. Brushes, connected straight strokes, screen-space painting, transparent-pixel-aware color picking, symmetry and floating pixel transforms work with the current face and layer.

Organize textures with layer groups, masks and project palettes. Tiled face dimensions are stored separately from UV data. Flipbook frames connect to layers or groups, and texture sequences are baked for the target format at export.

<Screenshot src="/screenshots/flipbook-links.png" alt="Connections between layers and independent flipbook frames" />

## Animation

Group animation has position, matrix scale and rotation tracks. Keys support multi-selection, time scaling, separate incoming/outgoing values and mirrored copying between left/right groups.

Select the line between two keys to edit its transition independently. Choose built-in easing, a custom function, Bézier handles or a control-point curve. Bedrock drawn curves expose Fourier approximation and error controls; Java modded entity animation evaluates the source curves directly.

Molang fields include highlighting, caret-position completion, variables and current-frame evaluation.

<Screenshot src="/screenshots/curve-bezier.png" alt="Bézier handles, source curves and the gray Fourier approximation" />

## Project history and UV revisions

Batch UV rearrangements save an old-to-new `.cbuv` mapping and mark the corresponding history node. Use the toolbox to preview the layout change and migrate several texture sets with the same mapping.

Branching history is shown as a circular tree. `.cbmodel` preserves the editable project; `.bbmodel` is an exchange format.

## Minecraft skins

Choose a Java or Bedrock entity template, use a game texture variant or generate a template texture, and paint without changing the original UV layout. Templates are bundled snapshots, not a live feed of game updates.

## Supported formats

| Project | Native output | Group animation |
| --- | --- | --- |
| Java Blocks / Items | Model JSON and textures; version-specific rotation rules | No |
| Bedrock Entities | Geometry JSON and animation JSON; optional GeckoLib export | Yes |
| Bedrock Blocks | Geometry JSON and textures; constrained geometry size | No |
| Java Modded Entities | Java model layers and Java animation source; animation JSON import | Yes |
| Minecraft Skins | Texture output with the template UVs preserved | No |

Native JSON is offered only when the target model format supports it. Exported resources still need to be connected to the target game or mod.

## Current limits

Generic mesh projects, standalone image projects, Java block display settings, bone binding/skinning, sound playback, animation controllers and game entity integration are unfinished. Particle preview is currently attached to animation events and has no separate manager.

[Compare workflows](/en/workflow) · [Get started](/en/guide/) · [Download](/en/download)
