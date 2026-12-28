# Star Monks

A laser-sword game in the browser: an open valley to ride across, with people who need things and choices that stay made; floating isles above it to learn your moves on; and duels for up to eight in a harbour town on the last afternoon of autumn, online or against bots. Built with Three.js and hosted on Cloudflare's free plan.

![The Star Monks menu: a monk in a torn blue cape beside a brass hart with lanterns in its antlers, looking over a village in autumn, with mountains and a ringed planet beyond](docs/screenshot.jpg)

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

### Or on GitHub Pages, without online play

GitHub Pages can only serve files, so there are no online rooms there and the menu leaves those buttons out. Everything else works: the Undervale, the isles, and practice against bots.

1. In this repository on GitHub, open **Settings**, then **Pages**.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.

From then on every push to `master` updates `https://<your-username>.github.io/<repository>/`, as long as the tests pass. To publish without pushing anything, open **Actions**, choose **Publish to GitHub Pages**, and press **Run workflow**. `npm run build:pages` makes the same files on your computer, in `dist`.

### What Cloudflare's free plan covers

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
| Jump, then leap with a somersault | Space, then Space again in the air |
| Glide (single player) | Hold Space in the air, once you've learned it |
| Special abilities (single player) | R, C and G, in the order you learned them |
| Map, skills, blades and robes (single player) | Tab or M |

In the Undervale:

| | |
|---|---|
| Talk, take, open, sit down | E |
| Call the hart, get on, get off | X |
| Listen for embers | Hold V |
| Drink a draught | H |
| Gallop | Hold Shift while riding |

In duels all of it works from the start. In the Undervale the leap and the dash do, and on the isles somebody has to teach you every move first.

Phones and tablets get on-screen controls.

## Picture quality

Press Escape and look for **Picture**. Automatic picks a setting from your graphics card, and turns it down if the game runs below about 40 frames a second. Pick one yourself and it stays there.

| | |
|---|---|
| Ultra | Everything below, with sunlight bounced off the ground, finer reflections, and a soft background while somebody talks to you. For a strong graphics card |
| High | Wide shadows, haze, sunbeams, clouds with an inside, reflections in the water; stone, wood, bark and cloth you can see the grain of; skin, eyelashes and separate locks of hair |
| Medium | A simpler look, with shadows and glow |
| Low | The same without the glow, for phones and older laptops |

## The Undervale

![A monk in a meadow of gold grass above a half-timbered village, with red and yellow woods and mountains behind it, and a round map in a gold ring in the corner](docs/vale.jpg)

**Go down to the Undervale** puts you in one unbroken valley under the isles: a village, a river and a mere, forest, marsh, high meadows and mountains all round. The Quenched, an order who put out their own lights, broke the great Beacon above the isles. Its embers came down here, and some of them landed in animals.

- **The Miller's Son** is the main story. Something has been taking people off the mere road at night. You look over what it left, follow its trail, find out what it is, and decide what to do about it. There is more than one way to end it, and the village remembers which you chose.
- **The Last Monk** follows it. Nan, down by the Ladder, has seen somebody standing among the Nine Listeners at night. It has two endings of its own.
- **Bosses** wait at five points along the two stories, and each one wants something different from you. The next section has them, and gives some of the story away.
- **Smaller jobs** are on the notice board in Sallowford, and with people elsewhere in the valley. A hollow diamond on the round map in the corner is somebody with work for you, and a gold one stands over whatever you're following, out in the valley as well. There are seven besides the two stories, among them a door you can get through with money, words or a fight, a night spent keeping a charcoal fire alight, a ride against the clock, and three verses that nobody has made sense of.
- **The roads** have people on them. You may meet robbers, a patrol of the Quenched, a pedlar, somebody who needs help, or Rowan Pike, who only wants a fight and a handshake.
- **Listening** shows you where embers have been: hold V and the trail lights up.
- **The hart** comes when you call and carries you much faster than you can run.
- **People** look at you when you come close, and tell you what they want to your face.
- **Hearths** are where you rest until the hour you want, brew draughts from emberwort, and wake after a defeat. You can travel between the ones you've found.
- **Day, night and weather** pass while you play. People go home at night, and other things come out.

![Edda Voss, the smith, talking to you in the village under a string of lanterns, with a few things to say back](docs/talk.jpg)

![A map of the vale engraved in gold on black, dark where you haven't been, beside a journal of what you're doing](docs/undervale.jpg)

The ferry at the Ladder goes up to the isles and back. Skills you earn in one place work in the other.

### After the stories

- **The Reeve's List:** Aldith Crane has five names written down, and none of them is a person. Each is bigger than anything of its kind you met before.
- **The Nine Listeners** remember who you fought. Kneel there after nine at night and you can ask for Patience, the Snuffer, Vorrel or Averil again. They come back a little stronger every time.
- **Fights on the road** get harder as you do.

