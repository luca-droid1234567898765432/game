# Breakline

Milestone 9 adds directional sound, hit markers, a kill feed, a scoreboard and a minimap to **Foundry**, an original industrial gray-box map. **Bot match** starts a private 5v5. **Custom lobby** lets you mix friends and bots, choose teams and set match rules. Each browser tab controls one human player. **Enter map** opens a separate shared session for quick play.

## Run locally

Use Node.js 22.12+ and npm. From this directory, install dependencies once and start Vite.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite in a desktop browser with WebGL 2. Vite starts the Node game server on the same port. On Windows, use `npm.cmd` if PowerShell blocks the npm script. Press Ctrl+C in the terminal to stop both services.

## Play solo with bots

1. Open **Bot match** and choose **Easy**, **Medium** or **Hard**. Medium is the default. Select **Start bot match**. You start on attack with four allied bots against five defending bots.
2. Check for **10 players / 9 bots**, $1,800 and 100 HP. Press **B** during the 20-second buy phase to choose a loadout. Click the map to capture the mouse when prompted.
3. Once the round starts, follow your teammates or take another route. If eliminated, use **←** and **→** to cycle through living teammates. A bot can finish the objective while you spectate.
4. First to four wins, with a side swap after round three. After the result countdown, choose a difficulty to play again. **Esc** and **Leave match** exit early. The server keeps playing while the local controls are paused.

### Check the match display and sound

- Tap **Tab** to pin the scoreboard and tap again to close it, or hold **Tab** for a quick look. **Obj** counts completed plants and defuses. Team eliminations count as deaths for the victim and award no kill. Stats carry through the side swap and reset at the next match.
- Watch the fixed minimap as you move. The yellow arrow shows your view or the teammate you follow while spectating. Other arrows show living teammates only. A pulsing red diamond marks the planted objective.
- A white X confirms damage, a red X confirms an enemy elimination and a yellow X indicates friendly damage. Only the player who dealt damage sees the marker. The upper-right feed shows up to five eliminations from the last five seconds of the current round.
- Listen for footsteps and shots as teammates move past you. Distance changes the volume and direction changes the stereo balance. The planted objective beeps during its countdown. Press **M** in play or use the menu speaker button to mute or restore sound. The browser remembers this choice.

### Bot difficulty

| Level | Reaction delay | Maximum aim error per axis | Behavior |
| --- | ---: | ---: | --- |
| Easy | 0.72 s | 3.6° | Longer holds and more frequent retreats |
| Medium | 0.44 s | 1.9° | Balanced movement and cover |
| Hard | 0.26 s | 0.95° | More frequent pushes and longer bursts |

The delay starts when a bot acquires a visible opponent. Weapon spread, recoil, turning and reloads also affect the result. Every difficulty uses the same health, prices and damage rules. Bots initially move out of spawn for 1.35 seconds before looking for opponents.

## Test a custom lobby

1. Select **Custom lobby**, optionally enter a display name, then select **Create room**. Use the **−** and **+** buttons to give the attackers one slot and the defenders two.
2. Choose **Copy link**, open it in a second tab and select **Join room**. In a third tab, open **Custom lobby**, enter the six-character room code and select **Join room**. Both guests can see the roster and settings. Only the host can edit them or start.
3. As host, select a player and then an open slot on the other side to move them. Choose an occupied slot to swap the two players. Press **Esc** to clear the selection. A team cannot shrink below its current player count.
4. For a short test, set **Rounds to win** to 1, **Round time** to 30 seconds, and **Starting money** to 2500. Turn **Buy phase** off, then select **Start match**. Click the map to capture the mouse. If a background tab paused, choose **Resume**.
5. Let the clock expire without a plant or elimination. Defenders should win 1–0. After ten seconds everyone returns to the same lobby with the same settings. Use **Leave lobby** to exit or **Esc** and **Leave match** during play.

### Invite another computer

An invite uses the address in the host's browser. A link with `127.0.0.1` or `localhost` works only on that computer. For a trusted LAN, run `npm run build`, then `npm run preview -- --host 192.168.1.25` with your computer's LAN IPv4 address in place of the example. Open the printed network URL on the host before creating the room. Share the resulting link with players who can reach that address and port. If the browser blocks clipboard access, the game selects the link for manual copying. All players must connect to the same running server. This setup does not provide public internet hosting.

### Lobby rules and choices

