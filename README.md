# Star Monks

A laser-sword game in the browser: an open valley to ride across, with people who need things and choices that stay made; floating isles above it to learn your moves on; and online duels for up to eight. Built with Three.js and hosted on Cloudflare's free plan.

![The Star Monks menu: a monk with a blue blade beside a brass hart with lanterns in its antlers, looking over a village at dusk, with mountains and a ringed planet beyond](docs/screenshot.jpg)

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
| Pull | E, on the isles and in duels |
| Throw blade | F or middle click |
| Dash through attacks | Shift |
| Jump, then leap | Space, then Space again in the air |
| Glide (single player) | Hold Space in the air, once you've learned it |
| Special abilities (single player) | R and C, once you've earned them |
| Map (single player) | Tab or M |

In the Undervale:

| | |
|---|---|
| Talk, take, open, sit down | E |
| Call the hart, get on, get off | X |
| Listen for embers | Hold V |
| Drink a draught | H |
| Gallop | Hold Shift while riding |

Phones and tablets get on-screen controls.

## The Undervale

![Riding a brass hart towards a half-timbered village, with forest and mountains behind it](docs/vale.jpg)

**Go down to the Undervale** puts you in one unbroken valley under the isles: a village, a river and a mere, forest, marsh, high meadows and mountains all round. The Quenched, an order who put out their own lights, broke the great Beacon above the isles. Its embers came down here, and some of them landed in animals.

- **The Miller's Son** is the main story. Something has been taking people off the mere road at night. You look over what it left, follow its trail, find out what it is, and decide what to do about it. There is more than one way to end it, and the village remembers which you chose.
- **The Last Monk** follows it. Nan, down by the Ladder, has seen somebody standing among the Nine Listeners at night. It has two endings of its own.
- **Bosses** wait at five points along the two stories, and each one wants something different from you. The next section has them, and gives some of the story away.
- **The notice board** in Sallowford has three more jobs. One of them can be settled with money, words or a fight.
- **Listening** shows you where embers have been: hold V and the trail lights up.
- **The hart** comes when you call and carries you much faster than you can run.
- **Hearths** are where you rest until the hour you want, brew draughts from emberwort, and wake after a defeat. You can travel between the ones you've found.
- **Day, night and weather** pass while you play. People go home at night, and other things come out.

![A painted map of the vale, dark where you haven't been, beside a journal of what you're doing](docs/undervale.jpg)

The ferry at the Ladder goes up to the isles and back. Skills you earn in one place work in the other.

### The bosses

![An iron-armoured giant with a shuttered lantern for a head sends a burning ring along the grass, among fallen pieces of the Beacon's cage](docs/boss.jpg)

| Boss | When | What to do |
|---|---|---|
| Patience, a heron | On the trail from the cart to the chapel | She waits for you to move. Step out of the beak's way, or guard just before it lands, and hit her while it's stuck |
| The Snuffer, a boar | The night you take the ember from the well | Its front turns blades. Get it to charge into something hard |
| The Thing in the Mere | At the end of the miller's story | Halfway through, it puts its own lanterns out and starts to jump and dive |
| Vorrel, First of the Quenched | At Cinderfall, for the last monk | Rings run along the ground: jump them. Burning iron falls where the ground is marked: leave |
| Averil | At the Nine Listeners, after nine at night | She fights the way you do, and the stones sing in lines: step off them |

Every blow is announced before it lands. If you lose or run away, the boss gets its health back and waits for you. Most of them leave you something worth having, listed in the journal beside the map.

## The isles

![A skyport beside a windmill: a small red ship with painted fins on its landing pad, a radio mast, and other isles and a ringed planet beyond](docs/isles.jpg)

**Explore the isles** wakes you in the abbey, in the middle of nine floating isles and a few hidden ones: a skyport beside an old windmill, a desert with something very large asleep in it, a choir under snow, a jungle of glowing mushrooms, a furnace where somebody is trying to light the Beacon again, and the wreck of a ship that came to help. The Beacon's embers came down all over them. You start with a sword and a jump, and three ways out. Everything else you learn from the people who stayed behind:

- **Teachers** stand under the tall lights. Each one teaches you a move, and each move gets you somewhere new: a leap crosses the broken spans, a dash goes through veils of light, a push knocks down a loose wall, a pull carries you to the gold rings, a thrown blade rings what's out of reach, and a glide takes you anywhere you can see.
- **Embers** of the Beacon are hidden on most isles. Every one gives you more health.
- **The Hours** are eight old machines, one to an isle, that used to ring the time. Stay and listen, and each of them tells you a piece of what happened.
- **Bells** are where you wake if you fall in a fight. Ring one and you can travel back to it.
- **The Quenched** gather where embers came down. They wear shuttered lanterns for helmets and carry cinder-orange blades. They leave you alone until you come close.
- **Gongs** start the four trials, the last of them a duel with Master Corvin, who teaches his Whirl to whoever beats him.

![The map of the isles, next to the list of skills](docs/map.jpg)

**Tab** opens the map. Finding places, learning, and winning fights all earn experience. Every level is worth one point, and each point buys a skill, which makes you better in some way. Points can be taken back and spent again at any time.

Skills only work in single player, so online duels stay even. Progress is saved in the browser: it stays on that device and goes if you clear the site's data.

## How it's put together

- `src/shared`: the rules of the game. `config.ts` holds every balance number. The browser and the server run this same code.
- `src/solo`: single player. `isles.ts` lays out the world and everyone in it, `journey.ts` runs it, `teachers.ts` holds the lessons, `trials.ts` the fights at the gongs, and `progress.ts` the skills and levels. It's a script on top of a normal room that runs inside the browser.
- `src/vale`: the Undervale. `land.ts` shapes the ground, `places.ts` lays out everything on it, `tale.ts` holds every quest and conversation, `beasts.ts` how the animals fight, and `saga.ts` runs it all. `src/client/vale` draws it.
- `src/server`: the Cloudflare Worker. Each room is a Durable Object that has the final say on every hit; a lobby object handles quick play.
- `src/client`: graphics, sound, controls, and the prediction that makes your own fighter respond instantly.

Your fighter moves immediately in your browser and is corrected by the server if they disagree. Other players are drawn about 130 ms in the past so they move smoothly, and the server allows for that when it judges whether your swing hit.

There are no model, texture or sound files. Everything is generated in code, so the download is about 480 KB.

That includes the people. `human.ts` sculpts them out of simple shapes that melt into each other, `sdf.ts` turns the result into a mesh, and `fighter.ts` moves the skeleton. To add a face, add a line to `LOOKS` in `human.ts`.

Add `?quality=low`, `medium` or `high` to the address to override the automatic graphics setting.

## Checks

```sh
npm test
npm run typecheck
```
