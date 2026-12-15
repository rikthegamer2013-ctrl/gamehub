# GameHub

Browser games portal with accounts (username + password, no email), live chat,
a proxy browser and a remote AI assistant. React + Vite frontend, Node backend.

## Run it on your PC (needs Node.js 20+)

```powershell
npm install
copy .env.example .env      # then put your ANTHROPIC_API_KEY in .env (optional, for the AI)
npm run dev                 # open http://localhost:5173
```

Production-style (one server, one port):

```powershell
npm run build
npm start                   # open http://localhost:3001
```

Visitors only need a browser. Only whoever hosts the site needs Node.

## Where is everything

| Feature  | Page            | Needs login |
|----------|-----------------|-------------|
| Games    | `#/game/<id>`   | No (login to save scores) |
| Chat     | `#/chat`        | Yes |
| Browser  | `#/browser`     | Yes |
| AI       | `#/ai`          | Yes |
| Account  | `#/account`     | - |

## Adding a game

1. Create `src/games/mygame.jsx` that default-exports a React component. It gets an `onScore(number)` prop; call it when a round ends to send the score to the leaderboard.
2. Add one line to `src/games/index.js`.

## Turbo GP (the racing game)

3D arcade F1 racing built with three.js. Files live in `src/games/racer/`:

- `trackdefs.js` has the 20 tracks (ovals, circuits, street, technical, steep). `tracks.js` turns them into geometry.
- `physics.js`, `ai.js`, `world.js` hold the simulation: tires, fuel, turbo, damage, pit stops, rolling start, bots.
- `render3d.js` draws it (three.js). `hud.js` draws the HUD on a transparent 2D canvas on top.
- `server/race.js` is the multiplayer relay (rooms, private codes, server-side finish timing).

Camera: press **C** (or the camera button) to switch between Chase, High and Cockpit.
Multiplayer needs a login. Each player simulates their own car and sends its state to the others, so a modified client could cheat. That is fine for friends, but not for a ranked competition.
## Street Legends 11 (the football game)

11-a-side 3D football in `src/games/football/`: Kick Off, a 4/8/16 team knockout Tournament, and online 1 v 1.

- `teams.js` holds the 16 fictional clubs and squads. Edit names and ratings there.
- `sim.js` is the match and its rules (throw-ins, corners, goal kicks, offside, fouls, penalties, extra time, shoot-outs). The browser uses it for single player, and `server/football.js` uses it for online matches, so online scores cannot be faked.
- `render3d.js` draws the stadium (three.js). `MatchView.jsx` is the match screen, `Football.jsx` the menus, `tournament.js` the cup.

Controls: WASD/arrows move, Shift sprint, J pass or switch player, K shoot (hold) or tackle, L through ball, I lob/cross or slide tackle, C camera, Esc pause. Phones and gamepads work too.

Simplified compared with a full football game: no substitutions, cards, advantage or formation choice, and headers and volleys are just a kick of a low ball.
## Arena Five (the first-person shooter)

`src/games/fps/`: five characters, four maps, free-for-all and team deathmatch, against bots or online (up to 8).

- `data.js` characters, weapons and score limits. `maps.js` the maps (lists of boxes).
- `sim.js` movement, weapons, damage, pickups and bot AI. The server (`server/fps.js`) runs this same file for online games.
- `render.js`, `FpsView.jsx` (match screen), `Fps.jsx` (menus).

Controls: WASD, mouse, click fire, right-click zoom, Space jump, R reload, 1/2/Q swap, G grenade, Tab scores, Esc menu. Touch and gamepad also work.

The server decides hits and movement. It still cannot stop aim assistance programs, and it sends every player's position to all clients, so a modified client could see through walls.
## Languages

The site follows the visitor's browser language and has a menu to change it. English is the source, Italian is written by hand in `src/i18n/it.js`. Other languages are translated once by your AI key (`server/i18n.js`) and cached in `data/i18n/`. When you add new on-screen text, add it to `it.js` too.

## Notes

- **Data** lives in `data/db.json` (users, sessions, chat, scores). Passwords are stored as scrypt hashes. Back this file up.
- **No email means no password reset.** If someone forgets their password you'd have to delete their entry from `db.json`.
- **AI**: the key stays on the server (`.env`), never in the browser. Change the model with `AI_MODEL`.
- **18+ filter** (`server/filter.js`): adult sites are blocked through Cloudflare's family DNS and search is forced into safe mode. No filter catches everything.
- **Proxy browser**: pages are fetched by the server, so websites see the server's IP. It blocks internal/private addresses and runs proxied pages in a sandbox. It works best on simple sites; heavy web apps, video streaming and logins often don't work. It is not a real VPN and does not hide users from whoever runs the server.
- **Hosting**: use a host that runs Node (Render, Railway, Fly.io, a VPS). Set `SECURE_COOKIES=1` when using HTTPS. Persistent disk is needed so `data/` survives restarts.
- The storage is a JSON file, fine for a small community. Move to SQLite/Postgres if it grows.
