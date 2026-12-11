/** Block long-press selection and callouts on H5 surfaces in every display mode. */
export function setupNativeMenuGuard(): () => void {
  if (typeof document === 'undefined') return () => {}

  const preventNativeMenu = (event: Event): void => {
    const target = event.target
    const element = target instanceof Element
      ? target
      : target instanceof Node ? target.parentElement : null

    // Keep editing and explicit share-image saving available.
    if (element?.closest(
      'input, textarea, [contenteditable="true"], [contenteditable=""], ' +
      '[contenteditable="plaintext-only"], [data-allow-native-menu="true"]',
    )) return

    if (event.cancelable) event.preventDefault()
  }

  // iOS selection callouts can start without a contextmenu event. Capture both
  // on document so blank body/html areas and full-screen table roots are covered.
  const options = { capture: true, passive: false }
  document.addEventListener('contextmenu', preventNativeMenu, options)
  document.addEventListener('selectstart', preventNativeMenu, options)

  return () => {
    document.removeEventListener('contextmenu', preventNativeMenu, options)
    document.removeEventListener('selectstart', preventNativeMenu, options)
  }
}
