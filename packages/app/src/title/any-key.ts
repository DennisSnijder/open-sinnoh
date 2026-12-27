/** The keys that type nothing and still are "any key". */
const PLAIN_KEYS = ['Enter', 'Escape', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

/** Whether a key goes on at PRESS START: any that types or moves, alone. Not the browser's and the system's: Tab, the F keys, media keys, modifiers and shortcuts. */
export const startsTitle = (e: Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>): boolean =>
  !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && ([...e.key].length === 1 || PLAIN_KEYS.includes(e.key));
