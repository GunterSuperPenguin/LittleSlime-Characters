# LittleSlime Characters

A local tabletop RPG character manager built with Node.js, Remix, TypeScript, and Mantine. Manage characteristics, inventory, abilities, and journal notes. Magic and Reference Books are reserved for later work.

## Run on Linux or Windows

Install Node.js 22 or newer. In a terminal at the project folder, run these same commands on either operating system:

```sh
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser. Keep the terminal open while using the app. After building, `npm start` runs the production build and works offline. Use `npm run dev` for development and `npm run typecheck` to check the TypeScript source.

To copy an existing build to another PC, copy `build/`, `server.mjs`, `package.json`, `package-lock.json`, `version.txt`, and the `configs/` and `characters/` data folders. Include `settings.json` if you want to keep your selected configuration. Run `npm ci --omit=dev` on the destination PC followed by `npm start`.

## Local files

```text
configs/
  default/casts.json
  gunter/
    casts.json
    Class.json
    Race.json
    Effects.json
    TypesDamage.json
    urls.json
  <config-id>/
characters/
  mira-vale/main.json
  <character-id>/main.json
settings.json
version.txt
```

Use **New character** to create a character folder. Use **Save character** to persist edits from any tab, including custom abilities and journal notes. Existing character files without abilities or notes open with empty lists.

## Configuration

The bundled `gunter` folder contains the six catalogs from [dnd-configs-gunter](https://github.com/GunterSuperPenguin/dnd-configs-gunter). It is selected automatically when there is no saved choice. Settings shows the loaded filenames and entry counts. To use another configuration, add its files to `configs/<config-id>/` and refresh the list, or select its catalog files together with **Import and load**. Older configurations containing only `casts.json` still load. The selection is saved in `settings.json`.

## Abilities and journal

Choose a configured class and race in **Characteristics** to see their base abilities in **Abilities**. Add your own abilities in the same tab. Inherited abilities follow the active configuration and the character’s class and race. Branch tiers require separate progression rules.

In **Journal**, create and switch between multiple Markdown notes. Use the toolbar for bold, italics, underline, and strikethrough. Note-wide controls set the alignment, font family, and size. Use **Preview** to see the formatted note.

Set `LITTLESLIME_DATA_DIR` before starting the app to use a different folder for `configs/`, `characters/`, and `settings.json`. The server creates data folders as needed. To start with the samples in a separate data directory, copy both folders into it first. Set `PORT` before starting the production server if port `3000` is already in use.
