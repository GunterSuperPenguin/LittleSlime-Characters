import {
  ActionIcon,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  Stack,
  Tabs,
  Text,
  TextInput,
  Textarea,
  Title,
} from "@mantine/core";
import { Bold, Copy, Italic, NotebookPen, Plus, Strikethrough, Trash2, Underline } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { copyEntryLabel } from "../entry-copy";
import { JOURNAL_FONT_MAX, JOURNAL_FONT_MIN, type Character, type JournalNote } from "../model";
import { MarkdownPreview } from "./MarkdownPreview";
import "./sheet.css";
import "./journal.css";

const untitled = "Запись без названия";
const markdownLimit = 100_000;
const alignmentOptions = [
  { value: "left", label: "По левому краю" },
  { value: "center", label: "По центру" },
  { value: "right", label: "По правому краю" },
  { value: "justify", label: "По ширине" },
];
const fontSizes = Array.from({ length: JOURNAL_FONT_MAX - JOURNAL_FONT_MIN + 1 }, (_, index) => `${index + JOURNAL_FONT_MIN}`);
const fontOptions = [
  { value: "sans", label: "Без засечек" },
  { value: "serif", label: "С засечками" },
  { value: "monospace", label: "Моноширинный" },
];
const fontFamilies: Record<JournalNote["fontFamily"], string> = {
  sans: "var(--mantine-font-family)",
  serif: "Georgia, 'Times New Roman', serif",
  monospace: "var(--mantine-font-family-monospace)",
};
const marks = [
  { label: "Жирный", Icon: Bold, opening: "**", closing: "**" },
  { label: "Курсив", Icon: Italic, opening: "*", closing: "*" },
  { label: "Подчёркнутый", Icon: Underline, opening: "<u>", closing: "</u>" },
  { label: "Зачёркнутый", Icon: Strikethrough, opening: "~~", closing: "~~" },
];

type Mark = (typeof marks)[number];

type TextEdit = { value: string; start: number; end: number };

function wrapsSelection(before: string, after: string, { opening, closing }: Mark) {
  if (opening === "*") {
    const left = before.match(/\*+$/)?.[0].length ?? 0;
    const right = after.match(/^\*+/)?.[0].length ?? 0;
    return Math.min(left, right) % 2 === 1;
  }
  return before.endsWith(opening) && after.startsWith(closing);
}

function formatSelection(value: string, start: number, end: number, mark: Mark): TextEdit {
  const { opening, closing } = mark;
  const selected = value.slice(start, end);
  const content = selected.trim();
  if (selected && !content) return { value, start, end };
  if (content) {
    start += selected.length - selected.trimStart().length;
    end = start + content.length;
  }
  const before = value.slice(0, start);
  const after = value.slice(end);
  const paragraphs = content.split(/(\r?\n[\t ]*\r?\n(?:[\t ]*\r?\n)*)/);
  if (paragraphs.length > 1) {
    const formatted = paragraphs.map((part, index) => index % 2 ? part : formatSelection(part, 0, part.length, mark).value).join("");
    return { value: before + formatted + after, start, end: start + formatted.length };
  }
  if (wrapsSelection(before, after, mark)) {
    const left = before.slice(0, -opening.length);
    return { value: left + content + after.slice(closing.length), start: left.length, end: left.length + content.length };
  }
  const includesWrapper = opening === closing
    ? wrapsSelection(content, content, mark)
    : content.startsWith(opening) && content.endsWith(closing);
  if (content.length >= opening.length + closing.length && includesWrapper) {
    const unwrapped = content.slice(opening.length, -closing.length);
    return { value: before + unwrapped + after, start, end: start + unwrapped.length };
  }
  return { value: before + opening + content + closing + after, start: start + opening.length, end: end + opening.length };
}