### The bosses

![A tall heron with a lantern waits in the shallows of a lake, her name and health on a stroke of ink above](docs/boss.jpg)

| Boss | When | What to do |
|---|---|---|
| Patience, a heron | On the trail from the cart to the chapel | She waits for you to move. Step out of the beak's way, or guard just before it lands, and hit her while it's stuck |
| The Snuffer, a boar | The night you take the ember from the well | Its front turns blades. Get it to charge into something hard |
| The Thing in the Mere | At the end of the miller's story | Halfway through, it puts its own lanterns out and starts to jump and dive |
| Vorrel, First of the Quenched | At Cinderfall, for the last monk | Rings run along the ground: jump them. Burning iron falls where the ground is marked: leave |
| Averil | At the Nine Listeners, after nine at night | She fights the way you do, and the stones sing in lines: step off them |

Every blow is announced before it lands. If you lose or run away, the boss gets its health back and waits for you. Most of them leave you something worth having, listed in the journal beside the map.

## The isles

![A bell under a small roof on a floating isle at dusk, among red and gold maples, with stars coming out](docs/isles.jpg)

**Explore the isles** wakes you in the abbey, in the middle of nine floating isles and a few hidden ones: a skyport beside an old windmill, a desert with something very large asleep in it, a choir under snow, a jungle of glowing mushrooms, a furnace where somebody is trying to light the Beacon again, and the wreck of a ship that came to help. The Beacon's embers came down all over them. You start with a sword and a jump, and three ways out. Everything else you learn from the people who stayed behind:

- **Teachers** stand under the tall lights. Each one teaches you a move, and each move gets you somewhere new: a leap crosses the broken spans, a dash goes through veils of light, a push knocks down a loose wall, a pull carries you to the gold rings, a thrown blade rings what's out of reach, and a glide takes you anywhere you can see.
- **Embers** of the Beacon are hidden on most isles. Every one gives you more health.
- **The Hours** are eight old machines, one to an isle, that used to ring the time. Stay and listen, and each of them tells you a piece of what happened.
- **Bells** are where you wake if you fall in a fight. Ring one and you can travel back to it.
- **The Quenched** gather where embers came down. They wear shuttered lanterns for helmets and carry cinder-orange blades. They leave you alone until you come close.
- **Gongs** start the four trials, the last of them a duel with Master Corvin, who teaches his Whirl to whoever beats him.

## The old town

![A monk with a lit blade on a stone floor with a navy and gold sun in it, under arches hung with teal lanterns, with a harbour town in autumn beyond](docs/town.jpg)

**Play online**, **Play with friends** and **Practise against bots** all take you to the old town: a round marble floor on a bastion in the harbour, with half an amphitheatre on one side, terracotta roofs climbing the hill on the other, and the open sea behind. There's no railing. Whoever goes over the edge lands in the harbour, and it counts.

- **Top right** is a radar that turns with you, with the distance to whoever is nearest under it.
- **Along the top** is everybody in the match with their wins, on either side of the clock. Hold Tab for the full standings.
- **Bottom left** is your health, beside a lantern that holds your focus. **Bottom right** are your moves, with what each of them costs.

## Skills, blades and robes

Wherever you play, your focus is in the lantern at the bottom left. It pays for pushes, throws and the rest, and burns in the colour of your blade.

![Two lists of skills side by side, The Blade and The Open Hand, on a starry blue page, with one learned and some ready to learn](docs/map.jpg)

**Tab** opens the map, your skills, and what you carry and wear. Finding places, learning, winning fights and finishing jobs all earn experience. Every level is worth one point, and each point buys a skill. Points can be taken back and spent again at any time. There are two schools:

- **The Blade** makes your cuts longer, quicker and harder, and ends in Flash, a dash that cuts everyone on the way.
- **The Open Hand** does the same for push, pull and throw, and ends in Heave, which throws everyone around you into the air.

![A monk with a blue blade and a glowing lantern on the belt, beside lists of blades and robes](docs/robes.jpg)

**Blades and robes** can be bought, earned or found, and all of them show on your monk. The four blades trade speed, reach and strength against each other. Each of the five robes is good for one thing, such as more health or faster running. The list says where to look for the ones you don't have.

Skills, blades and robes only work in single player, so online duels stay even. Progress is saved in the browser: it stays on that device and goes if you clear the site's data.

## How it's put together

