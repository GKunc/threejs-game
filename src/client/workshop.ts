import { unpack, type Crate } from './crate';
import { PACKED } from './faces';
import { knowFaces } from './heads';
import { onShelf, putOnShelf, takeOrders } from './shelf';
import { detail } from './sdf';
import { TAME } from './vale/creature';

/*
 * Making a country, and everybody in it, takes a second or two of solid work. It's done on other threads, so that the game can go
 * on meanwhile. What they make goes on the shelf. If there are no other threads to be had, everybody makes their own things as
 * they need them, which is slower, but looks the same.
 */

/** The first message says what the thread has to know, and every other one what to make. */
export type Order = { faces: string; coarseness: number } | { name: string }
export interface Delivery { name?: string; crate?: Crate; failed?: string }

knowFaces(PACKED);

interface Bench { worker: Worker; queue: string[]; doing?: string; awake: boolean; rest?: ReturnType<typeof setTimeout> }

/** The land and what's built on it comes from the first bench, and whatever is alive from the second. */
const benches: Array<Bench | undefined> = [];
const several = (navigator.hardwareConcurrency ?? 1) > 2;
const benchFor = (name: string) => (several && !LAND.has(name) ? 1 : 0);
const LAND = new Set(['land', 'works', 'ground', 'crags', 'isles', 'town', 'engraving']);
export const VALLEY = ['land', 'works', 'ground', 'trees', ...TAME];
/** Only for the better pictures. */
export const LUSH = ['rich trees', 'crags'];

/** Names somebody has asked for, and who to tell. */
const asked = new Map<string, { done: Promise<void>; tell: () => void }>();
/** Names that didn't work out. They're made where they're needed instead. */
const refused = new Set<string>();
let shut = typeof Worker === 'undefined';
/** How long a thread may take to say it's there, and how long it stays with nothing to do. */
const PATIENCE = 15000;
const REST = 20000;

function shutUp(why: string) {
  if (shut) return;
  shut = true;
  console.warn(`Building everything on the main thread: ${why}`);
  for (const b of benches) b?.worker.terminate();
  benches.length = 0;
  for (const { tell } of asked.values()) tell();
  asked.clear();
}

function open(at: number): Bench {
  const worker = new Worker(new URL('./workshop.worker.ts', import.meta.url), { type: 'module', name: 'workshop' });
  worker.postMessage({ faces: PACKED, coarseness: detail.coarseness } satisfies Order);
  const bench: Bench = { worker, queue: [], awake: false };
  const late = setTimeout(() => shutUp('the workshop never opened'), PATIENCE);
  worker.onerror = (e) => { clearTimeout(late); shutUp(e.message || 'the workshop is broken'); };
  worker.onmessage = ({ data }: MessageEvent<Delivery>) => {
    clearTimeout(late);
    bench.awake = true;
    const { name, crate, failed } = data;
    if (crate) for (const [key, thing] of unpack(crate)) putOnShelf(key, thing);
    if (failed) console.warn(`Couldn't make ${name} ahead of time: ${failed}`);
    if (name) {
      if (!onShelf(name)) refused.add(name);
      bench.doing = undefined;
      asked.get(name)?.tell();
      asked.delete(name);
    }
    next(at);
  };
  benches[at] = bench;
  return bench;
}

/** One thing at a time, so that whatever is needed first can still go first. */
function next(at: number) {
  const bench = benches[at];
  if (!bench?.awake || bench.doing) return;
  clearTimeout(bench.rest);
  bench.doing = bench.queue.shift();
  if (bench.doing) bench.worker.postMessage({ name: bench.doing } satisfies Order);
  // Nobody at work holds on to a copy of everything they ever made.
  else bench.rest = setTimeout(() => { bench.worker.terminate(); benches[at] = undefined; }, REST);
}

/** Whether something is there, or being made on another thread, or about to be. `first` puts it at the front. */
function order(name: string, first = false): boolean {
  if (shut || refused.has(name)) return false;
  if (onShelf(name)) return true;
  const at = benchFor(name);
  try {
    const bench = benches[at] ?? open(at);
    if (!asked.has(name)) {
      let tell = () => {};
      asked.set(name, { done: new Promise<void>((go) => { tell = go; }), tell: () => tell() });
      bench.queue.push(name);
    }
    if (first && bench.queue.includes(name)) bench.queue.unshift(...bench.queue.splice(bench.queue.indexOf(name), 1));
    next(at);
  } catch (e) { shutUp(String(e)); }
  return !shut;
}

takeOrders(order);

/** Waits until all of these are on the shelf, or until it's plain that they won't be. `first` is for when somebody is waiting too. */
export async function ordered(names: string[], first = false) {
  for (const n of names) order(n, first);
  await Promise.all(names.map((n) => asked.get(n)?.done));
}
