# LittleSlime Characters

A local tabletop RPG character manager built with Node.js, Remix, TypeScript, and Mantine. Manage characteristics, inventory, abilities, spells, and journal notes alongside your game's reference books.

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
    main.json
    traits.json
  <config-id>/
characters/
  mira-vale/main.json
  <character-id>/main.json
settings.json
version.txt
```

Use **New character** to create a character folder. Use **Save character** to persist edits from any tab, including custom abilities and journal notes. Existing character files without abilities or notes open with empty lists.

## Configuration

The bundled `gunter` folder contains the data files from [dnd-configs-gunter](https://github.com/GunterSuperPenguin/dnd-configs-gunter). It is selected automatically when there is no saved choice. Settings shows the loaded filenames and entry counts. To use another configuration, add its files to `configs/<config-id>/` and refresh the list, or select its catalog files together with **Import and load**. Older configurations containing only `casts.json` still load. The selection is saved in `settings.json`.

## Characteristics and health

The stats panel beside the character sidebar mirrors your character's attributes, skills, and roll modifiers across all tabs. The sidebar shows character details and health. Edit scores and Current HP in **Characteristics**. Maximum HP is read-only and equals Constitution × 10 × the selected class's `health_multiplier` × (1 + level / 10). Classes without a configured multiplier use 1. Current HP is saved separately and can exceed the calculated maximum. Inventory carry capacity equals Strength × 40.

Choose **Use configuration default** in **Settings** to use the active configuration’s rounding rule from `main.json`, or select a local override. Choose **Rounding rule** to round calculated results to the nearest value (0), down toward negative infinity (1), or up toward positive infinity (2). Standard rounding sends halfway values away from zero. Max Health and roll modifiers use whole numbers, carried weight uses up to three decimal places, and progress percentages use two.

## Abilities and journal

Choose a configured class and race in **Characteristics** to see their base abilities in **Abilities**. Add your own abilities in the same tab. Inherited abilities follow the active configuration and the character’s class and race. Branch tiers require separate progression rules.

In **Abilities**, choose a backstory and add traits from `traits.json`. The app checks prerequisites using character scores, the chosen backstory, and learned spells. Traits that require information unavailable on the sheet stay blocked. Use **Save character** to keep your selections.

In **Journal**, create and switch between multiple Markdown notes. Use the toolbar for bold, italics, underline, and strikethrough. Note-wide controls set the alignment, font family, and size. Use **Preview** to see the formatted note.

## Magic

Use **Add spells** to browse the active configuration, select multiple spells, and add them to the character's learned list. Activate or deactivate learned spells individually. The selected class's base `spell_slots` value determines how many spells can be active. Classes without a configured value have zero active slots. Lowering the limit keeps excess spells learned and deactivates them when the character is saved.

Use **Save character** to persist learned and active spells. A learned spell keeps its description and other details when you switch configurations.

## Reference Books

**Reference Books** shows the pages listed in the active configuration's `urls.json`. Choose a page to view it in the app. Use **Open in browser** for sites that block embedding, including the bundled Google Sites rules. External pages require an internet connection.

## Runtime options

Set `LITTLESLIME_DATA_DIR` before starting the app to use a different folder for `configs/`, `characters/`, and `settings.json`. The server creates data folders as needed. To start with the samples in a separate data directory, copy both folders into it first. Set `PORT` before starting the production server if port `3000` is already in use.
