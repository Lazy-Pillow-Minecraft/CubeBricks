export const englishScenarios = [
  {
    label: 'Repeated parts', question: 'Build one side, then keep refining the whole structure.',
    bb: ['Create cubes and groups, and set their pivots.', 'Use duplication, flipping or mirror modeling to organize the symmetric parts.', 'Continue editing with the chosen tools to finish the geometry.'],
    cb: ['Build one source structure and put it in a group.', 'Add XYZ, radial or mandala modifiers. Use their anchors to control the distribution.', 'Keep editing the source. Preserve the generated relationship until you need to bake it.'],
    focus: 'In CB, the repetition relationship is saved in the project. Stack modifiers or move the symmetry center before deciding when to bake the result.',
    image: '/screenshots/modifier-moved.png', alt: 'Generated geometry follows the modifier anchor as it moves',
    link: '/guide/modifiers', action: 'Try the illustrated guide (中文)'
  },
  {
    label: 'UV revisions', question: 'The UV layout changed. How do existing textures follow it?',
    bb: ['Select faces or UV islands in the UV panel.', 'Adjust the layout and check how the texture maps to the model.', 'Pixel migration depends on the specific operation and plugins in use.'],
    cb: ['Run a batch UV rearrangement, such as generating a new texture template.', 'The project saves the old-to-new mapping as .cbuv and marks the history entry.', 'Load the mapping and texture sets into the toolbox, compare layouts, then remap them in batches.'],
    focus: 'CB saves a UV revision as a reusable mapping file. Multiple existing textures can use the same record without describing the mapping again for each image.',
    image: '/screenshots/uv-remap.png', alt: 'Old and new UV layouts in the batch remapping tool',
    link: '/reference/uv-remap', action: 'Read the .cbuv guide (中文)'
  },
  {
    label: 'Animation transitions', question: 'The poses are set. Now tune the motion between them.',
    bb: ['Select keyframes on a bone channel.', 'Set interpolation, or edit motion in the Graph Editor and expression fields.', 'Export animation for the project format.'],
    cb: ['Create position, scale or rotation keys for a group.', 'Select the line between two keys to edit that transition separately.', 'Choose built-in easing, a function, Bézier handles or a control-point curve, then check the target export.'],
    focus: 'Keys store poses; connecting lines store transitions. For Bedrock curves, compare the colored source curve with the gray approximation, or preview the actual exported Molang.',
    image: '/screenshots/curve-bezier.png', alt: 'Bézier transition handles and Fourier approximation settings',
    link: '/guide/curves', action: 'Explore transitions and curves (中文)'
  }
]
