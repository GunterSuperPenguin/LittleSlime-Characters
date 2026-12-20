import { packCharacterZip, unpackCharacterZip } from "./character-zip.server";
import { convertLegacyCharacter } from "../legacy/legacy-character.server";
import { importCharacterPortable, loadCharacterPortable } from "../storage/character-store.server";
import { parseJson, StorageError } from "../storage/storage-json.server";

export { maxCharacterArchiveBytes } from "./character-zip.server";

export async function exportCharacter(id: string): Promise<{ filename: string; data: Buffer }> {
  const { document, avatar } = await loadCharacterPortable(id);
  const main = { name: "main.json", bytes: Buffer.from(`${JSON.stringify(document, null, 2)}\n`) };
  return {
    filename: `character-${id}.zip`,
    data: await packCharacterZip(avatar ? [main, avatar] : [main]),
  };
}

export async function importCharacter(data: ArrayBuffer | Uint8Array) {
  const zip = data instanceof ArrayBuffer ? Buffer.from(data) : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const archive = await unpackCharacterZip(zip);
  const filename = archive.format === "legacy" ? "Config.json" : "main.json";
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(archive.main);
  } catch {
    throw new StorageError(`Файл ${filename} должен быть в кодировке UTF-8.`);
  }
  const document = parseJson(text, filename);
  const character = archive.format === "legacy" ? await convertLegacyCharacter(document, archive.notes) : document;
  return importCharacterPortable(character, archive.avatar);
}

export async function duplicateCharacter(id: string) {
  const { document, avatar } = await loadCharacterPortable(id);
  const suffix = " (копия)";
  const sourceName = String(document.name);
  let name = sourceName.slice(0, 100 - suffix.length).trimEnd();
  if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1);
  return importCharacterPortable({ ...document, name: name + suffix }, avatar);
}
