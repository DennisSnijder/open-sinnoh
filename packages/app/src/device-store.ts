/** This device's settings (localStorage), which a browser can refuse: private mode, blocked storage, a full quota. */

/** The stored text, or null: none stored, or storage is blocked. */
export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Stores the text; returns the error message when storage refuses. */
export function store(key: string, value: string): string | null {
  try {
    localStorage.setItem(key, value);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** Takes the text away; blocked storage has none either. */
export function forget(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing is stored.
  }
}
