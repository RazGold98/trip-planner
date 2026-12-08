/** What the combobox should do after a key press (ARIA combobox / listbox pattern). */
export type ComboboxKeyResult = {
  /** The highlighted option (-1 = none). */
  activeIndex: number;
  open: boolean;
  /** The option to pick now (Enter on a highlighted option). */
  pick?: number;
  /** true when the key was handled (the browser default, e.g. submitting the form, is stopped). */
  handled: boolean;
};

/**
 * Keyboard rules shared by the hotel and destination inputs:
 * ArrowDown / ArrowUp move (wrapping) and open the list, Enter picks the highlighted
 * option instead of submitting the form, Escape closes the list. Other keys: unchanged.
 */
export function comboboxKey(
  key: string,
  state: { count: number; activeIndex: number; open: boolean },
): ComboboxKeyResult {
  const { count, activeIndex, open } = state;
  const unchanged = { activeIndex, open, handled: false };
  switch (key) {
    case 'ArrowDown':
      if (count === 0) return unchanged;
      return { activeIndex: (activeIndex + 1) % count, open: true, handled: true };
    case 'ArrowUp':
      if (count === 0) return unchanged;
      return {
        activeIndex: activeIndex <= 0 ? count - 1 : activeIndex - 1,
        open: true,
        handled: true,
      };
    case 'Enter':
      if (open && activeIndex >= 0 && activeIndex < count) {
        return { activeIndex: -1, open: false, pick: activeIndex, handled: true };
      }
      return unchanged;
    case 'Escape':
      if (open) return { activeIndex: -1, open: false, handled: true };
      return unchanged;
    default:
      return unchanged;
  }
}
