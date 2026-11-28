import {
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Character, Spell } from "../model";
import { MarkdownPreview } from "./MarkdownPreview";
import "./magic.css";
import "./sheet.css";

type MagicProps = {
  character: Character;
  onChange: (character: Character) => void;
  catalog: readonly Spell[];
  spellSlots: number;
};

function spellMetadata(spell: Spell): string {
  const level = spell.level === 0 ? "Cantrip" : spell.level === null ? null : `Level ${spell.level}`;
  const school = spell.school === "none" || (level === "Cantrip" && spell.school === "cantrip") ? null : spell.school;
  const type = spell.type === "standard" ? null : spell.type;

  return [level, school, type, spell.damage ? `Damage ${spell.damage}` : null].filter(Boolean).join(" · ");
}

function SpellRow({ spell, children, onView }: { spell: Spell; children: ReactNode; onView: () => void }) {
  const metadata = spellMetadata(spell);
  return (
    <li className="magic-spell-row">
      <div className="magic-spell-identity">
        <button className="magic-spell-name" type="button" aria-label={`View ${spell.name}`} onClick={onView}>
          {spell.name}
        </button>
        {metadata && <Text size="sm" className="sheet-muted">{metadata}</Text>}
      </div>
      <Group gap="xs">{children}</Group>
    </li>
  );
}

type SpellPickerProps = {
  catalog: readonly Spell[];
  learnedIds: ReadonlySet<string>;
  onCancel: () => void;
  onAdd: (spells: Spell[]) => void;
};

