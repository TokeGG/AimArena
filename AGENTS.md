# Working on Theomachy (formerly Aim Arena)

Instructions for every coding agent (Codex reads this file, Claude reads it through `CLAUDE.md`). `README.md` explains the game and what each file does.

## Run it

Node 18 or newer, no build step. The game and its server need no packages; only some tests do (see below).

PowerShell:

```powershell
$env:DATA_DIR='.localdata'; node server.js
```

bash:

```bash
DATA_DIR=.localdata node server.js
```

Then open http://localhost:3000. Always set `DATA_DIR=.localdata` (ignored by git): without it a local run rewrites the committed `data/accounts.json`. Set `PORT` as well if another copy is already running.

## Test it

- Once per clone: `npm install --no-save --no-package-lock three@0.170.0`. The animation tests import it; the browser loads the same version from a CDN. Do not add it to `package.json`.
- `npm test` runs everything, one file after another, and stops at the first failure. Run it before opening a pull request.
- One file: `node test/skills.mjs`.
- Do not run two full suites at once on one computer. Several tests measure timing or open local ports.
- After changing skills, maps, looks or levels run `node scripts/gen-wiki.mjs`, or `test/wiki.mjs` fails.

## Share the repo

- Claude and Codex each work in their own clone (`AimArena` and `AimArena-codex`), never in the same folder.
- Branches: `claude/<topic>` or `codex/<topic>`, started from an up-to-date `main`. Never push to `main` directly and never force-push a branch you did not start.
- Everything reaches `main` through a pull request. Before opening one, merge `origin/main` into the branch and run `npm test` again.
- `main.js`, `server.js`, `sim.js`, `index.html` and `patches.json` are large and conflict easily. Check the open pull requests before starting on the same area.

## Version

Every pull request that changes the game bumps the version in four places, all equal: `VERSION` in `sim.js`, `CLIENT_VERSION` in `main.js`, `version` in `package.json`, and a new first entry in `patches.json` (`test/patches.mjs` checks all four). If `main` moved on meanwhile, take the next free number. Patch notes are for players, in plain words, and may not contain the words admin, owner or debug (`test/patches.mjs` checks).

## Hosting

- Merging to `main` deploys to Railway by itself, which restarts the server and ends live matches.
- Deploy settings (region, sleep, health check, replicas) live on the Railway service, listed in `README.md`. Railway ignores `railway.json` on this service, so do not add one. Keep one replica: rooms live in memory.
- Secrets (`ADMIN_KEY`, `IP_SALT`, the Upstash keys, `GITHUB_TOKEN`) live only in Railway's variables. This repo is public: never commit or print them.

## Code rules

- No npm dependencies and no build step. Plain ES modules in one flat folder.
- The server decides everything. Anything a client sends is checked in `server.js` or `game.js`.
- A new browser file is only served once it is in `STATIC_FILES` in `server.js`.
- Keep team maps point-mirrored so both sides stay fair.
