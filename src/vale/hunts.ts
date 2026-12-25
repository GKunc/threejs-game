import { LISTENERS, SHALLOWS, type Spot } from './places';
import type { Scene } from './tale';

/*
 * What there is to fight once the stories are over: five names on the reeve's list, and whatever the stones remember.
 */

/** Something you've met before, only more of it. */
export interface Strong { hp: number; might: number; name?: string; title?: string; size?: number; /** How far into its temper it starts. */ phase?: number }

export interface Hunt { id: string; name: string; at: Spot; note: string }
export const HUNTS: Hunt[] = [
  { id: 'hunt-twins', name: 'Ash and Clinker', at: [290, 86], note: 'Two old hounds in the hollow south of the East Road. They take turns.' },
  { id: 'hunt-slough', name: 'Old Slough', at: [-348, 112], note: 'In the west marsh, where the Reedwalker used to sleep. It is what the Reedwalker was hiding from.' },
  { id: 'hunt-kindling', name: 'Kindling', at: [318, 243], note: 'At Cinderfall, with a pack that follows it round for the warmth.' },
  { id: 'hunt-captain', name: 'The Captain of the Candour', at: [257, -269], note: 'At the wreck. The crew went quiet, so somebody has come outside to see why.' },
  { id: 'hunt-penance', name: 'Penance', at: [SHALLOWS.x, SHALLOWS.z], note: "In the shallows by the Drowned Chapel. Patience had a sister." },
];

/** The ones the stones can be asked for. */
export const ECHOES = { heron: 'Patience', boar: 'The Snuffer', saint: 'Vorrel', averil: 'Averil' } as const;
export type Echo = keyof typeof ECHOES;
export const isEcho = (id: string): id is Echo => id in ECHOES;
/** Each time they come back, there's a bit more of them. */
export const echoOf = (times: number): Strong => ({ hp: 0.9 + Math.min(times, 8) * 0.15, might: 1 + Math.min(times, 8) * 0.07, title: times ? 'The stones remember, and they are getting better at it.' : 'The stones remember.' });
export const echoCoin = (times: number) => Math.min(60, 20 + times * 10);
export const STONES: Record<string, Scene> = {
  stones: {
    say: ['You kneel in the two hollows and listen. All nine stones are on one note, and if you wait, the note turns into somebody.'],
    ask: [
      { text: 'Patience, in the shallows.', do: (t) => t.act('echo:heron') },
      { text: 'The Snuffer, on the south road.', do: (t) => t.act('echo:boar') },
      { text: 'Vorrel, getting up off her knees.', do: (t) => t.act('echo:saint') },
      { text: 'Averil, the way she was up here.', do: (t) => t.act('echo:averil') },
      { text: 'Get up.' },
    ],
  },
};
export const ECHO_GROUND = { x: LISTENERS.x, z: LISTENERS.z, r: 20 };
