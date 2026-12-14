# Nariman Point Atlas

Made by Vivek Bhole.

Nariman Point Atlas is a browser viewer for a multi-level building. It shows the building as a 3D model with a floor list and floor information, a 2D plan viewer, a requirements search with "Show units" (the camera or the plan frames the whole floor and the matching units are highlighted), and three statement panels (an FSI statement, a built-up statement and a construction-area statement) that an operator can switch on and off from an admin page.

This repository is **source code only**. The building data, the drawings and the statement texts are not part of it (see "What is not included").

## What is in here

| Folder | What it is |
|---|---|
| `tools/` | Build scripts, a loopback test server, and the tests. |
| `tools/build-work.mjs` | Builds a local work copy of the viewer page: the base page plus the feature files, with a few local-only helpers (never for deployment). |
| `tools/build-app.mjs` | Builds a deployable Vercel Build Output v3 folder (`.vercel/output`): the viewer page, a second page at `/3L`, the statements, the credit line, and guards that fail the build if anything unexpected changes (data files byte-identical, no local-only files, no names, dates or internal reference numbers in served files). |
| `tools/build-local.mjs` | Combines a work copy and a second-page build into one folder that one local port can serve. |
| `tools/serve-output.mjs`, `tools/lib/router.cjs` | A loopback server that emulates the Build Output routing (it is not Vercel's router). |
| `tools/serve-deploy.mjs` | Runs a built output with its real gate function and a file-backed test flag store, on a loopback port. |
| `tools/test-*.mjs`, `tools/smoke.mjs`, `tools/scan-*.mjs` | Browser tests (headless Chrome or Edge through the DevTools protocol, stock Node, no dependencies), HTTP tests of a deployable, and scans of served files and pages. |
| `features/` | The integration layer: anchored patches of the base viewer modules (`patches.mjs`), the statements and gate patches (`statements.mjs`), the credit line (`credit.mjs`), and the floor-click, floor-info, units-focus, visible-stage and zoom-mode modules. |
| `drops/cad/` | The 3D floor framing ("block view") module. |
| `drops/grid/` | The 2D plan zoom, the requirements grade tree, and the Show-units modules. |
| `reference/gate-function/` | The code of the serverless gate function: it serves the private statement stocks only while a flag is on, and lets an operator switch the flags (a Bearer token and a Blob store, both configured by environment variables; no values are included). |
| `reference/statements-ui/`, `reference/admin-ui/` | The statements panel code and the admin page code, as the builds patch them (read-only copies). |

## Build and run

Needs Node 22 or newer. There is nothing to install for the tools. The gate function uses the `@vercel/blob` SDK in production (not vendored here).

The builds start from a **base output folder** (a Build Output v3 folder that already contains the base viewer page and its data). It is not included. Point the tools at it with `--live <folder>` or the `ATLAS_BASE_OUTPUT` environment variable.

```
node tools/build-work.mjs   --run w01 --live <base output>
node tools/build-app.mjs    --run d01 --features --live <base output> [--l3 <data folder>]
node tools/build-app.mjs    --run P01 --features --at 3L --zoom3j --statements --clean-locked-comments --live <base output> [--l3 <data folder>] [--prev <manifest of what is deployed now>]
node tools/serve-output.mjs --output out/P01/.vercel/output --port 50900
node tools/serve-deploy.mjs --output out/P01/.vercel/output --port 50981 --store work/state-50981 --on fsi,builtup,area
node tools/test-deploy.mjs  P01 http://127.0.0.1:50981 http://127.0.0.1:50982
```

A build writes only under `out/<run>/`, refuses to overwrite a run, and never deploys. A deployable also gets an `OUTPUT-MANIFEST.sha256.txt` and a `DIFF-VS-LIVE.csv` (and `DIFF-VS-PRODUCTION.csv` with `--prev`) beside the output.

Environment variables used by the tools: `ATLAS_BASE_OUTPUT` (the base output folder), `ATLAS_SCAN_NAMES` (a list of names the served-file scan must refuse, as a regular expression body), `ATLAS_TEST_OUTLINE_IDS` (comma-separated ids for the framing tests), `ATLAS_KNOWN_NOTES`, `ATLAS_PLAN_NOTE` and `ATLAS_PLAN_NOTE_NEW` (data-specific steps).

The zoom lock (`tools/lib/zoom-lock.mjs`) fails a build when the files that make up the zoom and camera behaviour differ from a locked copy in `drops/locked-zoom/`. With no lock folder nothing is locked; `node tools/zoom-lock.mjs --update "<who approved it, when>" <run>` creates one from a run.

## What is not included

- The 3D building model, the floor drawings and plans, the requirement catalogs and indexes, the outline data, and every other data or content file of the viewer.
- The statement texts and figures (the private statement stocks) and the generator that writes them.
- The base viewer engine and pages (they live in the base output folder), and the converters of the second page's data folder (`tools/lib/l3-convert.mjs` and `tools/lib/outline-data.mjs` are empty stubs; `tools/wording.mjs` is an empty list).
- The locked copies of the zoom files, build outputs, work and state folders, screenshots, and any token, key, environment file or deployment link.

## What cannot run without the excluded parts

- Every build (`build-work`, `build-app`, `build-local`): they need the base output folder; the second page also needs its data folder.
- The browser tests: they need a built output to serve. The tests that read the data directly (home page, statements, units, data guards) are not included.
- The gate function: it needs its stock files (`data/3j/<key>.json`), a flag store and an admin token. `tools/serve-deploy.mjs` runs it against a built output with a local file store instead.
