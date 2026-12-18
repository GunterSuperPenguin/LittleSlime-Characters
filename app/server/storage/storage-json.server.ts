export class StorageError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = "StorageError";
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new StorageError(`Файл ${label} содержит некорректный JSON.`);
  }
}
