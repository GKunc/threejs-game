/** Remembers things between visits. Some browsers and embedded pages forbid that, so it falls back to this visit only. */
const visit = new Map<string, string>();

export const store = {
  /** False once the browser has refused to keep something. */
  lasting: true,
  get(key: string): string | null {
    try { return localStorage.getItem(key); } catch { store.lasting = false; }
    return visit.get(key) ?? null;
  },
  set(key: string, value: string) {
    visit.set(key, value);
    try { localStorage.setItem(key, value); } catch { store.lasting = false; }
  },
};
