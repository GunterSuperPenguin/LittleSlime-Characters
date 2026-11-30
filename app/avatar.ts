const avatarTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  gif: "image/gif",
  webp: "image/webp",
} as const;

type AvatarExtension = keyof typeof avatarTypes;
type AvatarMimeType = (typeof avatarTypes)[AvatarExtension];

export const AVATAR_FILE_ACCEPT = Object.keys(avatarTypes).map((extension) => `.${extension}`).join(",");
export const MAX_AVATAR_BYTES = 10 * 1024 * 1024;

const avatarUrlPrefixes = new Map<string, AvatarMimeType>(
  Object.values(avatarTypes).map((type) => [`data:${type};base64`, type]),
);
const maxEncodedLength = Math.ceil(MAX_AVATAR_BYTES / 3) * 4;
const maxPrefixLength = "data:image/svg+xml;base64,".length;

export function avatarMimeType(filename: string): AvatarMimeType | undefined {
  const dot = filename.lastIndexOf(".");
  if (dot < 0) return undefined;
  const extension = filename.slice(dot + 1).toLowerCase();
  return Object.hasOwn(avatarTypes, extension) ? avatarTypes[extension as AvatarExtension] : undefined;
}

function hasSvgRoot(encoded: string, header: string): boolean {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const encoding = header.startsWith("\xfe\xff") || header.startsWith("\x00<") ? "utf-16be"
    : header.startsWith("\xff\xfe") || header.startsWith("<\x00") ? "utf-16le" : "utf-8";
  return isSvgDocument(new TextDecoder(encoding).decode(bytes));
}

function isSvgDocument(text: string): boolean {
  let document = text.trimStart();
  // Skip XML headers and comments before checking the name of the document element.
  while (document.startsWith("<?") || document.startsWith("<!--") || document.startsWith("<!DOCTYPE")) {
    const terminator = document.startsWith("<?") ? "?>" : document.startsWith("<!--") ? "-->" : ">";
    const end = document.indexOf(terminator, 2);
    if (end === -1) return false;
    document = document.slice(end + terminator.length).trimStart();
  }
  return /^<(?:[\w.-]+:)?svg(?=[\s/>])/.test(document);
}

export function readAvatarDataUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > maxEncodedLength + maxPrefixLength) return null;
  const separator = value.indexOf(",");
  if (separator < 0 || separator >= maxPrefixLength) return null;
  const type = avatarUrlPrefixes.get(value.slice(0, separator));
  if (!type) return null;

  const encoded = value.slice(separator + 1);
  const padding = encoded.endsWith("==") ? 2 : Number(encoded.endsWith("="));
  const size = encoded.length / 4 * 3 - padding;
  if (encoded.length % 4 !== 0 || size <= 0 || size > MAX_AVATAR_BYTES
    || /[^A-Za-z0-9+/]/.test(encoded.slice(0, encoded.length - padding))) return null;

  const header = atob(encoded.slice(0, 16));
  const matches = {
    "image/png": header.startsWith("\x89PNG\r\n\x1a\n"),
    "image/jpeg": header.startsWith("\xff\xd8\xff"),
    "image/gif": header.startsWith("GIF87a") || header.startsWith("GIF89a"),
    "image/webp": header.startsWith("RIFF") && header.slice(8, 12) === "WEBP",
  };
  return (type === "image/svg+xml" ? hasSvgRoot(encoded, header) : matches[type]) ? value : null;
}
