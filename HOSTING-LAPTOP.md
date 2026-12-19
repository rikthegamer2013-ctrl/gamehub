# Run GameHub on your own laptop

Accounts, friends, messages and scores stay on the laptop's disk, so nothing is wiped.
The public link comes from **Tailscale Funnel**: it stays the same and needs no domain.

## A. On your main PC
In GitHub Desktop: **Commit to main**, then **Push origin**.

## B. On the laptop

1. Open PowerShell and install the three tools:
```powershell
winget install --id OpenJS.NodeJS.LTS
```
```powershell
winget install --id GitHub.GitHubDesktop
```
```powershell
winget install --id Tailscale.Tailscale
```
2. In GitHub Desktop sign in, then **File -> Clone repository -> gamehub**. Note the folder it picks
   (usually `Documents\GitHub\gamehub`).
3. Copy the file `.env` from your main PC's `gamehub` folder into that folder on the laptop (USB stick is best).
   It holds your AI key: do not email it or upload it.
4. Open `.env` in Notepad and make sure these two lines are there:
```
SECURE_COOKIES=1
TRUST_PROXY=1
```
5. Optional: to keep the accounts you made on the main PC, copy its `data` folder too.

## C. Start the site
Double-click **start-server.cmd** in the folder. The first time takes a few minutes.
Leave the window open. You want to see `GameHub server on http://localhost:3001`.

## D. Make the public link
1. Open Tailscale from the Start menu and sign in.
2. In PowerShell:
```powershell
tailscale funnel --bg 3001
```
The first time it prints a web link to switch Funnel on: open it, allow it, then run the command again.
It then shows your address, like `https://laptopname.something.ts.net`. That is the link to share.
To see it again: `tailscale funnel status`. To switch it off: `tailscale funnel reset`.

Always open the site with that `https://` address. With `SECURE_COOKIES=1`, logging in on
`http://localhost:3001` will not work.

## E. Keep the laptop awake (run as administrator, laptop plugged in)
```powershell
powercfg /change standby-timeout-ac 0
```
```powershell
powercfg /change hibernate-timeout-ac 0
```
Closing the lid without sleeping:
```powershell
powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0; powercfg /setactive SCHEME_CURRENT
```
Keep it somewhere with air around it, not on a bed or in a bag.

## F. Start by itself after a restart
Press `Win+R`, type `shell:startup`, press Enter, and put a **shortcut** to `start-server.cmd` in that folder.
(Windows must be signed in for it to start. Funnel with `--bg` comes back on its own.)

## Updating later
Change things on the main PC, **Commit** and **Push**. On the laptop: close the server window,
**Fetch/Pull** in GitHub Desktop, double-click `start-server.cmd` again.

## The browser's license
The browser uses Scramjet, which is AGPL-3.0: people using the site must be able to get its code.
The site's footer links to your GitHub repository, so make it public (on github.com: the repository →
**Settings** → **Danger Zone** → **Change visibility**). `.env` and `data` are never uploaded.
Before that, turn on **Keep my email addresses private** at github.com → Settings → **Emails**, or your
commits can show your email address.

## Safety
- The site is public on your home internet. Keep Windows updated and use the laptop only for this.
- The browser uses your home connection: what people open with it looks like it came from you.
  The 18+ filter does not catch everything. Add `PROXY_BROWSER=off` to `.env` to switch it off.
- Video and games in the browser use your home internet's upload speed, so many users at once will slow it down.
- A parent should know the laptop is serving a public website from your home.
