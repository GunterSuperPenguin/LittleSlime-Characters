import { useFetcher, useLoaderData, useRevalidator } from "@remix-run/react";
import { Button, Divider, FileInput, Group, Modal, Select, Stack, Text, TextInput } from "@mantine/core";
import { Download, FileJson, RefreshCw } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { Intent, loader, action } from "./workbench.server";
import { FormResult } from "./form-result";

const dialogClassNames = {
  content: "workbench-dialog",
  header: "workbench-dialog-header",
  title: "workbench-dialog-title",
};

const filePluralRules = new Intl.PluralRules("ru");

function fileCount(count: number) {
  const plural = filePluralRules.select(count);
  return `${count} ${
    plural === "one" ? "файл" : plural === "few" ? "файла" : "файлов"
  }`;
}

type LoaderData = ReturnType<typeof useLoaderData<typeof loader>>;

export function SettingsModal({
  configs,
  activeConfig,
  roundingOverride,
  onClose,
}: Pick<LoaderData, "configs" | "activeConfig" | "roundingOverride"> & {
  onClose: () => void;
}) {
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [selection, setSelection] = useState<string | null>(
    activeConfig?.id ?? null
  );
  const [files, setFiles] = useState<File[]>([]);
  const [importId, setImportId] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const busy = fetcher.state !== "idle";
  const refreshing = revalidator.state !== "idle";
  const pendingIntent = busy ? fetcher.formData?.get("intent") : undefined;
  const selectedConfig = configs.find(({ id }) => id === selection);

  useEffect(() => {
    setSelection(activeConfig?.id ?? null);
  }, [activeConfig?.id]);

  useEffect(() => {
    if (busy || !fetcher.data?.ok) return;
    if (fetcher.data.intent === "import-config") {
      setFiles([]);
      setImportId("");
    }
    if (fetcher.data.intent === "download-github-config") setGithubUrl("");
  }, [busy, fetcher.data]);

  function submitImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (files.length === 0) return;
    const form = new FormData(event.currentTarget);
    for (const file of files) form.append("files", file);
    fetcher.submit(form, { method: "post", encType: "multipart/form-data" });
  }

  function resultFor(...intents: Intent[]) {
    return !busy && intents.some((intent) => fetcher.data?.intent === intent)
      ? fetcher.data
      : undefined;
  }

  return (
    <Modal
      opened
      onClose={onClose}
      title="Настройки"
      classNames={dialogClassNames}
      centered
      closeOnClickOutside={!busy}
      closeOnEscape={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="lg">
        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="intent" value="save-rounding" />
            <Select
              name="roundingMode"
              label="Правило округления"
              defaultValue={
                roundingOverride === null ? "config" : String(roundingOverride)
              }
              allowDeselect={false}
              disabled={busy || refreshing}
              data={[
                { value: "config", label: "По умолчанию из конфигурации" },
                { value: "0", label: "0 · До ближайшего значения" },
                { value: "1", label: "1 · В меньшую сторону" },
                { value: "2", label: "2 · В большую сторону" },
              ]}
            />
            <Group>
              <Button
                type="submit"
                disabled={busy || refreshing}
                loading={pendingIntent === "save-rounding"}
              >
                Сохранить правило округления
              </Button>
            </Group>
            <FormResult result={resultFor("save-rounding")} />
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="configId" value={selection ?? ""} />
            <Select
              label="Конфигурация"
              description="Выберите установленную конфигурацию."
              data={configs.map(({ id, name }) => ({ value: id, label: name }))}
              renderOption={({ option }) => {
                const config = configs.find(({ id }) => id === option.value);
                return (
                  config && (
                    <Stack
                      gap={1}
                      style={{ minWidth: 0, overflowWrap: "anywhere" }}
                    >
                      <Text size="sm">{config.name}</Text>
                      <Text size="xs" c="dimmed">
                        {[config.author, fileCount(config.files.length)]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </Stack>
                  )
                );
              }}
              value={selection}
              onChange={setSelection}
              placeholder="Конфигурации не найдены"
              allowDeselect={false}
              disabled={busy || configs.length === 0}
            />
            {activeConfig ? (
              <Stack gap={2} style={{ overflowWrap: "anywhere" }}>
                <Text size="sm" c="dimmed">
                  Активная конфигурация
                </Text>
                <Text size="sm" fw={650}>
                  {activeConfig.name}
                </Text>
                {activeConfig.author && (
                  <Text component="small" size="xs" c="dimmed">
                    {activeConfig.author}
                  </Text>
                )}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Активная конфигурация не выбрана.
              </Text>
            )}
            <Group>
              <Button
                type="submit"
                name="intent"
                value="load-config"
                disabled={!selectedConfig || busy || refreshing}
                loading={pendingIntent === "load-config"}
              >
                Загрузить конфигурацию
              </Button>
              {selectedConfig?.githubUrl && (
                <Button
                  type="submit"
                  name="intent"
                  value="update-github-config"
                  variant="light"
                  leftSection={<RefreshCw size={15} />}
                  disabled={busy || refreshing}
                  loading={pendingIntent === "update-github-config"}
                >
                  Обновить с GitHub
                </Button>
              )}
              <Button
                type="button"
                variant="subtle"
                leftSection={<RefreshCw size={15} />}
                loading={refreshing}
                disabled={busy}
                onClick={() => revalidator.revalidate()}
              >
                Обновить список
              </Button>
            </Group>
            <FormResult
              result={resultFor("load-config", "update-github-config")}
            />
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <fetcher.Form method="post">
          <Stack gap="sm">
            <input type="hidden" name="intent" value="download-github-config" />
            <TextInput
              label="Ссылка на GitHub"
              name="githubUrl"
              description="Подойдёт ссылка на репозиторий, папку или файл конфигурации."
              placeholder="https://github.com/user/repo"
              inputMode="url"
              autoComplete="url"
              value={githubUrl}
              onChange={(event) => setGithubUrl(event.currentTarget.value)}
              disabled={busy}
              required
            />
            <Group>
              <Button
                type="submit"
                leftSection={<Download size={16} />}
                disabled={!githubUrl.trim() || busy || refreshing}
                loading={pendingIntent === "download-github-config"}
              >
                Скачать с GitHub
              </Button>
            </Group>
            <FormResult result={resultFor("download-github-config")} />
          </Stack>
        </fetcher.Form>

        <Divider className="workbench-dialog-divider" />

        <form onSubmit={submitImport}>
          <Stack gap="sm">
            <input type="hidden" name="intent" value="import-config" />
            <Text fw={650}>Импорт конфигурации</Text>
            <TextInput
              label="Имя папки конфигурации"
              name="configId"
              description="Используйте латинские буквы, цифры, дефисы или знаки подчёркивания. Начните с буквы или цифры."
              placeholder="Например, my-campaign"
              required
              maxLength={64}
              pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]{0,63}"}
              value={importId}
              onChange={(event) => setImportId(event.currentTarget.value)}
              disabled={busy}
            />
            <FileInput
              label="Файлы конфигурации"
              description="Выберите все файлы конфигурации сразу. Если есть main.json, traits.json или bonus.json, добавьте и их."
              placeholder="Выберите файлы конфигурации"
              leftSection={<FileJson size={17} />}
              multiple
              value={files}
              onChange={setFiles}
              clearable
              disabled={busy}
            />
            <Group justify="flex-start">
              <Button
                type="submit"
                variant="light"
                disabled={files.length === 0 || !importId || busy || refreshing}
                loading={pendingIntent === "import-config"}
              >
                Импортировать и загрузить
              </Button>
            </Group>
            <FormResult result={resultFor("import-config")} />
          </Stack>
        </form>

        <FormResult
          result={!busy && !fetcher.data?.intent ? fetcher.data : undefined}
        />
      </Stack>
    </Modal>
  );
}

function ConfigContents({
  config,
}: {
  config: NonNullable<LoaderData["activeConfig"]>;
}) {
  const counts = [
    [config.castCount, "Заклинания"],
    [config.classesCount, "Классы"],
    [config.racesCount, "Расы"],
    [config.effectsCount, "Эффекты"],
    [config.damageTypesCount, "Типы урона"],
    [config.ruleLinksCount, "Ссылки на правила"],
    [config.bonusCount, "Правила бонусов"],
  ];
  return (
    <Stack gap={2}>
      <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
        {config.files.join(", ")}
      </Text>
      <Text size="sm" c="dimmed">
        {counts
          .filter(([count]) => count)
          .map(([count, label]) => `${label}: ${count}`)
          .join(" · ") || "Справочные записи отсутствуют"}
      </Text>
    </Stack>
  );
}
