import { StorageError } from "../storage/storage-json.server";

const maxNoteBytes = 1024 * 1024;
const maxJournalLength = 100_000;
const maxGroupDepth = 256;

const ignoredDestinations = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "objdata",
  "filetbl", "listtable", "listoverridetable", "generator", "themedata", "datastore",
  "header", "headerl", "headerr", "headerf", "footer", "footerl", "footerr", "footerf",
  "footnote", "annotation",
]);

const controlText = new Map([
  ["par", "\n\n"], ["line", "  \n"], ["tab", "\t"], ["cell", "\t"], ["row", "\n\n"],
  ["bullet", "•"], ["emdash", "—"], ["endash", "–"], ["lquote", "‘"], ["rquote", "’"],
  ["ldblquote", "“"], ["rdblquote", "”"], ["enspace", " "], ["emspace", " "],
]);

const escapedText = new Map([
  ["\\", "\\"], ["{", "{"], ["}", "}"], ["~", "\u00a0"], ["-", "\u00ad"], ["_", "\u2011"],
]);

type Group = { unicodeFallback: number; decoder: TextDecoder; ignored: boolean };

function noteError(): never {
  throw new StorageError("Файл записи старого формата содержит некорректный RTF.");
}

function codePageDecoder(codePage: number): TextDecoder {
  if (codePage === 65001) return new TextDecoder("utf-8");
  try {
    return new TextDecoder(`windows-${codePage}`);
  } catch {
    return new TextDecoder("windows-1252");
  }
}

function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>|~#]/g, "\\$&")
    .replace(/^(\s*)([-+])(?=\s|$)/gm, "$1\\$2")
    .replace(/^(\s*)(\d+)([.)])(?=\s|$)/gm, "$1$2\\$3")
    .replace(/^(\s*)([-=]{3,})\s*$/gm, "$1\\$2");
}

/** Extracts displayed text into Markdown without importing RTF objects or formatting. */
export function readLegacyNoteRtf(bytes: Buffer): string {
  if (bytes.length > maxNoteBytes) throw new StorageError("Файл записи старого формата слишком велик.", 413);
  const source = bytes.toString("latin1").replace(/^\xef\xbb\xbf/, "").trim();
  if (!/^\{\\rtf1\b/.test(source)) noteError();

  let group: Group = { unicodeFallback: 1, decoder: codePageDecoder(1252), ignored: false };
  const parents: Group[] = [];
  let fallbackRemaining = 0;
  let outputLength = 0;
  const output: string[] = [];
  const textBytes: number[] = [];
  const word = /([a-z]+)(-?\d+)? ?/iy;

  function append(text: string) {
    outputLength += text.length;
    if (outputLength > maxJournalLength) throw new StorageError("Текст записи старого формата слишком велик.", 413);
    output.push(text);
  }

  function flush() {
    if (!textBytes.length) return;
    append(group.decoder.decode(Uint8Array.from(textBytes)));
    textBytes.length = 0;
  }

  function consumeFallback(): boolean {
    if (!fallbackRemaining) return false;
    fallbackRemaining--;
    return true;
  }

  function appendByte(byte: number) {
    if (!group.ignored && !consumeFallback()) textBytes.push(byte);
  }

  for (let cursor = 0; cursor < source.length; cursor++) {
    const character = source[cursor];
    if (character === "{" || character === "}") {
      flush();
      fallbackRemaining = 0;
      if (character === "{") {
        if (parents.length >= maxGroupDepth) noteError();
        parents.push(group);
        group = { ...group };
      } else {
        const parent = parents.pop();
        if (!parent || (!parents.length && cursor !== source.length - 1)) noteError();
        group = parent;
      }
      continue;
    }
    if (character === "\r" || character === "\n") continue;
    if (character !== "\\") {
      appendByte(source.charCodeAt(cursor));
      continue;
    }

    const symbol = source[++cursor];
    if (symbol === "'") {
      const pair = source.slice(cursor + 1, cursor + 3);
      if (!/^[\da-f]{2}$/i.test(pair)) noteError();
      appendByte(Number.parseInt(pair, 16));
      cursor += 2;
      continue;
    }
    if (symbol === "*") {
      flush();
      group.ignored = true;
      continue;
    }

    word.lastIndex = cursor;
    const token = word.exec(source);
    if (!token) {
      const text = escapedText.get(symbol);
      if (text && !group.ignored && !consumeFallback()) {
        flush();
        append(text);
      }
      continue;
    }

    cursor = word.lastIndex - 1;
    const control = token[1].toLowerCase();
    const parameter = Number(token[2]);
    if (control === "bin") {
      if (!Number.isSafeInteger(parameter) || parameter < 0 || cursor + parameter >= source.length) noteError();
      cursor += parameter;
      consumeFallback();
      continue;
    }
    if (group.ignored || consumeFallback()) continue;
    flush();

    if (ignoredDestinations.has(control)) group.ignored = true;
    else if (control === "uc") {
      if (!Number.isSafeInteger(parameter) || parameter < 0) noteError();
      group.unicodeFallback = parameter;
    } else if (control === "ansicpg") group.decoder = codePageDecoder(parameter);
    else if (control === "u") {
      if (!Number.isInteger(parameter) || parameter < -32768 || parameter > 65535) noteError();
      append(String.fromCharCode(parameter & 0xffff));
      fallbackRemaining = group.unicodeFallback;
    } else {
      const text = controlText.get(control);
      if (text) append(text);
    }
  }

  if (parents.length) noteError();
  const markdown = escapeMarkdown(output.join("").trimEnd());
  if (markdown.length > maxJournalLength) throw new StorageError("Текст записи старого формата слишком велик.", 413);
  return markdown;
}
