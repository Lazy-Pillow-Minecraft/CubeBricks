const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
export const mobileEnabled = Boolean(globalThis.CubeBricksAndroid || query?.get('mobile') === '1');
const orientation = mobileEnabled ? matchMedia('(orientation: portrait)') : null;

export function mobileOrientation() {
  const native = globalThis.CubeBricksAndroid?.orientation();
  return native === 'portrait' || native === 'landscape' ? native : orientation?.matches ? 'portrait' : 'landscape';
}

export function mobileDockProfile() {
  return mobileEnabled ? `mobile-${mobileOrientation()}` : '';
}

if (mobileEnabled) {
  // Prevent WebView from magnifying the entire editor when a field gets focus.
  document.querySelector('meta[name="viewport"]').content =
    'width=device-width, initial-scale=0.625, minimum-scale=0.625, maximum-scale=0.625';
  document.documentElement.dataset.mobile = mobileOrientation();
  window.addEventListener('error', (event) => {
    if (event.error?.message !== 'WebGL is unavailable.') return;
    const cover = document.getElementById('startupCover');
    if (!cover) return;
    cover.setAttribute('aria-hidden', 'false');
    cover.setAttribute('role', 'alert');
    cover.classList.add('mobile-webgl-error');
    cover.textContent = '無法啟動 3D 視圖。請更新 Android System WebView，或確認測試裝置已開啟 GPU 加速。';
  });
}
