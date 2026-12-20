import { Alert, Button, FileInput, Group, Modal, Stack, Text } from "@mantine/core";
import { useFetcher } from "@remix-run/react";
import { useEffect, useRef, useState } from "react";
import type { action } from "../../routes/character-library";

export type CharacterLibraryOperation =
  | { kind: "import" }
  | { kind: "duplicate" | "delete"; id: string; name: string; dirty: boolean };

const titles = {
  import: "Импорт персонажа",
  duplicate: "Дублирование персонажа",
  delete: "Удаление персонажа",
};

const confirmLabels = {
  import: "Импортировать",
  duplicate: "Создать копию",
  delete: "Удалить персонажа",
};

export function CharacterLibraryModal({ operation, onClose, onComplete }: {
  operation: CharacterLibraryOperation;
  onClose: () => void;
  onComplete: (operation: CharacterLibraryOperation, id: string) => void;
}) {
  const request = useFetcher<typeof action>();
  const [file, setFile] = useState<File | null>(null);
  const finished = useRef(false);
  const busy = request.state !== "idle";
  const data = request.data;

  useEffect(() => {
    if (busy || !data?.ok || finished.current) return;
    finished.current = true;
    onComplete(operation, data.characterId);
  }, [busy, data, onComplete, operation]);

  function submit() {
    const form = new FormData();
    if (operation.kind === "import") {
      if (!file) return;
      form.set("archive", file);
    } else {
      form.set("characterId", operation.id);
      form.set("intent", operation.kind);
    }
    request.submit(form, {
      method: "post",
      action: "/character-library",
      encType: operation.kind === "import" ? "multipart/form-data" : "application/x-www-form-urlencoded",
    });
  }

  return (
    <Modal opened centered title={titles[operation.kind]} onClose={onClose}
      closeOnEscape={!busy} closeOnClickOutside={!busy} withCloseButton={!busy}>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!busy) submit();
      }}>
        <Stack gap="md">
          {operation.kind === "import" ? (
            <FileInput label="ZIP-архив персонажа" description="Поддерживаются текущие ZIP-архивы и старые сохранения DND Helper."
              placeholder="Выберите файл .zip" accept=".zip,application/zip"
              value={file} onChange={setFile} disabled={busy} />
          ) : operation.kind === "delete" ? (
            <Text size="sm">Удалить персонажа «{operation.name}» и его данные с этого устройства?
              {operation.dirty && " Несохранённые изменения будут потеряны."}</Text>
          ) : (
            <Text size="sm">Создать копию персонажа «{operation.name}»?
              {operation.dirty && " В копию войдёт последняя сохранённая версия."}</Text>
          )}
          {data?.ok === false && <Alert color="red" role="alert">{data.message}</Alert>}
          <Group justify="space-between">
            <Button type="button" variant="default" disabled={busy} onClick={onClose}>Отмена</Button>
            <Button type="submit" color={operation.kind === "delete" ? "red" : undefined} loading={busy}
              disabled={operation.kind === "import" && !file}>
              {confirmLabels[operation.kind]}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
