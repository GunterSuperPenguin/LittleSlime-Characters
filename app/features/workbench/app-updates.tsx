import { Anchor, Button, Group, Stack, Text } from "@mantine/core";
import { Download, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { checkForUpdates, releasesUrl, type UpdateResult } from "./check-updates";

type UpdateState = UpdateResult | { status: "checking"; message: string };

export function AppUpdates({ version }: { version: string }) {
  const request = useRef<AbortController | null>(null);
  const [result, setResult] = useState<UpdateState>();
  const update = result?.status === "available" ? result : null;

  useEffect(() => () => request.current?.abort(), []);

  async function check() {
    const controller = new AbortController();
    request.current = controller;
    setResult({ status: "checking", message: "Проверяем обновления…" });
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      setResult(await checkForUpdates(version, controller.signal));
    } finally {
      clearTimeout(timeout);
    }
  }

  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text fw={650}>Обновления приложения</Text>
        <Anchor href={update?.releaseUrl ?? releasesUrl} target="_blank" rel="noopener noreferrer" size="sm">
          Релизы на GitHub
        </Anchor>
      </Group>
      <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
        Текущая версия: {version || "неизвестна"}
      </Text>
      <Group gap="xs">
        <Button
          type="button"
          variant="light"
          leftSection={<RefreshCw size={15} />}
          loading={result?.status === "checking"}
          onClick={check}
        >
          Проверить обновления
        </Button>
        <Button
          type="button"
          leftSection={<Download size={15} />}
          disabled={!update}
          onClick={() => {
            if (update) window.open(update.downloadUrl ?? update.releaseUrl, "_blank", "noopener,noreferrer");
          }}
        >
          Обновить
        </Button>
      </Group>
      <div role="status">
        {result && (
          <Text size="sm" c={result.status === "error" ? "red" : undefined} style={{ overflowWrap: "anywhere" }}>
            {result.message}
          </Text>
        )}
        {update && (
          <Text size="sm" c="dimmed">
            {update.downloadUrl
              ? "Нажмите «Обновить», чтобы скачать ZIP."
              : "Нажмите «Обновить» и скачайте ZIP со страницы релиза."}{" "}
            Сохраните изменения, закройте приложение и распакуйте архив в новую папку.
            Скопируйте туда папки characters, configs и файл settings.json.
          </Text>
        )}
      </div>
    </Stack>
  );
}
