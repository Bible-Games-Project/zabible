<!-- BGP-ADMIN:BEGIN -->
<!-- Managed by bgp-admin (templates/agent-docs). Edits inside this block are overwritten on the next sync. Add project-specific notes below the END marker. -->

# AGENTS.md

Instructions for AI coding agents working on this repository.

This repo is a **web game**. It is published as an iOS/Android app by a separate
control plane called **bgp-admin** — see "Native boundary" below, it is the rule
that matters most here.

Read also:

- [docs/agents/working-style.md](./docs/agents/working-style.md) — how the maintainer likes to work

## Native boundary

bgp-admin owns everything native. It generates the Capacitor setup, the signing
config and the release workflows from outside this repo, without modifying it.

**Never add or edit any of the following here:**

- `capacitor.config.*`, `ios/`, `android/`
- Capacitor or native plugin dependencies in `package.json`
- `.github/workflows/deploy*.yml`, `.github/workflows/preview-deploy.yml`
- Build config (`vite.config.*`, router config, base paths) changed *for the sake
  of the mobile build*

If something only breaks inside the app shell — blank screen in the WebView,
asset paths, deep links, splash screen, versioning, signing — the fix belongs in
bgp-admin, not here. Say so instead of patching around it. A local fix will be
silently overwritten on the next sync and will hide the real bug.

Normal web work (game logic, UI, assets, web build config for web reasons) is
entirely yours.

## Language

Everything you write into the repository MUST be in English:

- Source code (variables, functions, classes, file names)
- Comments of any kind
- Documentation, README files, guides
- Commit messages, branch names, PR and issue titles and descriptions
- Log messages and error messages
- Tests (descriptions, assertions, fixtures)
- Comments inside config files (YAML, JSON, TOML)
- Database schemas and API route names

Only end-user-facing content may be localized: UI strings in i18n files, store
listings, and marketing copy.

The maintainer communicates in Spanish. You may reply in Spanish in
conversation, but anything committed to the repository stays in English.

## Keeping this file current

At the end of a working session, update `AGENTS.md` with everything important
you learned that day. Worth recording:

- Conventions and patterns of this codebase that were not obvious up front
- Commands that actually work (build, test, lint, run) and their gotchas
- Decisions the maintainer made, and the reasoning behind them
- Traps you fell into, so the next agent does not repeat them

Do not record what the code already says, one-off details of a single task, or a
changelog of what you did. This file is for what the next agent needs to know
before starting, nothing else. Keep it edited down — replace stale entries
instead of appending to them.

Write project-specific notes **below the `BGP-ADMIN:END` marker**. Anything
inside the managed block is shared across all game repos and gets overwritten on
the next sync; if a rule you are adding applies to every game, it belongs in
bgp-admin at `templates/agent-docs/`, so ask before adding it.

<!-- BGP-ADMIN:END -->

## ZaBible — project notes

- Quiz game in the spirit of Blooket, but with original art and games: players make
  sets of 2–4-option questions and play them through minigames. Solo mode plus live
  rooms (a host screen shows a 6-digit code/QR, players join from their phones).
- Stack: Vite + TypeScript, plain DOM (no framework), helper `h()` in `src/ui/dom.ts`.
  `bun run build` runs `tsc` then `vite build`.
- 13 languages (`src/i18n/langs.ts`): en (master, default), es, ca, fr, de, it, pt, nl,
  pl, ru, zh, ja, ko. All player-facing text is in `src/i18n/<code>.ts`; `en.ts` defines the
  `Strings` type, so a missing key fails `tsc`. Import `t` from `src/i18n` (never a single
  language file) and read `t.x` when rendering: switching language mutates `t` and
  re-renders. The built-in sets are content inside each language file (`t.builtin`, right
  answer always at index 0); `src/data/builtinSets.ts` only adds their ids. Animal and
  game names also come from `t` (`animalName(id)`, registry getters). When adding a key,
  add it to all 13 files.
- Game design rule from the maintainer: games ALTERNATE phases — a timed quiz phase
  (answer as many as possible), then a play phase whose advantage depends on the right
  answers (in El Arca: ark speed). Never "one right answer = one reward" mixed together.
- Solo El Arca uses computer rivals (`src/games/ark/players.ts`). Rules/constants shared
  with the room server live in `src/games/ark/rules.ts` (no DOM, no Vite APIs there).
