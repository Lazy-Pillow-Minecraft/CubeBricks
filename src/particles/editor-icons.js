// Small line symbols for the setup controls. These contain no sprite textures.
const paths = {
  sphere: '<circle cx="16" cy="16" r="11"/><ellipse cx="16" cy="16" rx="4" ry="11"/><path d="M5 16h22"/>',
  rain: '<path d="M8 18a6 6 0 0 1 0-12 8 8 0 0 1 15 1 5 5 0 0 1 1 10M10 20v7m6-9v9m6-7v7"/>',
  ring: '<ellipse cx="16" cy="16" rx="12" ry="9"/><ellipse cx="16" cy="16" rx="4" ry="3"/>',
  inward:
    '<circle cx="16" cy="16" r="2"/><path d="M4 4l7 7M7 11h4V7m17-3-7 7m0-4v4h4M4 28l7-7m-4 0h4v4m17 3-7-7m0 4v-4h4"/>',
  instant: '<circle cx="15" cy="18" r="10"/><path d="m22 10 4-4m-3-2 5 5M10 8l-2-4"/>',
  steady: '<circle cx="16" cy="18" r="10"/><path d="M16 3h5M16 3v5m0 10 5-5"/>',
  none: '<circle cx="16" cy="16" r="11"/><path d="M8 24 24 8"/>',
  solid: '<path d="m16 3 12 7v13l-12 7L4 23V10l12-7Zm0 14v13M4 10l12 7 12-7"/>',
  smoke: '<path d="M7 24a6 6 0 1 1 0-12 8 8 0 0 1 15-3 7 7 0 0 1 2 15H7Z"/>',
  ball: '<circle cx="16" cy="16" r="11"/><path d="M6 11c9 1 14 6 16 14M12 6c-1 10 3 17 12 19M6 23c6-2 12-8 17-16"/>',
  paper: '<path d="M10 4h14v21a4 4 0 0 0 4-4H13a4 4 0 0 1-4 7 4 4 0 0 1-4-4V7a3 3 0 0 1 5 0v17"/>'
};

export function particleChoiceIcon(kind) {
  return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || paths.none}</svg>`;
}
