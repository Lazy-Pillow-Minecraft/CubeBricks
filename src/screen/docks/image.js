import { inspectorDock } from './inspector.js';

// Independent panel IDs keep image layouts from moving the model's cards.
export const imageDocks = [
  {
    id: 'imagePicker',
    index: 12,
    defaultOrder: 0,
    defaultSize: { width: 304, height: 340 },
    heightSnap: { ...inspectorDock.heightSnap, modes: ['image'] }
  },
  { id: 'imageLayers', index: 13, defaultOrder: 1, defaultSize: { width: 304, height: 380 } },
  {
    id: 'imagePalette',
    index: 14,
    defaultOrder: 2,
    defaultStackWith: 'imageLayers',
    defaultSize: { width: 304, height: 380 }
  },
  {
    id: 'imageTextures',
    index: 15,
    defaultOrder: 3,
    defaultStackWith: 'imageLayers',
    defaultSize: { width: 304, height: 380 }
  }
].map((panel) => ({
  modes: ['image'],
  widthGroup: 'image',
  defaultDock: 'right',
  defaultPosition: { x: 920, y: 104 },
  defaultCollapsed: false,
  ...panel
}));
