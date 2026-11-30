---
title: About CubeBricks
description: The direction of CubeBricks, its use of AI-assisted development, current limits and feedback links.
---

# A Minecraft workspace in active development

CubeBricks aims to keep the parts you may want to change later inside the project: procedural parameters, modifier relationships, layer-to-frame connections, UV revision mappings, key poses and transitions.

The current Beta is released for Windows x64. CubeBricks and Blockbench are independent projects; BBModel is one way to exchange data between them.

## AI-assisted development

Development makes extensive use of AI-assisted programming, including implementation, refactoring, tests and debugging. Detailed interaction requirements and feedback from real projects guide iteration.

This does not mean every model or export case has been verified. Feature descriptions reflect the current implementation, screenshots come from the app, and unfinished areas are stated explicitly. Game behavior and complex export results still need checking in their target environment.

## Unfinished areas

- Generic mesh and standalone image projects do not yet have complete workflows.
- Independent bone trees are editable, but do not bind to or drive model geometry. The tutorials do not present them as IK or skinning support.
- Particle preview uses animation events, with no separate manager or complete game-world simulation.
- Sound playback, animation controllers, entity integration and parts of display settings remain unfinished.

There are no promised release dates for these areas.

## Feedback

Report the version, model format, reproduction steps and a small example in [GitHub Issues](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/issues). Page edit links are also available for documentation improvements.

[Source repository](https://github.com/Lazy-Pillow-Minecraft/CubeBricks) · [Contributing](https://github.com/Lazy-Pillow-Minecraft/CubeBricks/blob/master/CONTRIBUTING.md#english) · [Getting started](/en/guide/)
