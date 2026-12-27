import { Trait } from '../shared/player';

/*
 * What a monk carries and wears. Each blade and robe is found or bought once and kept, on the isles and in the vale alike.
 */

export interface Hilt { id: string; name: string; text: string; /** Where to get it, for somebody who hasn't. */ from: string; hilt: number }
export const HILTS = [
  { id: 'novice', name: "Novice's blade", text: 'The one you came with. Good at everything.', from: '', hilt: 0 },
  { id: 'reed', name: 'Reed', text: 'Quicker cuts, a bit shorter and a bit weaker.', from: 'Edda Voss sells it, at the smithy in Sallowford.', hilt: 1 },
  { id: 'bell', name: 'Bellmetal', text: 'Slower cuts that do almost half as much damage again.', from: 'Edda Voss will make it, once there is iron in the smithy again.', hilt: 2 },
  { id: 'crook', name: "Orra's crook", text: 'Cuts reach farther and sweep wider, but do a little less.', from: 'Somebody in Sallowford has three verses that lead to it.', hilt: 3 },
] as const satisfies readonly Hilt[];
export type HiltId = (typeof HILTS)[number]['id'];

export interface Robe { id: string; name: string; text: string; from: string; hp?: number; pace?: number; might?: number; trait?: number }
export const ROBES = [
  { id: 'novice', name: "Novice's robe", text: 'Undyed wool, and a cape the wind has been at.', from: '' },
  { id: 'marsh', name: 'Marsh cloak', text: 'You run a little faster on foot.', from: 'A pedlar on the roads of the vale sells it.', pace: 1.09 },
  { id: 'ferry', name: 'Ferry coat', text: '25 more health.', from: 'Nan Tallow has one put by for whoever carries her letters.', hp: 25 },
  { id: 'pilgrim', name: "Pilgrim's mantle", text: 'Focus comes back a third faster.', from: 'It was left at Saint Orra in the Wood, for whoever looks properly.', trait: Trait.Calm },
  { id: 'ember', name: 'Ember robe', text: 'You do 10% more damage.', from: 'For whoever finishes what the reeve of Sallowford has on her list.', might: 1.1 },
] as const satisfies readonly Robe[];
export type RobeId = (typeof ROBES)[number]['id'];

export interface Outfit { blade: HiltId; robe: RobeId }
export const robeOf = (id: string): Robe => ROBES.find((r) => r.id === id) ?? ROBES[0];
export const hiltOf = (id: string): Hilt => HILTS.find((h) => h.id === id) ?? HILTS[0];