function SpellPicker({ catalog, learnedIds, onCancel, onAdd }: SpellPickerProps) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const query = search.trim().toLowerCase();
  const visibleSpells = catalog.filter((spell) =>
    `${spell.name} ${spellMetadata(spell)}`.toLowerCase().includes(query),
  );
  const additions = catalog.filter((spell) => selected.has(spell.id) && !learnedIds.has(spell.id));

  function selectSpell(id: string, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  return (
    <Modal opened onClose={onCancel} title="Add spells" size="lg" centered>
      <Stack gap="md">
        <TextInput
          label="Search spells"
          placeholder="Name, school, or level"
          leftSection={<Search size={16} aria-hidden="true" />}
          data-autofocus
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          type="search"
        />
        {visibleSpells.length > 0 ? (
          <ul className="magic-catalog" aria-label="Spell catalog">
            {visibleSpells.map((spell) => {
              const learned = learnedIds.has(spell.id);
              const metadata = spellMetadata(spell);
              return (
                <li key={spell.id} className="magic-catalog-row">
                  <Checkbox
                    label={spell.name}
                    description={metadata || undefined}
                    disabled={learned}
                    checked={learned || selected.has(spell.id)}
                    onChange={(event) => selectSpell(spell.id, event.currentTarget.checked)}
                  />
                  {learned && <Badge variant="light" color="gray">Learned</Badge>}
                </li>
              );
            })}
          </ul>
        ) : (
          <Text size="sm" className="sheet-muted">
            {catalog.length > 0 ? "No spells match your search." : "The current configuration contains no spells."}
          </Text>
        )}
        <Group justify="space-between">
          <Text size="sm" className="sheet-muted" role="status">{additions.length} selected</Text>
          <Group gap="xs">
            <Button variant="default" onClick={onCancel}>Cancel</Button>
            <Button disabled={additions.length === 0} onClick={() => onAdd(additions)}>Add selected spells</Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

export function Magic({ character, onChange, catalog, spellSlots }: MagicProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewing, setViewing] = useState<Spell | null>(null);
  const [forgetting, setForgetting] = useState<Spell | null>(null);
  const learned = new Map(character.spells.map((spell) => [spell.id, spell]));
  const activeSpells = character.activeSpellIds
    .map((id) => learned.get(id))
    .filter((spell) => spell !== undefined)
    .slice(0, spellSlots);
  const activeIds = new Set(activeSpells.map((spell) => spell.id));
  const slotsFull = activeSpells.length >= spellSlots;
  const hadExtraSlots = character.activeSpellIds.length > spellSlots;

  function activate(id: string) {
    if (slotsFull || activeIds.has(id)) return;
    onChange({ ...character, activeSpellIds: [...activeIds, id] });
  }

  function deactivate(id: string) {
    onChange({ ...character, activeSpellIds: [...activeIds].filter((activeId) => activeId !== id) });
  }

  function forget(id: string) {
    onChange({
      ...character,
      spells: character.spells.filter((spell) => spell.id !== id),
      activeSpellIds: [...activeIds].filter((activeId) => activeId !== id),
    });
    setForgetting(null);
  }

  return (
    <Stack gap="xl">
      <section aria-labelledby="magic-active-title">
        <Group justify="space-between" gap="xs" mb="sm">
          <Title className="sheet-title" order={2} id="magic-active-title">Active spells</Title>
          <Text className="magic-slot-count" size="sm" role="status" id="magic-slot-count">
            {activeSpells.length} / {spellSlots} slots used
          </Text>
        </Group>
        <Paper className="sheet-panel" withBorder>
          {activeSpells.length ? (
            <ul className="magic-spell-list">
              {activeSpells.map((spell) => (
                <SpellRow key={spell.id} spell={spell} onView={() => setViewing(spell)}>
                  <Button
                    size="compact-sm"
                    variant="default"
                    aria-label={`Deactivate ${spell.name}`}
                    onClick={() => deactivate(spell.id)}
                  >
                    Deactivate
                  </Button>
                </SpellRow>
              ))}
            </ul>
          ) : (
            <Text p="md" size="sm" className="sheet-muted">
              {spellSlots === 0 ? "This class has no spell slots in the current configuration." : "No active spells yet."}
            </Text>
          )}
        </Paper>
        {hadExtraSlots && (
          <Text mt="xs" size="sm" className="sheet-muted">
            Spells beyond the current slot limit remain learned and will be deactivated when you save.
          </Text>
        )}
      </section>

      <section aria-labelledby="magic-learned-title">
        <Group justify="space-between" gap="xs" mb="sm">
          <Title className="sheet-title" order={2} id="magic-learned-title">Learned spells</Title>
          <Button leftSection={<Plus size={17} />} onClick={() => setPickerOpen(true)}>Add spells</Button>
        </Group>
        <Paper className="sheet-panel" withBorder>
          {character.spells.length ? (
            <ul className="magic-spell-list">
              {character.spells.map((spell) => (
                <SpellRow key={spell.id} spell={spell} onView={() => setViewing(spell)}>
                  {activeIds.has(spell.id) ? (
                    <Badge variant="light" color="violet">Active</Badge>
                  ) : (
                    <Button
                      size="compact-sm"
                      variant="light"
                      aria-label={`Activate ${spell.name}`}
                      aria-describedby={slotsFull ? "magic-slot-count" : undefined}
                      disabled={slotsFull}
                      onClick={() => activate(spell.id)}
                    >
                      Activate
                    </Button>
                  )}
                  <Button
                    size="compact-sm"
                    variant="subtle"
                    color="gray"
                    aria-label={`Forget ${spell.name}`}
                    onClick={() => setForgetting(spell)}
                  >
                    Forget
                  </Button>
                </SpellRow>
              ))}
            </ul>
          ) : (
            <Text p="md" size="sm" className="sheet-muted">No learned spells yet.</Text>
          )}
        </Paper>
      </section>

      {pickerOpen && (
        <SpellPicker
          catalog={catalog}
          learnedIds={new Set(learned.keys())}
          onCancel={() => setPickerOpen(false)}
          onAdd={(spells) => {
            onChange({ ...character, spells: [...character.spells, ...spells] });
            setPickerOpen(false);
          }}
        />
      )}
      {viewing && (
        <Modal opened onClose={() => setViewing(null)} title={viewing.name} size="lg" centered>
          <Stack gap="sm">
            <Text size="sm" className="sheet-muted">{spellMetadata(viewing)}</Text>
            {viewing.description ? (
              <MarkdownPreview markdown={viewing.description} />
            ) : (
              <Text size="sm" className="sheet-muted">This spell has no description.</Text>
            )}
          </Stack>
        </Modal>
      )}
      {forgetting && (
        <Modal opened onClose={() => setForgetting(null)} title="Forget spell" centered>
          <Stack>
            <Text>Forget {forgetting.name}?</Text>
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setForgetting(null)}>Cancel</Button>
              <Button color="red" onClick={() => forget(forgetting.id)}>Forget spell</Button>
            </Group>
          </Stack>
        </Modal>
      )}
    </Stack>
  );
}