function NoteEditor({ note, onUpdate, onDuplicate, onRemove, titleRef }: {
  note: JournalNote;
  onUpdate: (note: JournalNote) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  titleRef: RefObject<HTMLInputElement>;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const [markError, setMarkError] = useState(false);

  function applyMark(mark: Mark) {
    const input = editor.current;
    if (!input) return;
    const edit = formatSelection(input.value, input.selectionStart, input.selectionEnd, mark);
    if (edit.value.length > markdownLimit) {
      setMarkError(true);
      return;
    }
    setMarkError(false);
    onUpdate({ ...note, markdown: edit.value });
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(edit.start, edit.end);
    });
  }

  return (
    <Paper className="sheet-panel journal-editor" withBorder p="md">
      <Stack gap="md">
        <Group align="end" wrap="nowrap" gap="sm">
          <TextInput
            className="journal-title-input"
            ref={titleRef}
            label="Название записи"
            maxLength={100}
            value={note.title}
            onChange={(event) => onUpdate({ ...note, title: event.currentTarget.value })}
            onBlur={(event) => {
              const title = event.currentTarget.value.trim() || untitled;
              if (title !== note.title) onUpdate({ ...note, title });
            }}
          />
          <ActionIcon aria-label="Дублировать запись" title="Дублировать запись" color="violet.3" variant="subtle" size="lg" onClick={onDuplicate}>
            <Copy size={18} aria-hidden="true" />
          </ActionIcon>
          <ActionIcon aria-label="Удалить запись" title="Удалить запись" color="red.4" variant="subtle" size="lg" onClick={onRemove}>
            <Trash2 size={18} />
          </ActionIcon>
        </Group>
        <fieldset className="journal-layout">
          <legend>Оформление записи</legend>
          <div className="journal-layout-fields">
            <NativeSelect
              label="Выравнивание"
              data={alignmentOptions}
              value={note.alignment}
              onChange={(event) => onUpdate({ ...note, alignment: event.currentTarget.value as JournalNote["alignment"] })}
            />
            <NativeSelect
              label="Размер шрифта (пикс.)"
              data={fontSizes}
              value={String(note.fontSize)}
              onChange={(event) => onUpdate({ ...note, fontSize: Number(event.currentTarget.value) })}
            />
            <NativeSelect
              label="Шрифт"
              data={fontOptions}
              value={note.fontFamily}
              onChange={(event) => onUpdate({ ...note, fontFamily: event.currentTarget.value as JournalNote["fontFamily"] })}
            />
          </div>
        </fieldset>
        <Tabs defaultValue="write" keepMounted={false}>
          <Tabs.List aria-label="Режим работы с записью">
            <Tabs.Tab value="write">Редактирование</Tabs.Tab>
            <Tabs.Tab value="preview">Просмотр</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="write" pt="sm">
            <Stack gap="xs">
              <Group gap={4} role="group" aria-label="Форматирование текста">
                {marks.map((mark) => (
                  <ActionIcon
                    key={mark.label}
                    aria-label={mark.label}
                    title={mark.label}
                    variant="subtle"
                    color="violet.3"
                    size="lg"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyMark(mark)}
                  >
                    <mark.Icon size={18} />
                  </ActionIcon>
                ))}
              </Group>
              <Textarea
                ref={editor}
                label="Текст записи (Markdown)"
                className="journal-markdown-input"
                rows={13}
                resize="vertical"
                value={note.markdown}
                maxLength={markdownLimit}
                onChange={(event) => {
                  setMarkError(false);
                  onUpdate({ ...note, markdown: event.currentTarget.value });
                }}
                error={markError ? "При таком форматировании запись превысит допустимую длину." : undefined}
              />
            </Stack>
          </Tabs.Panel>
          <Tabs.Panel value="preview" pt="sm">
            <div className="journal-preview">
              {note.markdown.trim() ? (
                <MarkdownPreview markdown={note.markdown} style={{
                  textAlign: note.alignment,
                  fontSize: note.fontSize,
                  fontFamily: fontFamilies[note.fontFamily],
                }} />
              ) : <Text className="sheet-muted" size="sm">Запись пуста.</Text>}
            </div>
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Paper>
  );
}

export function Journal({ character, onChange }: {
  character: Character;
  onChange: (character: Character) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const selected = character.journal.find(({ id }) => id === selectedId) ?? character.journal[0];
  const removing = character.journal.find(({ id }) => id === removingId);

  function setNotes(journal: JournalNote[]) {
    onChange({ ...character, journal });
  }

  function appendNote(note: JournalNote) {
    setNotes([...character.journal, note]);
    setSelectedId(note.id);
    requestAnimationFrame(() => {
      titleInput.current?.focus();
      titleInput.current?.select();
    });
  }

  function addNote() {
    appendNote({
      id: crypto.randomUUID(),
      title: untitled,
      markdown: "",
      alignment: "left",
      fontSize: 16,
      fontFamily: "sans",
    });
  }

  return (
    <section aria-labelledby="journal-title">
      <Group justify="space-between" mb="md">
        <Title order={2} id="journal-title" className="sheet-title">Дневник</Title>
        <Button leftSection={<Plus size={17} />} onClick={addNote}>Создать запись</Button>
      </Group>
      {selected ? (
        <div className="journal-grid">
          <nav className="journal-notes" aria-label="Записи дневника">
            {character.journal.map((note) => (
              <button
                key={note.id}
                type="button"
                className="journal-note-link"
                aria-current={note.id === selected.id ? "true" : undefined}
                onClick={() => setSelectedId(note.id)}
              >
                <NotebookPen size={16} aria-hidden="true" />
                <span>{note.title.trim() || untitled}</span>
              </button>
            ))}
          </nav>
          <NoteEditor
            key={selected.id}
            note={selected}
            titleRef={titleInput}
            onUpdate={(updated) => setNotes(character.journal.map((note) => note.id === updated.id ? updated : note))}
            onDuplicate={() => appendNote({
              ...selected, id: crypto.randomUUID(), title: copyEntryLabel(selected.title.trim() || untitled),
            })}
            onRemove={() => setRemovingId(selected.id)}
          />
        </div>
      ) : (
        <Paper className="sheet-panel" withBorder p="lg">
          <Text className="sheet-muted" size="sm">У этого персонажа пока нет записей в дневнике.</Text>
        </Paper>
      )}
      <Modal opened={!!removing} onClose={() => setRemovingId(null)} title="Удалить запись" centered>
        {removing && (
          <Stack>
            <Text>Удалить из дневника запись «{removing.title.trim() || untitled}»?</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setRemovingId(null)}>Отмена</Button>
              <Button color="red" onClick={() => {
                setNotes(character.journal.filter(({ id }) => id !== removing.id));
                setRemovingId(null);
              }}>Удалить запись</Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </section>
  );
}