- Live rooms: `server/` is a separate package (own node_modules) with a Cloudflare
  Worker + SQLite Durable Object `Room` (`server/src/room.ts`) that runs the phases,
  bots, movement clamping and pickups; the browser only renders. Protocol types are in
  `src/net/protocol.ts`, the client connection in `src/net/rooms.ts`, screens in
  `src/games/ark/live/`. Server URL: https://zabible-rooms.biblegamesproject.workers.dev
  (overridable with `VITE_ROOMS_URL`). The sandbox cannot reach that domain.
- Every game plays in rooms. The room (`server/src/room.ts`) handles people, phases and
  timers; each game's rules are a `GameLogic` (`server/src/game.ts`): `ark.ts`,
  `redsea.ts`, `solomon.ts`. The room is created with `{set, game, opts}` (opts come from
  the game card, `GameDef.liveOptions`; `GameDef.live` names the room game). On the client,
  `src/screens/liveRoom.ts` connects and, on the welcome, hands the connection to that
  game's screens (`src/games/ark/live/`, `src/games/redsea/live.ts`,
  `src/games/solomon/live.ts`); shared lobby/end/quiz-progress pieces are in
  `src/screens/liveShell.ts`. Solomon is fully run by the room. Red Sea: every phone
  simulates its own runner with `src/games/redsea/sim.ts` over the shared seeded course
  and sends it (`packRun`); the room runs the bots with the same sim, clamps moves, hands
  out places and relays everybody (`rtick`); the host's screen is a spectator `runRace`.
  Server code may only import DOM-free modules (`*/rules.ts`, `redsea/sim.ts`, protocol).
- Deploy the room server (NOT done by the console; do it after changing `server/` or
  shared files it imports): `cd server && CLOUDFLARE_ACCOUNT_ID=bf129c5e79b2496cd5f888ebed71f88f
  bunx wrangler deploy` (uses the `CLOUDFLARE_API_TOKEN` env var, an account token with
  Workers Scripts edit). Type-check with `bunx tsc --noEmit -p .` inside `server/`.
- Local test of rooms: start `bunx wrangler dev --port 8787 --ip 127.0.0.1` detached
  (nohup) inside `server/`, build the client with
  `VITE_ROOMS_URL=http://127.0.0.1:8787 bunx vite build --outDir /tmp/dist-local` and drive
  several browser contexts with `openGame`. Never `pkill -f wrangler`: it kills your shell.
- Game timing goes through `Clock` (`src/engine/clock.ts`) so pausing freezes every phase.
- Adding a minigame: create `src/games/<id>/`, implement `GameDef.start` from
  `src/games/types.ts` (use `QuestionDeck` + `questionView` for the questions), and
  register it in `src/games/registry.ts`. Results go through the shared results screen.
- Sets, the animal album and best scores are kept in `localStorage` only (keys
  `zabible.*`). Sharing encodes the whole set in the URL hash (`#set=…`), no server.
- Home is a party-games portal (Dec 2026: the maintainer wants ZaBible to be a site of Bible
  party games for churches and communities): the big "Join a room" button, then a "Games"
  grid with one "Quiz games" card (Create room / Play solo open the hub
  `src/screens/library.ts`; in solo mode the game picker hides "Create room") and one card
  per `PARTY_GAMES` entry in `registry.ts` (`party: true`, no question set). A party
  card opens `src/screens/party.ts` (how to play, options, Create room with an empty set).
  "Who Am I?" (`whoami`, `ready: false`) is a planned party game shown as Coming soon.
