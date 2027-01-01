# Project agent guidance

The Procedural Texture Lab is a library of the game [Drusniel World Builder](https://github.com/danielsobrado/drusniel-world-builder), and a
Lab to make and judge what the library gives. Keep this file and `CLAUDE.md` under 200 lines each.

## A library first

Whatever a scene or tool of the Lab can do, the library can give to a game: exported, typed, documented and working with
WebGPU, never locked in the Lab's own page. The game moves its pin to a commit of `main` to use it and copies nothing.

Everything must fit any place in any world: looks are rows of data, shapes grow from rules and a seed, and nothing is tuned
to one scene, camera or seed. Files are not too big unless really necessary and are always SOLID.

## Work

Commit to `main` and push it; no branches, no GitHub Actions. Run `npm run ci` before a push.

## Reference screenshots

`screenshots/` is the source of truth for how this Lab looks now: one folder for each minor version, with scenes that
together show all it can do. Beside each picture stands a file of the same name, `.md`, that says how to take it again.
Both are made by `npm run screenshots` from the rows of `screenshots/scenes.json`; never by hand.

Take a scene again when its look changes, in the same commit, and add a row for a new kind of scene. The folder of an older
version stays as it was, for comparison; do not make folders for patch versions or for versions that had none. Blind critics
compare these pictures between versions, between the Lab and the game, and with scenes of other games.