- `src/shared`: the rules of the game. `config.ts` holds every balance number. The browser and the server run this same code.
- `src/solo`: single player. `isles.ts` lays out the world and everyone in it, `journey.ts` runs it, `teachers.ts` holds the lessons, `trials.ts` the fights at the gongs, `progress.ts` the skills and levels, and `outfit.ts` the blades and robes. It's a script on top of a normal room that runs inside the browser.
- `src/vale`: the Undervale. `land.ts` shapes the ground, `places.ts` lays out everything on it, `tale.ts` holds every quest and conversation, `beasts.ts` how the animals fight, `lairs.ts` who waits where, `roads.ts` the meetings on the road, `jobs.ts` the two timed jobs, `hunts.ts` what there is after the stories, and `saga.ts` runs it all. `src/client/vale` draws it.
- `src/client/town`: the old town. `build.ts` puts up everything in it and `view.ts` lights it and moves the water, the boats and the gulls. The floor, pillars and plinths have to match `ARENA` in `src/shared`, and `test/town.test.ts` checks that they do. The rest is only there to be looked at.
- `src/server`: the Cloudflare Worker. Each room is a Durable Object that has the final say on every hit; a lobby object handles quick play.
- `src/client`: graphics, sound, controls, and the prediction that makes your own fighter respond instantly.

Your fighter moves immediately in your browser and is corrected by the server if they disagree. Other players are drawn about 130 ms in the past so they move smoothly, and the server allows for that when it judges whether your swing hit.

There are no texture or sound files, and one set of models: the heads. Everything else is generated in code, so the download is about 900 KB, fonts included.

Generating it takes a second or two of solid work, so other threads do it. `workshop.ts` hands out the orders, `workshop.worker.ts` makes the shapes, `crate.ts` packs them for the way back, and `shelf.ts` is where they end up. Code that needs a shape asks for it with `once(name, make)`: if it's on the shelf already, that's the one, and if it isn't, it's made there and then. So the game still works, only with a longer wait, in a browser that won't start another thread. To have something new made ahead of time, make it with `once` and add it to `RECIPES`.

The heads are mixed from the base mesh and shapes of the [MakeHuman project](https://github.com/makehumancommunity/makehuman), which it gives away under CC0. None of its code is used. `tools/faces/people.py` says who has which features, and `tools/faces/build.py` turns that into `src/client/faces.ts`:

```sh
python3 tools/faces/build.py path/to/makehuman/makehuman/data
```

`heads.ts` puts the heads together and lets their lids, lips and jaws move. `human.ts` sculpts the rest of the body, the hair and the beards out of simple shapes that melt into each other, `sdf.ts` turns the result into a mesh, and `fighter.ts` moves the skeleton. `gait.ts` decides where the feet go: one that's down stays where it is until it's lifted, and the hips, back and arms follow. `flip.ts` is the somersault in a leap, which goes whichever way they were going and is only for show: the rules of the game don't know about it. To add a face, add a line to `PEOPLE` in `tools/faces/people.py`, run the command above, and add a line to `LOOKS` in `human.ts`. Blades are drawn in `swords.ts`, and cloaks, torn capes and quilting in `garb.ts`.

A graphics card needs a moment to learn how to draw anything new, and `rehearsal.ts` sees to it that nobody notices: whatever is new isn't drawn before the card is ready for it, and a new place or another picture quality appears all at once. A shader is written for a fixed number of lamps, so `stage.ts` keeps `LAMPS` of them and gives them the look of whichever ones matter most. Hang up as many as you like, but don't take any out of the scene to save on shaders.

Every separate thing in the picture costs the processor some time, however small it is. So everything somebody wears is one of two shapes, each with one material (`together` in `human.ts` and `outfit` in `flesh.ts`), and whatever there are many of is drawn in one go. Use `fill` in `masonry.ts` to say how many there are at the moment: with none, nothing is drawn at all.

Add `?quality=low`, `medium` or `high` to the address to override the automatic graphics setting.

## Checks

```sh
npm test
npm run typecheck
```

The look of High and Ultra is spread over a few files. `lens.ts` is what the picture goes through after it's drawn: dark corners, bounced light, sunbeams, water and focus. `atmosphere.ts` is the air, the light and the shade of the clouds. `surface.ts` paints stone, wood, bark, turf and the rest, and puts them on whatever is made of them. `flesh.ts` does skin, eyes, hair and cloth, and `locks.ts` grows the hair. `vale/woods.ts` grows the trees, `turning` in `vale/trees.ts` decides which of them have gone gold or red, and `vale/leaffall.ts` is what comes off them. The hours of the day are in `vale/air.ts`.

What's drawn on top of the picture is in `style.css`, and `ornament.ts` draws what it needs at the start: strokes and blots of ink, the gold ring, the feathers on a boss's bar and the leaves in the corners. The stylesheet finds them as `--stroke`, `--blot` and so on. The round map is `radar.ts` in the old town and `vale/plan.ts` in the valley, which also engraves the big map. `runes.ts` draws the rings of light on the ground.
