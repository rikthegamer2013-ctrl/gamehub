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

## Chess

`src/games/chess/`: against the computer (Easy, Medium, Hard), 2 players on one device, or online (quick match, private room with a 5-letter code, draw offers, resign, rematch with colors swapped).

- `engine.js` has the full rules: castling, en passant, promotion, check, checkmate, stalemate, the 50-move rule, threefold repetition and insufficient material. It gives the correct move counts on the standard "perft" test positions.
- `ai.js` is the computer player (alpha-beta search). `ai.worker.js` runs it in the background so the page doesn't freeze. Hard thinks for up to 2 seconds a move.
- `Chess.jsx` holds the board and menus. `server/chess.js` runs online games and checks every move with the same `engine.js`, so moves can't be faked.

Leaderboard points come only from beating the computer: Easy 10, Medium 25, Hard 60 (a draw gives a few). Online games give no points, because two accounts could play each other to farm them.
Leaving an online game in progress counts as a loss.

## Languages

The site follows the visitor's browser language and has a menu to change it. English is the source, Italian is written by hand in `src/i18n/it.js`. Other languages are translated once by your AI key (`server/i18n.js`) and cached in `data/i18n/`. When you add new on-screen text, add it to `it.js` too.

## Notes

- **Data** lives in `data/db.json` (users, sessions, chat, scores). Passwords are stored as scrypt hashes. Back this file up.
- **No email means no password reset.** If someone forgets their password you'd have to delete their entry from `db.json`.
- **AI**: the key stays on the server (`.env`), never in the browser. Change the model with `AI_MODEL`.
  - **Files and photos** (`server/files.js`, `src/components/Camera.jsx`): up to 5 files per message, 14 MB each. Pictures and PDFs go to the AI as they are; so do audio and video when the AI is Gemini. The server takes the text out of Word, PowerPoint, Excel, OpenDocument, zip and text files. Of other files (programs, old .doc) the AI only sees the name. Files stay in memory for an hour and are never saved to disk, but they are sent to the AI company.
  - **Language**: the page tells the server which language the visitor uses the site in, and `languageRule` in `server/ai.js` says which one to answer in.
  - **Formatting** (`src/components/Rich.jsx`): answers show bold, lists, tables, code and formulas ([KaTeX](https://katex.org), MIT, downloaded only when an answer has a formula).
- **GIFs in the chat** (`src/gifs.js`, `src/components/GifPicker.jsx`): a set of animated emoji works straight away ([Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-animation/) by Google, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). To search all of GIPHY, put a free key from [developers.giphy.com](https://developers.giphy.com) in `.env` as `GIPHY_API_KEY=...`. Searches use GIPHY's "G" rating (for everyone). Messages hold only a GIF's id, so nobody can post a picture from an address of their own.
- **Camera safety**: proxied websites run on GameHub's address, so `Browser.jsx` and `sw.js` block the camera, microphone and location for them.
- **18+ filter** (`server/filter.js`): adult sites are blocked through Cloudflare's family DNS. Google, Bing and DuckDuckGo are sent to their safe-search addresses and YouTube to Restricted Mode, the way school networks do it. No filter catches everything.
- **Browser** (`src/scramjet.js`, `server/wisp.js`): uses [Scramjet](https://github.com/MercuryWorkshop/scramjet). A service worker in the visitor's browser catches the page's requests and rewrites the page, and the traffic goes, encrypted, through the server's `/wisp/` tunnel, so websites see the server's IP. The tunnel only works for logged-in users, looks up every site through the 18+ filter, refuses bare IP addresses and home-network addresses, and only allows web ports. YouTube is always asked for its mobile site, because the desktop player freezes inside Scramjet. Google search often asks "I'm not a robot"; DuckDuckGo is the default.
  - The page (`src/pages/Browser.jsx`) works like a normal browser: up to 6 tabs with titles and site icons, Back/Forward/Reload/Stop/Home, an address bar that takes a link or a search, a loading bar, shortcut tiles on the new-tab page, and a fullscreen button. On phones the Home and Forward buttons are hidden to make room.
  - Scramjet does its work (encryption and rewriting every page) on the visitor's device, so cheap phones are several times slower than a PC. To help, the encryption engine starts as soon as the Browser page opens, and the service worker (`server/static/sw.js`) keeps the sites' scripts, styles, fonts and images for as long as each site allows (at most a week, up to 600 files). Pages after the first on a site, and sites visited again, then load much faster and use less of the server's upload. Videos are never cached.
  - **Ad and tracker blocking** (switch on the Browser home page, on by default): the service worker answers requests to known ad and tracking sites with an empty reply, so they are never downloaded, rewritten or run. The list (`server/adblock.js`) is [Peter Lowe's ad server list](https://pgl.yoyo.org/adservers/), downloaded at most once a day into `data/adblock.txt`, plus a few big ad networks built in. Sites that must keep working (YouTube's video servers, Google, Wikipedia, the game portals) are never blocked. `ADBLOCK_LIST=off` in `.env` uses only the built-in list. The 🛡️ number in the toolbar counts what was blocked.
  - **Picture fix** (`server/scramjet-fix.js`): Scramjet 2.1.0 breaks picture addresses that contain commas (Poki's do), so on phones and tablets those pictures didn't show. The server sends `scramjet.js` with that one function fixed; if a Scramjet update changes the code, it logs a warning and sends the file unchanged.
  - **Light mode** (switch, on by default on touch screens): asks every site for its mobile version, which has much less code. Phones get that anyway. It matters for tablets, which Chrome presents to sites as desktop computers.
  - Where Scramjet can't run (plain `http://` address, old browser) or the visitor presses "Use simple mode", the old proxy (`server/proxy.js`) is used: pages are fetched and rewritten by the server and shown in a sandbox. It only suits simple sites.
  - Proxied pages run on GameHub's own address. A site that broke out of Scramjet could act as the logged-in user here (it can't read the login cookie). That is how all Scramjet sites work.
  - It is not a real VPN and does not hide users from whoever runs the server.
  - **License**: Scramjet and its parts are AGPL-3.0, so the site's source code must be available to its users. The footer links to the GitHub repository, which therefore has to be public.
  - `WISP_DEBUG=1` in `.env` shows refused tunnel connections in the server window. `PROXY_BROWSER=off` turns the whole browser off.
- **Hosting**: use a host that runs Node (Render, Railway, Fly.io, a VPS). Set `SECURE_COOKIES=1` when using HTTPS. Persistent disk is needed so `data/` survives restarts.
- The storage is a JSON file, fine for a small community. Move to SQLite/Postgres if it grows.
