# Contributor setup

Students need only a browser. Contributors need Node 22.22+, 24.15+ or 26, and Bash (Git Bash on Windows). Python 3.12 is needed only for the tests, which make sample documents and run programs with it.

```bash
npm ci
bash scripts/setup-python.sh      # or set STUDY_PYTHON to an existing environment
npx playwright install chromium
cp .env.example .env              # optional, all values may stay empty
npm run dev                       # client on http://localhost:5173, server on 4180
```

| Command | What it does |
| --- | --- |
| `npm run lint` | ESLint and the closed-token check |
| `npm test` | Unit, component and contract tests. Skipped tests and missing required files fail. |
| `npm run build`, `npm start` | Production build, then one server for the app and API |
| `npm run test:e2e` | Browser suite against the built app and a fake sandbox. Build first. |
| `npm run units:build` | Regenerate `docs/units/*.json` after editing `docs/units/src/` |
| `bash scripts/verify.sh` | Everything above. Logs are in `.verify/`. |
| `bash scripts/verify.sh --scope core` | One area: `foundation`, `core`, `backend` or `features`. Siblings may be fixtures. |

## Running code

Python and JavaScript run in the learner's own browser and need no setup. The Python runtime is Pyodide, which is CPython built for browsers. How this works and how it is isolated is in [contracts.md](contracts.md). Set `BROWSER_RUN=off` to turn it off.

TypeScript, Go, Ruby, PHP, Kotlin, Swift and Rust are for writing and comparing only. To add a language, start in `shared/src/constants.js`, `languages.js` and `starters.js`, then add its logo to `client/public/languages/`.

Java, C, C++ and C# need a hosted sandbox. Those services usually charge for every check, and one run makes 4 to 9 checks. A language you list for the sandbox runs there instead of in the browser, so list Python or JavaScript only if private test inputs must stay on the server.

Set `JUDGE0_URL`, `JUDGE0_AUTH_TOKEN` and `JUDGE0_LANGUAGE_IDS` for a Judge0-compatible service. Get the numeric IDs from its `/languages` endpoint, because they differ between installations. Keep networking disabled there. `tests/fakes/judge0.mjs` runs only this project's own test programs and is not a sandbox.

## Phones and other computers

A QR code with a `localhost` address works only on the same computer. For other devices, serve the app over HTTPS and set `PUBLIC_ORIGIN` to that address. On Render, `render.yaml` does both. Run exactly one server, because rooms live in its memory.

## Writing exercises

Each file in `docs/units/src/` holds one unit. Write the examples by hand, because they are the check on the reference program. Write each known bug as a complete program, or as a list of `from, to` edits to the reference. Its output must differ from the reference on at least one case and from every other bug, and it may not crash on every case. The builder checks all of this. Private tests, references and hints must never reach client code.
