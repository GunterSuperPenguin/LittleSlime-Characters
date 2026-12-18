import {
  ActionIcon,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Copy, NotebookPen, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { copyEntryLabel } from "../../utils/entry-copy";
import { journalFontMax, journalFontMin, type Character, type JournalNote } from "../../models/character";
import { MarkdownEditor } from "../../components/markdown-editor";
import "../../styles/sheet.css";
import "./journal.css";

const untitled = "Запись без названия";
const markdownLimit = 100_000;
const fontSizes = Array.from({ length: journalFontMax - journalFontMin + 1 }, (_, index) => `${index + journalFontMin}`);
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

function NoteEditor({ note, onUpdate, onDuplicate, onRemove, titleRef }: {
  note: JournalNote;
  onUpdate: (note: JournalNote) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  titleRef: RefObject<HTMLInputElement>;
}) {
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
        <MarkdownEditor
          label="Текст записи"
          value={note.markdown}
          maxLength={markdownLimit}
          onChange={(markdown) => onUpdate({ ...note, markdown })}
          layout={{
            alignment: note.alignment,
            onAlign: (alignment) => onUpdate({ ...note, alignment }),
            style: { fontFamily: fontFamilies[note.fontFamily], fontSize: note.fontSize },
            controls: (
              <Group gap={6} wrap="nowrap">
                <NativeSelect
                  aria-label="Шрифт"
                  size="xs"
                  data={fontOptions}
                  value={note.fontFamily}
                  onChange={(event) => onUpdate({ ...note, fontFamily: event.currentTarget.value as JournalNote["fontFamily"] })}
                />
                <NativeSelect
                  aria-label="Размер шрифта (пикс.)"
                  size="xs"
                  data={fontSizes}
                  value={String(note.fontSize)}
                  onChange={(event) => onUpdate({ ...note, fontSize: Number(event.currentTarget.value) })}
                />
              </Group>
            ),
          }}
        />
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
