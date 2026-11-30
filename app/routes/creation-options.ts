import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { DEFAULT_ROUNDING_MODE } from "../math";
import { getRoundingMode, loadConfig, StorageError } from "../storage.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const id = new URL(request.url).searchParams.get("config") ?? "";
  try {
    const [config, roundingOverride] = await Promise.all([
      loadConfig(id),
      getRoundingMode(),
    ]);
    return json({
      ok: true as const,
      id: config.summary.id,
      classes: config.classes,
      races: config.races,
      traits: config.traits,
      levels: config.levels,
      inventory: config.inventory,
      bonuses: config.bonuses,
      roundingMode:
        roundingOverride ?? config.roundingMode ?? DEFAULT_ROUNDING_MODE,
    });
  } catch (error) {
    if (!(error instanceof StorageError)) throw error;
    return json(
      { ok: false as const, id, message: error.message },
      { status: error.status }
    );
  }
}