- Each team has 1–5 slots. New players join the smaller side with space, favoring attackers on ties. Both sides need at least one human or bot. **Bot fill** defaults to **Off** on each team, keeping extra slots empty.
- For a mixed match, choose **Easy**, **Medium** or **Hard** separately for each team. The roster shows human counts and previews each bot with **Auto**. Joining friends take priority over these previews. The server fills the remaining seats at launch. Bots stay with their team through the side swap. A disconnected player leaves a vacancy until the next match.
- To test a 3v2 with a friend, set three attacking slots to **Medium** fill. Set two defending slots to **Off**. Invite the second player and move both people to defense. The HUD will show **5 players / 3 bots**. Leave A uncontested to watch for a plant and the 35-second countdown.
- **Rounds to win** sets a first-to target of 1–13. Sides switch after one fewer round than the target, so first to four switches after round three. First to one has no swap. The round clock accepts 30–300 seconds. The planted objective keeps its own 35-second clock.
- Starting money ranges from $0 to $9,000. With buying enabled, each round starts with the free Echo and a 20-second shop. With buying disabled, everyone starts each round immediately with the stock VX-7. Friendly fire is optional and teammate eliminations pay no bounty.
- Anyone with the code can join an open lobby with space. The roster locks during the match. Reloading or leaving releases your slot, so wait for the lobby to reopen to join again. The earliest remaining player takes over if the host leaves. The code expires when the last player leaves or the server restarts.

## Play a quick match in two tabs

1. Open the Vite URL in two tabs or side-by-side windows. Click **Enter map** in the first for warmup. Enter with the second to start a **20-second buy phase**. The first player attacks in orange and the second defends in blue. Switching tabs pauses local controls. Click **Resume** when you return. The match clock keeps running.
2. Each player starts with **$1,800**, **100 HP** and a free **Echo**. Press **B** during the buy phase or choose **Buy** from the pause menu. Try the VX-7 with Prism. Confirming the $1,400 purchase leaves $400. Movement and firing unlock when the 1:45 round clock starts.
3. Follow the orange A or blue B signs around the outer buildings. As an attacker, stand inside the painted square and hold **F** for three seconds. The red diamond marks the planted objective. Both tabs should show the site and a 35-second countdown.
4. As a defender, stand within 2.25 metres of the marker with a clear path to it and hold **F** for five seconds. A successful defusal awards the round to the defenders. Releasing the key, walking, firing, reloading, pausing or dying interrupts the action. Only one player needs to complete it.
5. After five seconds, check the next buy phase. Both players return to spawn with full health and a fresh Echo. In this example the attacker has $1,900 and the defender has $4,100. Score and money carry into the next round.
6. To test elimination, leave the stock Echo equipped. Four hits take a player from 100 HP to zero. An eliminated player can follow living teammates until the next round. In a 1v1, elimination usually ends the round immediately.

### Match rules and defaults

- First team to **four rounds** wins. Sides and spawns swap after round three. Team scores and individual balances stay with the players. The score display always shows attackers on the left. A new match starts ten seconds after victory if both teams are present.
- Each player gets one life per round. A new connection joins the smaller team, with ties going to the first team. Joining mid-round, including a page refresh, means spectating until the next buy phase. Anonymous connections have no persistent account. If a side is empty at the buy phase, the session returns to warmup. Closing every tab resets the match.
- Any living attacker can plant at either site. Once planted, the bomb clock replaces the round clock. Attackers win on detonation or by eliminating all defenders. Defenders win on defusal, expiry of the unplanted round timer, or elimination of all attackers **before** a plant. After a plant they must still defuse. Simultaneous team wipes favor defenders before a plant and attackers afterward.
- Friendly fire is off. The first wall or living player blocks each shot. Head and body hits use the same damage. Spectators can cycle through living teammates only.
- The player count includes paused players and spectators in this session. The initial menu takes no slot. Players in custom rooms have separate counts and match state.

### Economy

All dollar amounts are in-game credits. During the buy phase, choose one weapon and up to one attachment per slot. Replacing your order refunds the previous order from **this buy phase**. Each new round starts with the free Echo and no attachments. The server sets all prices and checks affordability. Unspent money carries over up to $9,000.

| Event | Credits |
| --- | ---: |
| Start a match | $1,800 |
| Elimination | $300 |
| Plant or defuse | $300 to the player who completes it |
| Round win | $2,000 per participant on the winning team |
| Round loss | $1,200 plus $300 per prior consecutive loss, capped at $2,400 |

The result banner includes all earnings credited that round. Late spectators receive no round payout.

## Test movement

