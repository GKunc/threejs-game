import { Isles } from '../solo/isles';
import { Vale } from '../vale/land';
import { pack } from './crate';
import { knowFaces } from './heads';
import { makePiece } from './human';
import { IslesView } from './isles';
import { detail } from './sdf';
import { once, wholeShelf } from './shelf';
import { streetsOf } from './town/build';
import { type Beastly, bodyOf } from './vale/creature';
import { groundShapes } from './vale/ground';
import { engraving } from './vale/plan';
import { richShapes } from './vale/trees';
import { cragShapes } from './vale/undergrowth';
import { woodShapes } from './vale/woods';
import { yardOf } from './vale/works';
import type { Delivery, Order } from './workshop';

/*
 * The other end of the workshop: makes whatever it's asked for, and sends back everything new on its own shelf.
 */

const land = () => once('land', () => new Vale());
const RECIPES: Record<string, () => unknown> = {
  land, ground: () => groundShapes(land()), works: () => yardOf(land()), trees: woodShapes, 'rich trees': richShapes, town: streetsOf, crags: () => cragShapes(land()), engraving: () => engraving(land()),
  // Everything there that takes long goes on the shelf by a name of its own. The rest is thrown away again.
  isles: () => once('isles', () => { new IslesView(new Isles()); return true; }),
};
function make(name: string) {
  if (RECIPES[name]) RECIPES[name]();
  else if (name.startsWith('beast ')) bodyOf(name.slice(6) as Beastly);
  else makePiece(name);
}

const send = (d: Delivery, transfer: ArrayBuffer[] = []) => postMessage(d, { transfer });
const sent = new Set<string>();
addEventListener('message', ({ data }: MessageEvent<Order>) => {
  if ('faces' in data) {
    knowFaces(data.faces);
    detail.coarseness = data.coarseness;
    return send({});
  }
  const { name } = data;
  let failed: string | undefined;
  try { make(name); } catch (e) { failed = String(e); }
  const { crate, transfer } = pack([...wholeShelf()].filter(([key]) => !sent.has(key)));
  for (const [key] of wholeShelf()) sent.add(key);
  send({ name, crate, failed }, transfer);
});
