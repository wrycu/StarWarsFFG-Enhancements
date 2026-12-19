# Contributing Guidelines

**Don't** include assets whose license or copyright conflict with this
project's MIT license.

**Do** follow [git best practices][1] wherever possible.

**Do** feel free to pester the project maintainers about the PR if it
hasn't been responded to. Sometimes notifications can be missed.

**Don't** include more than one feature or fix in a single PR.

**Don't** include changes unrelated to the purpose of the PR. This
includes changing the project version number, adding lines to the
`.gitignore` file, or changing the indentation or formatting.

**Don't** open a new PR if changes are requested. Just push to the
same branch and the PR will be updated.

**Do** use `CONFIG.debug.hooks = true` to find applicable hooks

**Do** update `release-notes.md` with the changes you've submitted

[1]: https://deepsource.io/blog/git-best-practices/

# E2E Tests

Uses [Playwright](https://playwright.dev/) against a real Foundry server. The suite creates and
deletes documents in whatever world is active, so point it at a throwaway world - never a real game.

The server needs the `starwarsffg` system and the modules listed under `requires` in `module.json`
installed, with this module mounted at `Data/modules/ffg-star-wars-enhancements` and a world using
the system launched. Global setup joins as `Gamemaster` and enables the modules itself. The
`docker-compose.yaml` in the repo root is one way to get such a server.

1. Copy `.env.example` to `.env` and set `FOUNDRY_URL`
2. `npm install`
3. `npx playwright install --with-deps chromium`
4. `npm test` (or `npx playwright test --trace on`)

`npm run test:affected` runs only what your branch's changes call for, per `tests/map.json`. The
same selection runs on pull requests - you will be asked to make changes to account for failing tests.

Specs live in `tests/ui/` and import `test` and `expect` from `tests/support/fixtures` - not from
`@playwright/test` - so that they fail on console errors and leave the world as they found it.
A spec that needs the canvas (anything driving the module's scene controls) goes in the `CANVAS`
list in `playwright.config.js`, and one that changes a world setting goes in `NON_DEFAULT_SETTINGS`
(run it with `--project=non-default-settings`). When you add a spec, add a rule for the files it
covers to `tests/map.json`.

`tests/system/` is the StarWarsFFG system's own test harness, copied in by
`tests/tools/sync-system-harness.sh` at the system version CI installs. Don't edit it - extend it
from `tests/support/`. Its `world` builds actors, items, talents and encounters from fixtures; see
`tests/system/fixtures/documents.ts`. Set `SEED=1` to load the system's OggDude test data, which
only its `import` origin needs.
