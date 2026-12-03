// Standalone images start with a real editable layer, including images imported
// after project creation. Model textures retain their existing implicit base.
export function initializeImageLayer(asset, project) {
  if (project.formatId !== 'image' || asset.layers?.length) return asset;
  const uid = crypto.randomUUID();
  asset.layers = [
    { uid, name: '圖層 1', type: 'image', source: asset.source, visible: true, opacity: 100, blendMode: 'normal' }
  ];
  asset.activeLayerUid = uid;
  return asset;
}