1. Open the same Vite URL in two tabs or two side-by-side windows. Click **Enter map** in each. Both should show **2 players**. The first two spawns face one another in the middle lane.
2. When the buy phase ends, walk forward briefly and strafe. Check the avatar in the other window. Try **C**, **Z**, **Q** and **E** to compare stances and lean.
3. Press **Esc** or switch windows. Your controls pause and your avatar stays in the session. Other players can still move. Click **Resume** to continue at your server position.
4. Close a tab. Its avatar disappears and the remaining player count drops.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Walk and strafe |
| Shift + W | Sprint while standing and centered |
| C | Toggle crouch |
| Z | Toggle prone |
| Q / E | Toggle left / right lean |
| Mouse | Look around |
| Left mouse | Click for one shot with the Echo or hold for continuous VX-7 fire |
| Right mouse | Hold to aim and zoom |
| R | Reload from the reserve |
| Esc | Pause and release the pointer |
| B | Open the equipment shop during the buy phase |
| F | Hold to plant or defuse when prompted |
| Tab | Hold to view the scoreboard or tap to toggle it |
| M | Mute or restore game audio |
| ← / → | Switch between living teammates while spectating |

C and Z switch directly between stances. Press the active stance key again to stand. Q and E work in every stance. Press the same key again to center, or the opposite key to switch sides. Pause preserves stance and lean.

## Try the VX-7 in solo warmup

1. Click **Loadout** before entering Foundry or while paused. Choose one option per slot. Yellow numbers show which stats differ from stock. Try **Iris** to change zoom from 1.25× to 2×.
2. Choose **Equip loadout** to apply the selections. Closing the panel with **×** or **Esc** discards pending changes. The browser saves only selected IDs on this origin when local storage is available.
3. Click **Enter map**. In a desktop browser the pointer locks. In an embedded browser that denies capture, drag with the left button to look, click for one shot, or hold still for automatic fire.
4. Face a nearby wall and click, then hold. Watch the ammo count, rising view and impact marks. The view settles after you release. Hold the right button to compare the zoom with the normal view.
5. Press **R**. A 2.1-second reload only uses the missing rounds. Firing is blocked during the reload. Equipment changes preserve ammunition and reload progress. Changing the sight restarts its aim transition.

Each slot has a stock setting and two alternatives. The saved VX-7 setup applies to solo warmup for free. Match orders are separate. The server calculates gameplay stats from selected IDs. Sound is a preview stat until audio arrives. Suppressors change the visible flash. Attachment selections leave the model unchanged.

## Try the map

1. Click **Enter map**. The browser captures the pointer. Move the mouse to look up, down and around. If an embedded browser denies capture, hold the left mouse button and drag instead.
2. Walk to the crate below the orange **A**. Press **C**, then **Z**, and compare how much of the yard you can see. Press **Z** again to stand.
3. Stand just behind the left edge of the blue container marked **17**. Press **Q** to look around the edge toward tower **03**, then **Q** again to return. Try the opposite side with **E**.
4. Walk along a solid wall and lean toward it. The wall limits the tilt and sideways movement. The inner walls of A and B also have open doorways and solid window sills.
5. In solo warmup, refresh the page and re-enter to return to spawn. Compare **W** and **Shift + W** through tower **03**, then try the same route crouched or prone.
6. Press **Esc** while leaning and click **Resume**. The view should return to the same angle and height.

## Project layout

