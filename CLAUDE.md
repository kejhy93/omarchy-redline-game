# Redline

A vanilla-JS idle game about growing an engine. No build step: `index.html` loads plain scripts that share one scope, so a new file needs a `<script>` line there, in dependency order.

- **Language:** use the terms in `GLOSSARY.md` in code, game text, issues and PRs. Add a term when you add a concept.
- **Pure modules:** the rules (`run.js`, `engine.js`, `upgrades.js`, `income.js`, `offers.js` and the like) run without a browser. Each test loads the ones it needs into a `vm` context.
- **States a change must survive:** an old save, a reload, a rebuild, "Scrap everything", an explosion, pause, a hidden tab, and a seeded game (kept in memory, never in the real save).
- **Balance:** settle numbers by stepping the real engine in a node script, over several kinds of build.

## Checking a change

- **Tests:** `node --test tests/*.test.js`. An expectation changes only when the intended behaviour does.
- **Browser:** drive the real page headless with `playwright-core` from `~/.npm/_npx/*/node_modules/` and the `chrome-headless-shell` under `~/.cache/ms-playwright/`, launched with `--use-gl=swiftshader --enable-unsafe-swiftshader`. Open `index.html#seed=1`; the game's globals (`run`, `engine`, `update(dt)`, `buy(i)`) are reachable from `page.evaluate`, so minutes of play can be stepped in seconds.
- **Screenshots:** 1280x720 and 900x560, dark and light. Light is a JSON palette in the URL: `#seed=1&palette=...` (keys in `js/frame/config.js`). Look at each one.
- A failed load of `../three.min.js` is expected; the vendored copy follows.
