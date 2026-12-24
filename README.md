# Star Monks

Laser-sword fights in the browser: a single-player path with skills to earn, and online duels for up to eight. Built with Three.js and hosted on Cloudflare's free plan.

![The Star Monks menu in front of the abbey: a stained-glass floor under broken arches, with ships and floating isles beyond](docs/screenshot.jpg)

*Star Monks is a working title. The setting, names and art are original.*

## Play it on your computer

```sh
npm install
npm run dev      # http://localhost:8787
```

This runs the same Cloudflare runtime as the live site, so online rooms work locally too. Open two tabs to play against yourself.

## Put it online for free

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), open **Workers & Pages** and choose **Create application**.
2. Pick **GitHub** and select this repository.
3. Keep the name `star-monks`; it has to match `wrangler.jsonc`. Set the production branch to `master`.
4. Leave the build command empty and the deploy command as `npx wrangler deploy`. Save and deploy.

The game appears at `https://star-monks.<your-subdomain>.workers.dev`, and every push to `master` updates it.

To deploy from your computer instead: `npx wrangler login`, then `npm run deploy`.

### What the free plan covers

| | Free each day | What uses it |
|---|---|---|
| Page views | Unlimited | Static files never touch the Worker |
| Single player and practice | Unlimited | Runs entirely in the player's browser |
| Online rooms | About 28 room-hours | Time with at least one person connected, whether that's one player or eight |
| Messages | 100,000 requests | Players send about 10 messages a second while moving, none while standing still |

Cloudflare bills 20 incoming WebSocket messages as one request, which works out at roughly 50 player-hours a day. Its docs don't say outright that the free daily cap is counted the same way, so check the Durable Objects usage page after your first real session. If the allowance runs out, online play stops until midnight UTC and practice keeps working.

To make the allowance go further: empty rooms shut down, idle players are dropped after 90 seconds, and quick play fills existing rooms before opening new ones.

## Controls

| | |
|---|---|
| Move | WASD |
| Swing | Left click; hold for a three-hit combo |
| Guard | Right click; raise it just before a hit to parry |
| Push | Q. Weak on healthy opponents, sends hurt ones flying |
| Pull | E |
| Throw blade | F or middle click |
| Dash through attacks | Shift |
| Jump, then leap | Space, then Space again in the air |
| Glide (single player) | Hold Space in the air, once you've learned it |
| Special abilities (single player) | R and C, once you've earned them |
| Map (single player) | Tab or M |

Phones and tablets get on-screen controls.

## The isles

![A skyport beside a windmill: a small red ship with stained-glass fins on its landing pad, a radio mast, and other isles and a ringed planet beyond](docs/isles.jpg)

**Play solo** wakes you in the abbey, in the middle of nine floating isles and a few hidden ones: a skyport beside an old windmill, a desert with something very large asleep in it, a choir under snow, a jungle of glowing mushrooms, a glass furnace, and the wreck of a ship that came to help. The great window broke, and its glass came down all over them. You start with a sword and a jump, and three ways out. Everything else you learn from the people who stayed behind:

- **Teachers** stand under the tall lights. Each one teaches you a move, and each move gets you somewhere new: a leap crosses the broken spans, a dash goes through veils of light, a push knocks down a loose wall, a pull carries you to the gold rings, a thrown blade rings what's out of reach, and a glide takes you anywhere you can see.
- **Glass** from the window is hidden on most isles. Every piece gives you more health.
- **The Hours** are eight old machines, one to an isle, that used to ring the time. Stay and listen, and each of them tells you a piece of what happened.
- **Bells** are where you wake if you fall in a fight. Ring one and you can travel back to it.
- **The hollow** gather in places where splinters came down. They leave you alone until you come close.
- **Gongs** start the four trials, the last of them a duel with Master Corvin, who teaches his Whirl to whoever beats him.

![The map drawn in coloured glass, next to a window whose panes are the skills](docs/map.jpg)

**Tab** opens the map. Finding places, learning, and winning fights all earn experience. Every level is worth one point, and each point lights a pane of the window, which makes you better in some way. Points can be taken back and spent again at any time.

Skills only work in single player, so online duels stay even. Progress is saved in the browser: it stays on that device and goes if you clear the site's data.

## How it's put together

- `src/shared`: the rules of the game. `config.ts` holds every balance number. The browser and the server run this same code.
- `src/solo`: single player. `isles.ts` lays out the world and everyone in it, `journey.ts` runs it, `teachers.ts` holds the lessons, `trials.ts` the fights at the gongs, and `progress.ts` the skills and levels. It's a script on top of a normal room that runs inside the browser.
- `src/server`: the Cloudflare Worker. Each room is a Durable Object that has the final say on every hit; a lobby object handles quick play.
- `src/client`: graphics, sound, controls, and the prediction that makes your own fighter respond instantly.

Your fighter moves immediately in your browser and is corrected by the server if they disagree. Other players are drawn about 130 ms in the past so they move smoothly, and the server allows for that when it judges whether your swing hit.

There are no model, texture or sound files. Everything is generated in code, so the download is about 250 KB.

That includes the people. `human.ts` sculpts them out of simple shapes that melt into each other, `sdf.ts` turns the result into a mesh, and `fighter.ts` moves the skeleton. To add a face, add a line to `LOOKS` in `human.ts`.

Add `?quality=low`, `medium` or `high` to the address to override the automatic graphics setting.

## Checks

```sh
npm test
npm run typecheck
```
