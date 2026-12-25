/*
 * Shapes that take a while to make, by name. Another thread can make them ahead of time and put them here (see workshop.ts).
 * Whatever isn't here yet when somebody needs it is made on the spot, and comes out just the same.
 */

const shelf = new Map<string, unknown>();

/** What goes by this name. It's made the first time anybody asks. */
export function once<T>(name: string, make: () => T): T {
  if (!shelf.has(name)) shelf.set(name, make());
  return shelf.get(name) as T;
}
export const onShelf = (name: string) => shelf.has(name);
export const fromShelf = <T>(name: string) => shelf.get(name) as T | undefined;
/** The first of a name stays: somebody may be using it already. */
export const putOnShelf = (name: string, thing: unknown) => { if (!shelf.has(name)) shelf.set(name, thing); };
export const wholeShelf = () => shelf.entries();

let ask: (name: string, first: boolean) => boolean = () => false;
/** Asks another thread to make something. False if there's nobody to ask, and it has to be made here. `first` is for what can't wait. */
export const order = (name: string, first = false) => ask(name, first);
/** Who answers that. */
export const takeOrders = (by: typeof ask) => { ask = by; };
