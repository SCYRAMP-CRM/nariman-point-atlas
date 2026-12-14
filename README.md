# Nariman Point Atlas

Made by Vivek Bhole.

A browser viewer for the floors of a large office building: a 3D model with a floor-by-floor view, a plan view, a requirements search, and area statements (FSI under regulation 33(19), built-up area and construction area, per floor).

## What is in this repository

`vercel-output/` is the code that is deployed, in the layout of a Vercel Build Output (version 3):

- `static/3j/` : the viewer page, its scripts (`lib/`), styles and the admin screen (`admin/`).
- `static/atlas/` : the second page (Option 3L), same viewer code.
- `static/lib/`, `static/assets/` : shared viewer code and styles.
- `functions/atlas-gate.func/` : the small server function that gates the private statements and the admin on/off switches (`gate.js`, `blob-store.js`, `index.js`).
- `config.json` : routes and security headers.

- `source/` : the build scripts, tests and feature modules that produce and check that output (see `source/README.md`).

## What is not included

The building data is private and is not part of this repository: the model, drawings, plans, requirement lists, the area and FSI statements, the tender material and any tokens or keys. Without that data the pages open but show no building. The function reads its settings (admin token, storage token) from the host's environment at run time; none are stored here.

## Updates

This repository is updated each time a new version is published.

