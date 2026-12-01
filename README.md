# LittleSlime Characters

A local tabletop RPG character manager built with Node.js, Remix, TypeScript, and Mantine. Manage characteristics, inventory, abilities, spells, and journal notes alongside your game's reference books.

## Start on Windows

1. Right-click the ZIP, choose **Extract All**, then choose **Extract**.
2. Open the extracted **LittleSlime-Characters** folder and double-click **start.bat**.
3. If asked to install Node.js or download the app packages, press **Y** for Yes or **N** for No. Node.js is installed through Windows Package Manager (WinGet).
4. Wait for the app to open in your browser. If the browser does not open, enter [http://127.0.0.1:3000](http://127.0.0.1:3000) in its address bar.
5. Keep the launcher window open while you use the app. Close it when you are finished.

The first setup needs an internet connection. If WinGet is unavailable, install or update **App Installer** in the Microsoft Store, then open **start.bat** again.

## Start on Linux

Install Node.js 22 or newer and npm. Extract the ZIP, open a terminal in the extracted folder, and run:

```sh
./start.sh
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in your browser. Keep the terminal open while using the app.

## Run from the source

Run `npm ci`, `npm run build`, and `npm start` from the project directory. After building and installing the required packages, `npm start` runs offline. Use `npm run dev` for development and `npm run typecheck` to check the TypeScript source.

To copy an existing build to another PC, copy `build/`, `server.mjs`, `package.json`, `package-lock.json`, `version.txt`, and the `configs/` and `characters/` data folders. Include `settings.json` if you want to keep your selected configuration. Run `npm ci --omit=dev` on the destination PC followed by `npm start`.

## Local files

```text
configs/
  default/casts.json
  <config-id>/
characters/
  mira-vale/main.json
  <character-id>/
    main.json
    avatar-<hash>.<extension>
settings.json
version.txt
```

Use **New character** to open the five-step wizard. Choose an installed system, fill in the character's identity and background, choose a class, allocate attributes and skills and choose traits, then set starting gear and currency. The character keeps its selected system. Use **Save character** to persist later sheet edits, including custom abilities and journal notes. Existing character files without abilities or notes open with empty lists.

Click the character portrait to choose a PNG, JPG, JPEG, SVG, GIF, or WebP avatar. The portrait updates immediately. Use **Save character** to keep the avatar as a separate image file in the character’s folder. Older inline avatars move to a separate file on the next save.

Use the sheet’s actions menu to duplicate or delete a character, or to export the saved sheet and its avatar as a ZIP file. Use **Import character** beside the character list to open a ZIP export. Import and duplication create independent character entries with new IDs. Character archives reference the rules configuration by ID. Install that configuration separately if you want its rules and catalogs on another device.

**Import character** also converts older DND Helper ZIP saves containing `Config.json`, an optional portrait, and RTF notes. The converter matches class, race, branch ranks, and spell details against the corresponding installed rules configuration when available. It keeps unsupported legacy settings and original out-of-range values in the journal. Legacy RTF notes become plain-text journal entries.

The wizard reads available levels, accumulated attribute points, and trait slots from the selected system's `levels.json`. Level 1 in the Gunter configuration starts with 66 attribute points. The creation ranges for base scores are 4–16 for attributes and 3–20 for skills. Each skill group gets its attribute's base score × the number of skills in the group × 0.6, rounded using the selected rounding rule. The group budget covers at least the minimum score for each skill. Starting items can be at most Poor quality.

## Configuration

In Settings, paste a link to a public GitHub repository, folder, or configuration file and use the GitHub download button. For example, paste the [dnd-configs-gunter repository link](https://github.com/GunterSuperPenguin/dnd-configs-gunter). A file link downloads the supported configuration files from its containing folder. To refresh the local copy, select the configuration and use its GitHub update button. Repository links follow the default branch, and links to commits stay pinned to that revision.

Settings displays the name and author from `main.json` along with the loaded filenames and entry counts. Add local files to `configs/<config-id>/` and refresh the list, or import the catalog files together through Settings. Older configurations containing only `casts.json` still load. The active selection is saved in `settings.json`.

## Characteristics and health

The stats panel beside the character sidebar mirrors your character's attributes, skills, and roll modifiers across all tabs. The sidebar shows character details and health. Turn on **Edit mode** in the top-right corner to change the character’s name, race, class, attributes, and skills in **Characteristics**, or their background, traits, and custom abilities in **Abilities**. Current HP is editable from the sheet header. Base HP equals Constitution × 10 × the selected class's `health_multiplier`, which defaults to 1. Maximum HP starts at Base HP + Base HP × 0.1 × (level − 1), then applies other HP modifiers. Current HP is saved separately and can exceed the calculated maximum.

Body KD equals the effective Constitution score plus the race's `kd_bonus` and the KD of equipped armor and shields. Head KD is the KD of equipped helmets. Each equipped inventory row contributes once, regardless of its quantity.

Passive Insight equals 10 plus the current Insight roll modifier and measures a character's ability to detect lies without rolling.

The active configuration's optional `bonus.json` applies matching score, movement, combat, and spell-slot rules. The character sheet also shows supplemental values and matching rule descriptions.

Choose **Use configuration default** in **Settings** to use the active configuration’s rounding rule from `main.json`, or select a local override. Choose **Rounding rule** to round calculated results to the nearest value (0), down toward negative infinity (1), or up toward positive infinity (2). Standard rounding sends halfway values away from zero. Max Health and roll modifiers use whole numbers, carried weight uses up to three decimal places, and progress percentages use two.

## Inventory

The **Wallet** in **Characteristics** holds up to 1,000 coins across platinum, gold, silver, and copper. Every 10 coins add 1 unit to the character's carried weight.

Use **Add item** to create a custom item or start with a template from the active configuration. Search the template cards by name or filter them by category. Choose a card to fill in the editable item details, or choose **Custom item** to start from scratch. Changing the category changes the available fields. Write descriptions in Markdown and use **Preview** to check the formatting. Click an item name to read its description. Use the row actions to duplicate or remove an item. Inventory copies start unequipped.

Weapon heaviness requires Strength equal to 20 × heaviness. Each missing Strength point adds a −2 combat roll penalty. After other damage modifiers, add 5 × quality rank × heaviness to the attack. For bladed weapons, this bonus counts as slashing damage. On a critical hit, add the heaviness bonus once after doubling the modified base damage.

Use **Add buff** in the item editor to assign a modifier from the active configuration's `buffs.json`. Templates include their configured modifiers. Equip the item to apply its bonuses. If a template asks you to choose an attribute or skill, select it in the editor. Situational modifiers show their conditions in the item details.

Use `item-categories.json` to set categories and their display order. An optional `fields` array on a category controls the order and visibility of its fields. For example, `["name", "quantity", "weight", "equipped", "armorClass", "description"]` shows the main armor controls. Field keys are defined in `app/inventory-config.ts`. The item catalogs in the active configuration supply templates, and `armor-types.json` supplies armor type choices. Carry capacity starts at (Strength × 40 + racial `carry_weight_bonus`) × racial `carry_weight_multiplier`. Equipment buffs apply after that calculation.

## Leveling up

Choose **Level up** in the sheet header to see the next level’s rewards. Allocate any attribute points and trait choices awarded at that level, and spend available class points in the progression tree. Raising a base attribute grants its skill group the difference between the old and new rounded skill budgets. Allocate those points in the same window. Confirm the level-up to save the new level and your choices together. Unspent class points can be used later from the **Abilities** tab in Edit mode.

## Abilities and journal

Choose a configured class and race in **Characteristics** to see their base abilities in **Abilities**. In Edit mode, you can add, duplicate, or remove custom abilities in the same tab. Inherited abilities follow the active configuration and the character’s class and race. The progression tree starts at rank 1 and displays learned ranks and their benefits. Each rank costs one class point and unlocks the next rank in its branch, subject to the system’s development milestones.

In **Abilities**, choose a backstory and add traits from `traits.json`. The app checks prerequisites using character scores, the chosen backstory, and learned spells. Traits that require information unavailable on the sheet stay blocked. Use **Save character** to keep your selections.

In **Journal**, create, duplicate, and remove Markdown notes. Use the toolbar for bold, italics, underline, and strikethrough. Note-wide controls set the alignment, font family, and size. Use **Preview** to see the formatted note.

## Magic

Use **Add spells** to browse the active configuration, select multiple spells, and add them to the character's learned list. Activate or deactivate learned spells individually. The selected class's `spell_slots` value, learned branch tiers, and applicable bonus rules determine how many spells can be active. Classes without a configured value start with zero active slots. Lowering the limit keeps excess spells learned and deactivates them when the character is saved.

Use **Save character** to persist learned and active spells. A learned spell keeps its description and other details when you switch configurations.

## Reference Books

**Reference Books** shows the pages listed in the active configuration's `urls.json`. Choose a page to view it in the app. Use **Open in browser** for sites that block embedding, including the bundled Google Sites rules. External pages require an internet connection.

## Runtime options

Set `LITTLESLIME_DATA_DIR` before starting the app to use a different folder for `configs/`, `characters/`, and `settings.json`. The server creates data folders as needed. To start with the samples in a separate data directory, copy both folders into it first. Set `PORT` before starting the production server if port `3000` is already in use.