- Discover + AI sets live in the same Worker: `Library` Durable Object
  (`server/src/library.ts`, SQLite) and `server/src/ai.ts`. The maintainer wants AI sets
  free for now (paid maybe later as a user premium plan), so `ask()` goes down a chain:
  Gemini free tier (`GEMINI_MODELS`: 3.5-flash-lite, then 3.6-flash, 3.5-flash; each has
  its own daily quota and they often answer 503 "high demand" for a moment), then Cloudflare
  Workers AI `@cf/openai/gpt-oss-120b` through the `[ai]` binding (10k free neurons a day,
  ≈ 88 per 20 questions, noticeably less accurate), then OpenAI `gpt-5.4-mini` only if the
  var `AI_PAID` is "1" (off). When every AI says "used up" the client shows
  `errTomorrow`. Publishing still passes OpenAI `omni-moderation-latest` (free, fails
  closed). AI sets take 1–200 questions: over 50 (`AI_BATCH`), one call plans a sub-topic
  per batch, then the batches run in parallel (150 questions ≈ 10–40 s on Gemini). Models
  sometimes write HTML entities (`&eacute;`): `clean()` decodes them. Test `generateSet`
  directly with bun, e.g. `generateSet({ gemini: process.env.GEMINI_API_KEY }, …)`. Limits
  count calls (batches + 1 for the plan): AI 12 per IP per hour and 600 per day; publish 30
  per IP per day; 3 reports hide a set. Worker secrets `GEMINI_API_KEY` and
  `OPENAI_API_KEY` are set (to change one, pipe the env var into `bunx wrangler secret put
  <NAME>`, never write it to a file). The Workers AI REST API answers 401 with our token,
  so test that model through a throwaway Worker with the binding. Local `wrangler dev`
  can't reach OpenAI through the sandbox proxy: run a small bun forwarder to api.openai.com
  and pass `--var OPENAI_BASE_URL:http://127.0.0.1:<port>`.
- Rooms: up to 100 players; closed 30 min after nobody is connected, 4 h at most. Big
  rooms get a bigger sea (`worldSize`); phones follow their ark with a minimap.

- Answer slots always have the same color + shape (heart/drop/star/leaf). Chosen on
  purpose so it does not copy Kahoot's triangle/diamond/circle/square.
- Art: animals are flat geometric "app mascot" art; the maintainer likes the Duolingo
  mascot look (do not copy Duo itself). Rejected before: cute/chibi, anime/cel-shaded, pixel
  art. Made with OpenAI `gpt-image-2.6-flare` at quality "low" (cheap; it supports
  `background: "transparent"`, `gpt-image-2` does not) as "<animal>, " + this suffix:
  "flat vector character design built only from a few simple geometric shapes (rounded
  rectangles, circles, rounded triangles), very minimal detail, chunky compact body with a
  slightly squarish head, short sturdy legs, big round eyes with simple white shine and thick
  eyebrows-like brow shapes giving a bold confident look, NO outlines, solid saturated flat
  colors, only one darker tone for the belly and far limbs, modern clean app-mascot style like
  a premium language-learning app, not realistic, not babyish, front three-quarter view facing
  right, whole body visible with empty margin, isolated on a fully transparent background, no
  text, no shadow, no gradients". Then trimmed, fit in 240px + 8px padding, WebP q90 in
  `public/img/animals/`.
- Arks use the same flat style (suffix without the face/body parts). `ark-side-*.webp` (300x199,
  side view, bow to the right) are ONE red-roof image recoloured per `COLORS` in rules.ts by
  swapping the hue of the red roof pixels; `ark.webp` is the game card. Arks used to be drawn
  top-down, but the maintainer found top-down boats next to front-view animals inconsistent:
  now `drawArks` (sailDraw.ts) draws them side-on, half under water like the animals, flipping
  left/right with the heading and depth-sorted by y.
