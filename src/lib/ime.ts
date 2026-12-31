/**
 * True when a keydown belongs to an active IME composition (Chinese / Japanese
 * / Korean input).
 *
 * While composing, Enter confirms the candidate word — it must not also submit
 * a dialog, add a tag, or run the highlighted command. `isComposing` is the
 * standard signal; `keyCode === 229` covers IMEs that report the confirming
 * key after `isComposing` has already flipped back to false.
 */
export function isImeComposing(e: { nativeEvent: KeyboardEvent }): boolean {
  const native = e.nativeEvent;
  return Boolean(native.isComposing) || native.keyCode === 229;
}
