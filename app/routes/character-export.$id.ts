import type { LoaderFunctionArgs } from "@remix-run/node";
import { exportCharacter } from "../server/archives/character-archive.server";
import { StorageError } from "../server/storage/storage-json.server";

export async function loader({ params }: LoaderFunctionArgs) {
  try {
    const { filename, data } = await exportCharacter(params.id ?? "");
    const encodedName = encodeURIComponent(filename).replace(/[!'()*]/g, (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`
    );
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="character.zip"; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof StorageError) {
      return new Response(error.message, { status: error.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    throw error;
  }
}