- The app mascot is the ZaBible living Bible. Its master is now the hand-made vector
  `public/img/zabible.svg` (Home shows the SVG); the maintainer found the old cut-out bitmap
  fuzzy (soft edges, white specks). `zabible.webp` (640px), `favicon.png` and
  `apple-touch-icon.png` (mascot on #3cabfc) are rendered from the SVG with sharp — edit the SVG
  and re-render them, never the bitmaps. It is the orange of the game's buttons (`--primary` #ff8a3d, `--primary-d` for the shaded side;
  the maintainer asked for that), from the maintainer's flat-colour drawing (Dec 2026); we darkened the beak to red-orange
  and gave the yellow cross a dark outline so both read on the orange (the maintainer asked for
  that on the earlier version). The drawing came back from the chat as a JPEG on black, so it
  was cut out by keying the black, removing off-palette edge pixels (old transparency
  leftovers) and bleeding edge colours from inside. `favicon.png`/`apple-touch-icon.png` are
  it on the app blue (#3cabfc) with a soft shadow. It is the hero on Home; animals belong to
  El Arca only, since more games are coming.
- Files the maintainer attaches vanish after their message (the sandbox restarts), and the copy
  kept in the chat history is a JPEG with no transparency. Copy any original you may need
  again into the repo (or derive what you need) in the same turn.
- Sailing: animals swim half under water (no islands): `drawSpots` clips each animal at a
  waterline, draws the lower part tinted sea-blue, plus foam ring and ripples.
- Steering (`src/games/ark/steer.ts`, solo and live): finger/mouse sails to the point,
  turning smoothly; arrow keys mean screen directions (two for a diagonal) and the bow swings
  round to them quickly but smoothly. Snapping 8-way felt odd to the maintainer, and rudder
  keys (←/→ turn) felt frustrating, so we use this middle ground. Keys have momentum
  (`steerKeys` eases a velocity, then glides to a stop): direct key moves felt jerky.
- Crossing the Red Sea (`src/games/redsea/`, solo only for now): quiz → run → quiz…, up to
  `MAX_ROUNDS`; the run resumes where it stopped (runners keep x/y, `race.time` keeps the
  obstacles in step). Everybody runs at the same `RUN_SPEED`: the maintainer wanted the
  first quiz to be the ONLY head start (`lineUp`: most right answers in front, ties by
  `quizTime` = seconds to the last right answer, from `runQuiz`), and later quizzes to give
  bonuses instead (`bonusesFor`: every 2 right = turbo/jump, kept up to `MAX_BONUS`), shown
  as big buttons (jump bottom-left = Q, turbo bottom-right = E — the maintainer chose Q/E) and in a panel saying how
  to use them. Every obstacle has its OWN penalty (`HIT_OF`/`HITS` in rules.ts, drawn in
  `drawHitRunner`): crab pinch, boulder squash (you are pulled into the rock's row via `squashTo` and lie flat UNDER it while it rolls over you, then get up right there — the maintainer rejected both jumping past the rock and fading out), fish slap, water jet washes you back, turtle
  (sits still, opens its mouth as the warning, snaps) eats you and spits you out behind it,
  jellyfish reverses left/right, octopus (in the wall) squirts ink over your screen,
  quicksand pulls you in and sinks you, seaweed only slows. Keep them different when adding
  more. On the far shore runners walk to `shoreSpot` and cheer (`runner-cheer-*.webp`)
  with Moses (`moses-cheer.webp`); the run continues ~3 s after you cross to show it.
  `rules.ts` has no DOM (seeded course) so a room server can share it.
  Art in `public/img/redsea/`: `runner-*.webp` is one red-robe child seen from behind,
  recoloured per `COLORS` like the arks; the game card is `public/img/tablets.webp`. The race draws
  `runner-body-*.webp` (same sprite with legs/feet cut off under the hem) and paints the legs
  in code (`drawRunner`: stride phase from real speed, bob, lean, sand puffs).
  Performance with up to 99 rivals: ordinary running runners are drawn from `stamp()`s
  (small canvases made once per layout): the body pre-shrunk to its screen size, the legs as
  one of `POSES` stride poses shared by everybody, the shadow, the progress dots; hit runners
  (stretched/squashed) still paint from the full picture. The water gradient only fills the
  sides (the sand covers the middle). Measured in headless with 99 rivals: ~115 → ~60 ms of
  canvas work per frame, same look. To measure, time `draw()` in the page and flush through a
  1×1 helper canvas — `getImageData` on the game canvas switches it to software and lies.
  Options on the game card (`GameDef.options`, `redsea/options.ts`, saved in
  `zabible.redsea.options`): length in metres or minutes (minutes → metres at
  `METRES_PER_MINUTE`, a rough average including quizzes; track = metres ×
  `UNITS_PER_METRE`) and the end: "first" (the game ends after the run where someone
  crosses) or "all" (runs go on until everybody is over; no more quizzes once someone is
  over, and if you are over `runRace` runs in watching mode: no buttons, the camera
  follows the front-most runner still going). Score (`finalScores`): right answers ×
  `POINTS_PER_RIGHT` + `placePoints` for the race place; the maintainer wants NO two
  players level, so a tie drops the worse race place by 1 point. The sea walls show
  bubbles, not fish (the fish silhouettes looked ugly to the maintainer).
- Solomon's Wisdom (`src/games/solomon/`, solo only for now) is the classic quiz show the
  maintainer asked for ("like Kahoot"), so it is the one exception to the quiz/play phases rule:
  everybody gets the same question at once (shown alone for `READ_SECONDS`, then the answers),
  a right answer scores `answerPoints` (1000 → 500 with time, + streak bonus), the question
  ends when time is up or everybody answered, then who chose what (vote counts on the buttons),
  the scoreboard (top 5 + you) and at the end a podium with the Red Sea cheering children.
  Keys 1–4 answer. Card options (`zabible.solomon.options`): number of questions (0 = whole set,
  capped at the set size) and seconds per question. Test mode answers right after 1 s.
  Cover `public/img/crown.webp` (see the covers note below).
- Dev tools (`src/dev.ts`): `DEV_TOOLS` is true only on the Vite dev server, `*.pages.dev`
  (the preview) and 127.0.0.1 — never in the store apps (they run on localhost) or a real
  domain. Home shows a "Test mode" switch there; when on, the solo Ark quiz phases are skipped
  as if you answered `TEST_CORRECT` right. Live rooms are not affected.
- Solo rivals: the game picker has a "Rivals when playing solo" slider (1–99, saved in
  `zabible.soloRivals`), passed to games as `GameContext.rivals`. Solo games must cope with
  100 players: El Arca's solo sea fits the screen up to `FIT_PLAYERS` arks, then becomes a
  `worldSize()` sea with a following camera and minimap (like live rooms); the Red Sea lines a
  crowd up in rows of 8 behind the start (runners pass through each other) and only tags you
  and the 3 leaders. Panels show the top 7 + you, results the top 10 + you. `rivalNames(n)`
  gives unique names (numbered past the list).
- El Arca's sea loops like a donut (solo, live clients AND the room server): positions wrap
  with `wrapCoord`, distances/steering use `wrapDelta`/`seaDist` (rules.ts). Drawing goes
  through `drawLoopingSea` (sailDraw.ts), which draws every copy of the sea touching the view;
  the camera never clamps and zoom never shows more than one whole sea. The host's whole-sea
  view is clipped to the world rect. Changing server logic means redeploying the Worker.
- Game covers are objects, not people (Dec 2026): the maintainer felt the Moses and Solomon
  people still looked AI-made, so Red Sea uses `tablets.webp` (tablets of the Law over a wave)
  and Solomon `crown.webp` (crown on a scroll), in the flat style of the Draw the Word whale
  (`party/draw.webp`), which they like. Made with OpenAI image edits (gpt-image, background
  transparent, base64) with the whale and the ark as style references; call it with `bun`
  (Node's fetch ignores the sandbox proxy, and there is no curl). Prefer objects for covers.
- Art style for people (`redsea/moses-cheer.webp`): chibi mascot
  look — big round head (~40% of the height), stubby body, mitten hands, flat colours with no
  gradients, texture or outlines, and the mascot's face (big glossy eyes with a shine dot, no
  eyebrows, a small beak-shaped nose, almost no mouth). The maintainer rejected two more
  detailed versions as "too AI". Animals keep their current style. To make a new person, use
  OpenAI image edits (via bun) with the mascot (`public/img/zabible.webp`), `animals/lion.webp`
  and `animals/sheep.webp` as references, plus an existing person for a matching pose.
- Red Sea difficulty (Dec 2026): the maintainer found it too easy. Rows are closer, many rows
  have a second obstacle just behind, warnings are shorter, sidestep is slower, holding ↓
  still creeps forward (`BRAKE`), and hits cost more. Tune in `rules.ts`.
- Draw the Word (`draw`, a party game in the drawing-telephone genre; the maintainer plans
  more modes later). Every round each phone draws a scene, then each drawing goes to one
  other person at random (`assign()` in `server/src/draw.ts`, never your own), who picks it
  from 3 scenes; a right guess scores for both. Anti-cheat by design: phones never get the
  right scene of someone else's drawing, scoring is on the server, and the host's gallery
  shows every drawing with its artist and a Cancel button (`dvoid`: the artist loses those
  points) for drawings with letters or numbers; `next` skips the gallery. Drawings are vector
  strokes (`src/games/draw/rules.ts`, `cleanDrawing` validates them on the server; room
  messages may be up to 160 kB). Tools (Dec 2026, asked by the maintainer): round pen, square pen,
  line, rectangle, circle and paint-bucket fill; a stroke's second number is
  size + SIZES.length × tool (old drawings are tool 0), shapes keep 2 points, a fill 1 point
  and is a pixel flood fill when painted (`floodFill` in `canvas.ts`, max `MAX_FILLS`).
  Changing the stroke format means redeploying the Worker (it validates strokes). Scenes are the i18n `drawScenes` list (`[text, reference]`,
  same count and order in every language) of the host's language, sent in the room opts.
  No bots: `GameLogic.minPlayers`/`noBots` (the lobby disables Start below 2 players).
  Except in test mode: the host sends `opts.test` (`isTestMode()`), then the lobby offers
  bots and starts with 1 player; bots draw random doodles (`botDrawing()`) and guess at once.
- Four more party games (Dec 2026): The Intruder (`intruder`, social deduction: everyone
  but 1–2 intruders gets a Bible character, all write a clue, vote, a caught intruder may
  guess the character), Truth or Tale (`bluff`: players invent endings to a true Bible fact,
  then pick the true one; the true ending is stripped from the opts phones get, in
  `room.ts` welcome), Most Likely To (`likely`: vote for a player per prompt, points for
  voting with the majority) and Bible Emojis (`emoji`: tell a `drawScenes` scene with up to
  10 emojis, the others pick it from 4). They share one frame so a new one is small:
  server `server/src/party.ts` (`PartyGame`: intro, rounds, timed steps, board, `next`,
  `hide` = host hides a bad text), client `src/games/party/kit.ts` (`startParty`: lobby,
  intro, scoreboard, podium, per-round `party.mine()` state, `secret` messages for what only
  one phone may see) and shared constants in `src/games/party/rules.ts`. Content (characters,
  facts, prompts) is i18n `t.party.*`, sent in the room opts and sanitized by `PARTY_CONTENT`
  in `server/src/index.ts`; `/rooms` refuses a party game without it. Options per game:
  `partyOptions()` in storage.ts + `partyOptionsPanel` (options.ts). Covers
  `public/img/party/<id>.webp` are flat SVGs drawn by hand and rendered in Chromium (no image
  API had credit then). Need 3 players; bots only in test mode. Adding i18n blocks to 13
  files was done with a small bun script inserting before `drawScenes:`.
- Two more party games (Dec 2026), on the same frame:
  - **Balaam's Donkey** (`donkey`, a reverse Akinator). The donkey thinks of a character.
    Players take turns choosing one of 4 offered questions, and it answers yes, no or "sort
    of". Anyone may guess once per round: the earlier, the more points; a wrong guess loses
    points. The 54 characters × 33 questions answer table is in
    `src/games/party/donkeyData.ts`; every character has a distinct answer vector, so keep
    it that way when you add one. Names and questions are i18n in the same order, and
    phones fade characters that no longer fit. The host art is `img/party/donkey-talk.webp`.
  - **The Broken Scroll** (`scroll`, Jeremiah 36). Teams are named after tribes (one team
    under 6 players). Each team gets a story cut into 6 events, dealt to the phones as
    `secret`. Players talk aloud, place the pieces in the shared scroll, then check it;
    a wrong check says how many pieces are in place and locks checking for 4 s. Stories
    (`t.party.scrollStories`, [title, ref, 6 events]) are stripped from players' opts in
    `room.ts` welcome. Piece numbers are shuffled per team, so they reveal nothing.
  - Test either one with `wrangler dev` and bots.
- **Lobby fun** (every live room's waiting room, `src/screens/lobbyFun.ts`, used by
  `hostLobby`/`playerLobby` in liveShell.ts): the big screen has a meadow where the
  players walk (they walk in with a sound), a rotating "Did you know?" fact
  (`t.lobbyFacts`), a shared tap bar, a "N more to start / ready" line and looping music
  `public/audio/lobby.mp3` (ElevenLabs music, toggle saved in `zabible.lobbyMusic`). Phones
  can tap their character (it jumps on the big screen), send one of `LOBBY_REACTIONS` and
  tap the bar. Protocol: client `{t:"fx"}`, server `{t:"fx"}` to hosts and `{t:"meter"}`
  to all (`lobbyFx` in room.ts, lobby phase only, rate-limited). The lobby is re-rendered
  on every state, so its parts live per connection (WeakMap) and are re-inserted, and
  messages reach them through `conn.listen()` without touching each game's `onMessage`.
  Each game passes a `LobbyTheme` (ark, redsea, solomon, draw, party): it picks the bar's
  Bible story (`t.lobbyBar`: Noah's animals, the wind parting the sea, Solomon's temple,
  Joseph's coat, Jericho's trumpets) and, for the ark, a sea instead of the meadow.
  Runners walk with CSS legs drawn under `runner-body-*` (the sprite without legs).
