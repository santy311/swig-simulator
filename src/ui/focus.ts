/**
 * Give this to the `ref` of whatever comes after a button that is gone. It takes the focus that was
 * lost with the button, so that whoever uses keys goes on from there.
 */
export function takeFocus(element: HTMLElement | null): void {
  if (document.activeElement === document.body) element?.focus({ preventScroll: true });
}

/**
 * For the `onMouseDown` of a button that acts on what was typed. An address field closes when it is
 * left, and then the button would move away from under the mouse before it is clicked.
 */
export function keepFocus(event: { preventDefault: () => void }): void {
  event.preventDefault();
}

/** False while a blank is empty or makes no sense. Then that one has the focus. */
export function isTyped(area: Element | null): boolean {
  const blank = area?.querySelector<HTMLElement>('[aria-invalid="true"], :placeholder-shown');
  if (blank != null) {
    blank.focus();
    return false;
  }
  // An address counts once its field was left.
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
  return true;
}
