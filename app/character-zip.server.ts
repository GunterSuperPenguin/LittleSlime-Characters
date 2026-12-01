import { promisify } from "node:util";
import { deflateRaw, inflateRaw } from "node:zlib";
import { MAX_AVATAR_BYTES } from "./avatar";
import { StorageError } from "./storage-json.server";

const maxCharacterDocumentBytes = 32 * 1024 * 1024;
export const MAX_CHARACTER_ARCHIVE_BYTES = maxCharacterDocumentBytes + MAX_AVATAR_BYTES + 128 * 1024;

const endRecordSize = 22;
const directoryHeaderSize = 46;
const localHeaderSize = 30;
const endRecord = 0x06054b50;
const directoryHeader = 0x02014b50;
const localHeader = 0x04034b50;
const dataDescriptor = 0x08074b50;
const utf8Flag = 0x0800;
const descriptorFlag = 0x0008;
const deflate = promisify(deflateRaw);
const inflate = promisify(inflateRaw);

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value;
});

function checksum(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

type ArchiveFile = { name: string; bytes: Buffer };

function archiveError(): never {
  throw new StorageError("Повреждённый или неподдерживаемый ZIP-архив персонажа.");
}

function sizeError(): never {
  throw new StorageError("Превышен максимальный размер ZIP-архива персонажа.", 413);
}

function fileLimit(name: string): number {
  if (name === "main.json") return maxCharacterDocumentBytes;
  if (/^avatar\.(?:png|jpe?g|svg|gif|webp)$/.test(name)) return MAX_AVATAR_BYTES;
  throw new StorageError("ZIP-архив должен содержать main.json и, при наличии, файл аватара.");
}

export async function packCharacterZip(files: readonly ArchiveFile[]): Promise<Buffer> {
  const localRecords: Buffer[] = [];
  const directoryRecords: Buffer[] = [];
  let offset = 0;
  let directorySize = 0;

  for (const { name, bytes } of files) {
    if (bytes.length > fileLimit(name)) sizeError();
    const filename = Buffer.from(name);
    const compressed = await deflate(bytes);
    const useDeflate = compressed.length < bytes.length;
    const payload = useDeflate ? compressed : bytes;
    const method = useDeflate ? 8 : 0;
    const crc = checksum(bytes);

    const local = Buffer.alloc(localHeaderSize);
    local.writeUInt32LE(localHeader, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(utf8Flag, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(33, 12); // January 1, 1980, the earliest DOS date.
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(filename.length, 26);

    const directory = Buffer.alloc(directoryHeaderSize);
    directory.writeUInt32LE(directoryHeader, 0);
    directory.writeUInt16LE(20, 4);
    local.copy(directory, 6, 4, localHeaderSize);
    directory.writeUInt32LE(offset, 42);

    localRecords.push(local, filename, payload);
    directoryRecords.push(directory, filename);
    offset += local.length + filename.length + payload.length;
    directorySize += directory.length + filename.length;
  }

  const end = Buffer.alloc(endRecordSize);
  end.writeUInt32LE(endRecord, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localRecords, ...directoryRecords, end]);
}

function findEndRecord(zip: Buffer): number {
  const limit = Math.max(0, zip.length - endRecordSize - 0xffff);
  for (let offset = zip.length - endRecordSize; offset >= limit; offset--) {
    if (zip.readUInt32LE(offset) === endRecord
      && offset + endRecordSize + zip.readUInt16LE(offset + 20) === zip.length) return offset;
  }
  return archiveError();
}

type ZipEntry = {
  path: string;
  isDirectory: boolean;
  offset: number;
  flags: number;
  method: number;
  crc: number;
  packedSize: number;
  size: number;
};

function readDirectory(zip: Buffer) {
  const end = findEndRecord(zip);
  const count = zip.readUInt16LE(end + 10);
  const start = zip.readUInt32LE(end + 16);
  const size = zip.readUInt32LE(end + 12);
  if (count < 1 || count > 3 || start + size !== end
    || zip.readUInt32LE(end + 4) !== 0 || zip.readUInt16LE(end + 8) !== count) archiveError();

  const entries: ZipEntry[] = [];
  let cursor = start;
  for (let index = 0; index < count; index++) {
    if (cursor + directoryHeaderSize > end || zip.readUInt32LE(cursor) !== directoryHeader) archiveError();
    const filenameLength = zip.readUInt16LE(cursor + 28);
    const extraLength = zip.readUInt16LE(cursor + 30);
    const commentLength = zip.readUInt16LE(cursor + 32);
    const filenameStart = cursor + directoryHeaderSize;
    const next = filenameStart + filenameLength + extraLength + commentLength;
    if (filenameLength === 0 || next > end || zip.readUInt16LE(cursor + 34) !== 0) archiveError();

    const path = zip.toString("utf8", filenameStart, filenameStart + filenameLength);
    const isDirectory = path.endsWith("/");
    const mode = zip.readUInt16LE(cursor + 40) & 0o170000;
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    if ((zip[cursor + 5] === 3 && mode !== 0 && mode !== (isDirectory ? 0o040000 : 0o100000))
      || (flags & ~(utf8Flag | descriptorFlag | 0x0006)) !== 0 || (method !== 0 && method !== 8)) archiveError();

    entries.push({
      path, isDirectory, flags, method,
      offset: zip.readUInt32LE(cursor + 42),
      crc: zip.readUInt32LE(cursor + 16),
      packedSize: zip.readUInt32LE(cursor + 20),
      size: zip.readUInt32LE(cursor + 24),
    });
    cursor = next;
  }
  if (cursor !== end) archiveError();
  return { entries, start };
}

async function unpackEntry(zip: Buffer, entry: ZipEntry, nextOffset: number): Promise<Buffer> {
  const { offset, flags, method, crc, packedSize, size, path } = entry;
  if (offset + localHeaderSize > nextOffset || zip.readUInt32LE(offset) !== localHeader) archiveError();
  if (zip.readUInt16LE(offset + 6) !== flags || zip.readUInt16LE(offset + 8) !== method) archiveError();

  const filenameStart = offset + localHeaderSize;
  const filenameEnd = filenameStart + zip.readUInt16LE(offset + 26);
  const dataStart = filenameEnd + zip.readUInt16LE(offset + 28);
  const dataEnd = dataStart + packedSize;
  if (dataEnd > nextOffset || zip.toString("utf8", filenameStart, filenameEnd) !== path) archiveError();

  if (!(flags & descriptorFlag)) {
    if (zip.readUInt32LE(offset + 14) !== crc || zip.readUInt32LE(offset + 18) !== packedSize
      || zip.readUInt32LE(offset + 22) !== size || dataEnd !== nextOffset) archiveError();
  } else {
    const length = nextOffset - dataEnd;
    const start = length === 16 && zip.readUInt32LE(dataEnd) === dataDescriptor ? dataEnd + 4 : dataEnd;
    if (start + 12 !== nextOffset || zip.readUInt32LE(start) !== crc
      || zip.readUInt32LE(start + 4) !== packedSize || zip.readUInt32LE(start + 8) !== size) archiveError();
  }

  const compressed = zip.subarray(dataStart, dataEnd);
  let bytes = compressed;
  if (method === 8) {
    try {
      bytes = await inflate(compressed, { maxOutputLength: Math.max(1, size) });
    } catch {
      return archiveError();
    }
  }
  if (bytes.length !== size || checksum(bytes) !== crc) archiveError();
  return bytes;
}

export async function unpackCharacterZip(zip: Buffer): Promise<{ main: Buffer; avatar?: ArchiveFile }> {
  if (zip.length > MAX_CHARACTER_ARCHIVE_BYTES) sizeError();
  const { entries, start } = readDirectory(zip);
  const ordered = entries.sort((left, right) => left.offset - right.offset);
  if (ordered[0].offset !== 0 || ordered.some(({ offset }, index) =>
    offset >= start || (index > 0 && offset === ordered[index - 1].offset))) archiveError();

  let main: Buffer | undefined;
  let avatar: ArchiveFile | undefined;
  let root: string | undefined;
  let directory: string | undefined;
  for (const [index, entry] of ordered.entries()) {
    const parts = (entry.isDirectory ? entry.path.slice(0, -1) : entry.path).split("/");
    if (parts.length > 2 || parts.some((part) => !part || part === "." || part === ".." || /[\x00-\x1f\\:]/.test(part))) archiveError();
    const name = parts[parts.length - 1];
    if (entry.isDirectory) {
      if (parts.length !== 1 || entry.size !== 0 || directory !== undefined) archiveError();
      directory = name;
    } else {
      const currentRoot = parts.length === 2 ? parts[0] : "";
      if ((root !== undefined && root !== currentRoot) || (name === "main.json" ? main : avatar)) archiveError();
      root = currentRoot;
      if (entry.size > fileLimit(name)) sizeError();
    }
    const bytes = await unpackEntry(zip, entry, ordered[index + 1]?.offset ?? start);
    if (!entry.isDirectory) {
      if (name === "main.json") main = bytes;
      else avatar = { name, bytes };
    }
  }

  if (!main || (directory !== undefined && root !== directory)) archiveError();
  return { main, avatar };
}
