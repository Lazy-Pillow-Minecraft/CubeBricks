export const ANIMATION_CHANNELS = ['position', 'scale', 'rotation'];
export const restChannel = (channel) => (channel === 'scale' ? [1, 1, 1] : [0, 0, 0]);
