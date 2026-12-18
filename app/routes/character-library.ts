import {
  json,
  MaxPartSizeExceededError,
  unstable_createMemoryUploadHandler,
  unstable_parseMultipartFormData,
  type ActionFunctionArgs,
} from "@remix-run/node";
import { duplicateCharacter, importCharacter } from "../server/archives/character-archive.server";
import { maxCharacterArchiveBytes } from "../server/archives/character-zip.server";
import { deleteCharacter } from "../server/storage/character-store.server";
import { StorageError } from "../server/storage/storage-json.server";

type LibraryResult = { ok: true; characterId: string } | { ok: false; message: string };

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") {
    return json<LibraryResult>({ ok: false, message: "Для внесения изменений используйте метод POST." }, { status: 405 });
  }
  const origin = request.headers.get("Origin");
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get("Sec-Fetch-Site") === "cross-site") {
    return json<LibraryResult>({ ok: false, message: "Откройте приложение по его локальному адресу." }, { status: 403 });
  }

  try {
    const contentType = request.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
    if (contentType === "multipart/form-data") {
      const length = Number(request.headers.get("Content-Length"));
      if (length > maxCharacterArchiveBytes + 64 * 1024) {
        throw new StorageError("ZIP-архив превышает допустимый размер.", 413);
      }
      let archiveReceived = false;
      const upload = unstable_createMemoryUploadHandler({ maxPartSize: maxCharacterArchiveBytes });
      const form = await unstable_parseMultipartFormData(request, (part) => {
        if (archiveReceived || part.name !== "archive" || !part.filename) {
          throw new StorageError("Загрузите один ZIP-архив персонажа.");
        }
        archiveReceived = true;
        return upload(part);
      }).catch((error: unknown) => {
        if (error instanceof StorageError || error instanceof MaxPartSizeExceededError) throw error;
        throw new StorageError("Не удалось прочитать загруженный ZIP-архив.");
      });
      const archive = form.get("archive");
      if (!archive || typeof archive === "string" || !archive.size || !/\.zip$/i.test(archive.name)) {
        throw new StorageError("Выберите ZIP-архив персонажа.");
      }
      const character = await importCharacter(await archive.arrayBuffer());
      return json<LibraryResult>({ ok: true, characterId: character.id });
    }

    if (contentType !== "application/x-www-form-urlencoded") {
      throw new StorageError("Некорректный формат запроса.");
    }
    const form = await request.formData();
    const id = form.get("characterId");
    if (typeof id !== "string" || !id) throw new StorageError("Выберите персонажа.");
    switch (form.get("intent")) {
      case "duplicate": {
        const character = await duplicateCharacter(id);
        return json<LibraryResult>({ ok: true, characterId: character.id });
      }
      case "delete":
        await deleteCharacter(id);
        return json<LibraryResult>({ ok: true, characterId: id });
      default:
        throw new StorageError("Неизвестное действие.");
    }
  } catch (error) {
    if (error instanceof MaxPartSizeExceededError) {
      return json<LibraryResult>({ ok: false, message: "ZIP-архив превышает допустимый размер." }, { status: 413 });
    }
    if (error instanceof StorageError) {
      return json<LibraryResult>({ ok: false, message: error.message }, { status: error.status });
    }
    console.error(error);
    return json<LibraryResult>({ ok: false, message: "Не удалось выполнить операцию с персонажем." }, { status: 500 });
  }
}