- `client/main.js` handles input, pointer lock, the camera and the animation loop. Three.js renders the same scene behind the menu and during play.
- `client/feedback.js` displays server-confirmed hits, eliminations and scores. `client/minimap.js` draws the map and friendly markers on a canvas. `client/audio.js` synthesizes and mixes effects with Web Audio.
- `client/lobby.js` handles invite links, team selection and host controls. `shared/lobby.js` uses `data/lobby.json` and `data/mode.json` for limits, defaults and validation.
- `client/gunplay.js` connects input to the shared simulation and displays the last 48 surface marks. `client/rifle.js` builds both weapon views and menu previews. `client/loadout.js` manages drafts and the buy dialog. `client/round-display.js` draws the score, clock, objective and results.
- `shared/weapon.js` derives stats from `data/weapons.json` and `data/attachments.json`, then advances ammo, firing cadence, recoil, aim and reload timers. Modifiers multiply base stats once per selected slot. Damage rounds once after all modifiers.
- `shared/hitscan.js` intersects rays with boxes and the floor. `server/combat.js` uses the server's current eye and pose boxes, including lean, to find the closest hit and apply damage. The client adjusts only the cosmetic mark for raised trim.
- `client/foundry.js`, `geometry.js`, `surfaces.js` and `skyline.js` build the static map, combine geometry by material and generate textures locally. Fonts are bundled with the client.
- `data/maps/foundry.json` describes the floor, solid boxes, spawns, site bounds, waypoints, bot exits and patrol routes, and background structures. Each box stores minimum and maximum `[x, y, z]` coordinates in metres. Y is up. The first spawn faces negative Z. Surface details such as trim and painted lines are cosmetic.
- `shared/movement.js` reads `data/movement.json` and handles movement and pose without browser dependencies. Speed, height, lean distance, tilt and transition rates are tunable there. Movement normalizes diagonal input and resolves collisions one horizontal axis at a time.
- `server/index.js` attaches a Node `ws` server to `/movement` for both Vite dev and preview. `server/world.js` owns identities, health, weapon state and the simulation clock.
- `server/rooms.js` issues random codes, binds each socket to one room and checks host privileges, capacity, assignments and settings. Waiting rooms send updates when something changes. Starting a match creates a separate game world with the approved roster and rules. Only the lobby survives the end of the match.
- `server/navigation.js` builds a waypoint graph once per map. It checks paths against the player's collision footprint and caches shortest paths between nodes. Low windows allow sight but block walking.
- `server/bots.js` gives each bot a server-only session and submits ordinary purchase and gameplay requests through `GameWorld.receive`. Bots advance, patrol, hold, engage, take cover, plant and defuse. Attackers alternate the target site each round and split across entrances. Defenders guard both sites when enough bots are available and respond to a plant. The bots use a vision cone and ray tests against map geometry. Difficulty, perception, timings and preferred purchases live in `data/bots.json`.
- `server/rounds.js` manages teams, spawns, phases, purchases, rewards and objectives using `data/mode.json`. `shared/rounds.js` provides site and distance checks for the server and HUD. `server/spectating.js` selects a living teammate and filters enemy poses and impacts using cover and a fixed 16:9 viewing cone. Very wide screens may omit opponents at the edges while spectating.
- `shared/network.js` applies fixed movement and weapon steps on the server and predicting client. `client/session.js` handles the socket and `client/prediction.js` handles reconciliation and interpolation. `client/avatars.js` draws other players. `client/status.js` handles health, elimination and spectator selection.

## Simulation and network protocol

The server simulates at 60 Hz and sends snapshots at 30 Hz. A lobby entry request supplies a name and, for an existing room, its code. Joining quick play or resuming a session supplies only the four warmup slot IDs. Buy requests supply a round identifier, weapon ID and slot IDs. The server checks the phase, participant, catalog and budget. A spectator requests only a direction to cycle. Gameplay input contains a sequence number, a bit mask for movement, sprint, fire, aim, reload and interaction, look angles, stance and lean. The server rejects unknown fields, invalid values and out-of-order inputs. It never accepts a client clock, position, speed, health, ammo, hit report, objective result or balance.

Each tick consumes at most one queued input per living player. A bounded queue handles short bursts. The server advances recoil, cooldowns and reloads even during gaps in input. It samples shot spread and resolves all shots against the same set of poses after movement. Eliminations clear pending actions. Late inputs from an eliminated client have no gameplay effect.

The browser predicts local movement, ammo and recoil, then replays only inputs newer than the server's acknowledgement. Each player receives their own health and weapon state alongside public poses, alive flags and surface impacts. Remote poses use roughly 100 ms of buffered snapshots. Hit detection uses current server positions without rewinding for latency. Map collisions apply to everyone. Players can walk through each other.

The server sends hit confirmations privately to the player who dealt damage. The scoreboard and elimination feed are shared across the match. Spectators receive shot sounds only for players included in their filtered view.

## Movement choices

All three stances share a square footprint on the flat floor. The body and head boxes change height during transitions, with the camera at the center of the head. There is no extended leg model for prone. Lean moves the head sideways in the direction of the camera's local right or left, limiting travel and roll when the head meets cover. Standing up requires enough clearance. Jumping remains disabled.

| Stance | Eye height | Body and head height | Speed | Maximum lean |
| --- | ---: | ---: | ---: | ---: |
| Standing | 1.64 m | 1.80 m | 4.60 m/s | 40 cm, 14° |
| Crouched | 1.06 m | 1.22 m | 2.45 m/s | 34 cm, 12° |
| Prone | 0.36 m | 0.52 m | 1.15 m/s | 22 cm, 8° |

These are base speeds. Sprinting raises base forward speed to 6.60 m/s without changing standing height. The equipped rifle scales all movement speeds, starting at 96% of base. Leaning, crouching, going prone, firing or aiming interrupts a sprint.

## Checks

`npm test` covers gameplay, server validation, networking, lobbies, bots, private hit confirmations, the kill feed, scorekeeping, spectator filtering and sound generation.

With `npm run dev` running, open `/tests/audio.html` on the same server. The browser renders game sounds offline and displays **PASS** if the samples, stereo placement and mute checks succeed. This check is silent.

`npm run build` creates a production build in `dist/`. Use `npm run preview` to try that build locally with the WebSocket server.
