export function glassInMacApp() {
  if ('__TAURI__' in window) document.documentElement.dataset.glass = '';
}
