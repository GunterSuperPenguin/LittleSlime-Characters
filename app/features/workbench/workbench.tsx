import { Link, useBeforeUnload, useFetcher, useLoaderData, useLocation, useNavigate } from "@remix-run/react";
import { Button, Group, Menu, Tabs } from "@mantine/core";
import {
  ArrowUp,
  Backpack,
  BookOpen,
  Check,
  Copy,
  Download,
  Ellipsis,
  Ghost,
  LibraryBig,
  Pencil,
  Plus,
  Save,
  ScrollText,
  Settings,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  WandSparkles,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Abilities } from "../abilities/abilities";
import { Bonuses } from "../character/bonuses";
import { CharacterHealth, Characteristics } from "../character/characteristics";
import { CharacterLibraryModal, type CharacterLibraryOperation } from "../library/character-library-modal";
import { CharacterPortrait } from "../character/character-portrait";
import { Damage, StatusEffectBadges } from "../damage/damage";
import { Inventory } from "../inventory/inventory";
import { Journal } from "../journal/journal";
import { LevelUpModal } from "../progression/level-up-modal";
import { Magic } from "../magic/magic";
import { NewCharacterModal } from "../progression/new-character-modal";
import { ReferenceBooks } from "../reference/reference-books";
import { StatsTable } from "../character/sidebar-stats";
import { calculateCharacterRules } from "../character/character-rules";
import { findConfigIdentity, type ConfigLevel } from "../../config/config";
import { nextLevelReward, type LevelUpChoices } from "../progression/level-up";
import { healthStatus } from "../character/health";
import type { Character } from "../../models/character";
import { FormResult } from "./form-result";
import { SettingsModal } from "./settings-modal";
import type { loader, action } from "./workbench.server";

const tabs = [
  { id: "damage", label: "Урон", icon: Swords },
  { id: "characteristics", label: "Характеристики", icon: ScrollText },
  { id: "inventory", label: "Инвентарь", icon: Backpack },
  { id: "abilities", label: "Способности", icon: Sparkles },
  { id: "magic", label: "Магия", icon: WandSparkles },
  { id: "journal", label: "Дневник", icon: BookOpen },
  { id: "reference", label: "Справочники", icon: LibraryBig },
];

const combatNumberFormat = new Intl.NumberFormat("ru", {
  maximumSignificantDigits: 15,
});


function characterUrl(id: string) {
  return `?${new URLSearchParams({ character: id })}`;
}

function characterInitial(name: string) {
  return [...name.trim()][0]?.toUpperCase() ?? "?";
}

export default function Workbench() {
  const {
    character,
    characters,
    configs,
    activeConfig,
    sheetConfig,
    version,
    roundingMode,
    roundingOverride,
    traits,
    levels,
    bonuses,
    classes,
    races,
    spells,
    referenceBooks,
    inventoryConfig,
    damageConfig,
  } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const save = useFetcher<typeof action>();
  const [modal, setModal] = useState<"settings" | "character" | null>(null);
  const [libraryOperation, setLibraryOperation] = useState<CharacterLibraryOperation | null>(null);
  const [drafts, setDrafts] = useState(() => new Map<string, Character>());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [advancement, setAdvancement] = useState<{ base: Character; reward: ConfigLevel } | null>(null);
  const [levelUpError, setLevelUpError] = useState<string | null>(null);
  const submitted = useRef<Character | null>(null);
  const draft = character && (drafts.get(character.id) ?? character);
  const saving = save.state !== "idle";
  const levelUp = advancement?.base.id === draft?.id ? advancement : null;
  const editing = !!draft && (editingId === draft.id || !!levelUp);
  const nextLevel = draft && nextLevelReward(levels, draft.level);
  const dirty = character && draft !== character;
  const hasDrafts = drafts.size > 0;
  const saveError =
    !saving &&
    save.data?.ok === false &&
    save.data.intent !== "level-up-character" &&
    character?.id === submitted.current?.id
      ? save.data.message
      : null;
  const hasSaveError = saveError !== null;

  useBeforeUnload(
    useCallback(
      (event) => {
        if (hasDrafts) {
          event.preventDefault();
          event.returnValue = "";
        }
      },
      [hasDrafts]
    )
  );

  useEffect(() => {
    const lastSubmitted = submitted.current;
    if (saving || !save.data || !lastSubmitted) return;
    if (!save.data.ok) {
      if (save.data.intent === "level-up-character") setLevelUpError(save.data.message);
      return;
    }
    if (save.data.intent === "level-up-character") setAdvancement(null);
    submitted.current = null;
    setDrafts((previous) => {
      if (previous.get(lastSubmitted.id) !== lastSubmitted) return previous;
      const next = new Map(previous);
      next.delete(lastSubmitted.id);
      return next;
    });
  }, [save.data, saving]);

  const openCreatedCharacter = useCallback(
    (id: string) => {
      setModal(null);
      navigate(characterUrl(id));
    },
    [navigate]
  );

  const finishLibraryOperation = useCallback((operation: CharacterLibraryOperation, id: string) => {
    setLibraryOperation(null);
    if (operation.kind === "delete") {
      setDrafts((previous) => {
        if (!previous.has(id)) return previous;
        const next = new Map(previous);
        next.delete(id);
        return next;
      });
      setEditingId((current) => current === id ? null : current);
      if (new URLSearchParams(search).get("character") === id) navigate("/", { replace: true });
    } else {
      setEditingId(null);
      navigate(characterUrl(id));
    }
  }, [navigate, search]);

  function editCharacter(next: Character) {
    setDrafts((previous) => new Map(previous).set(next.id, next));
  }

  function editSheetCharacter(next: Character) {
    if (editing) editCharacter(next);
  }

  function submitLevelUp(choices: LevelUpChoices) {
    if (!levelUp || saving) return;
    setLevelUpError(null);
    submitted.current = levelUp.base;
    save.submit({
      intent: "level-up-character",
      character: JSON.stringify(levelUp.base),
      advancement: JSON.stringify(choices),
    }, { method: "post" });
  }

  function submitCharacter() {
    if (draft && !saving) {
      submitted.current = draft;
      save.submit(
        { intent: "save-character", character: JSON.stringify(draft) },
        { method: "post" }
      );
    }
  }

  const identity = draft
    ? [draft.ancestry, draft.characterClass].filter(Boolean).join(" · ")
    : "";
  const displayName = draft?.name.trim() || "Персонаж без имени";
  const race = draft ? findConfigIdentity(races, draft.ancestry) : undefined;
  const rules = draft
    ? calculateCharacterRules(
        draft,
        race,
        findConfigIdentity(classes, draft.characterClass),
        bonuses,
        roundingMode,
        inventoryConfig,
        damageConfig?.effects
      )
    : null;
  const configuredCombat = [
    { label: "Длина хода", value: rules?.turnLength ?? null },
    { label: "Действия", value: rules?.actions ?? null },
    { label: "Контрдействия", value: rules?.counteraction ?? null },
    { label: "КД", value: rules?.kd ?? null },
    { label: "КД головы", value: rules?.helmetKd ?? null },
  ].map(({ label, value }) => ({
    label,
    value:
      value !== null && Number.isFinite(value)
        ? combatNumberFormat.format(value)
        : "—",
  }));
  const maxHealth = rules?.maxHealth ?? 0;
  const status = draft
    ? healthStatus(draft.health, maxHealth, roundingMode)
    : null;

  return (
    <div className="workbench">
      <aside className="workbench-sidebar" aria-label="Навигация по персонажам">
        <div className="workbench-brand">
          <span className="workbench-brand-mark" aria-hidden="true">
            <Ghost size={23} strokeWidth={1.75} />
          </span>
          <span>
            LittleSlime <strong>Персонажи</strong>
          </span>
        </div>

        <div className="workbench-library">
          <div className="workbench-library-header">
            <h2>Персонажи</h2>
            <Group gap={4} wrap="nowrap">
              <button type="button" className="workbench-add" aria-label="Импорт персонажа" title="Импорт персонажа"
                onClick={() => setLibraryOperation({ kind: "import" })}>
                <Upload size={17} />
              </button>
              <button type="button" className="workbench-add" aria-label="Новый персонаж" title="Новый персонаж"
                onClick={() => setModal("character")}>
                <Plus size={18} />
              </button>
            </Group>
          </div>
          <nav className="workbench-character-list" aria-label="Персонажи">
            {characters.map((entry) => (
              <Link
                key={entry.id}
                to={characterUrl(entry.id)}
                className="workbench-character-link"
                aria-current={entry.id === character?.id ? "page" : undefined}
                preventScrollReset
                onClick={() => {
                  if (entry.id !== character?.id) setEditingId(null);
                }}
              >
                <span
                  className="workbench-character-initial"
                  aria-hidden="true"
                >
                  {characterInitial(entry.name)}
                </span>
                <span className="workbench-character-link-name">
                  {entry.name}
                </span>
                {drafts.has(entry.id) ? (
                  <span
                    className="workbench-unsaved-marker"
                    title="Есть несохранённые изменения"
                  />
                ) : null}
              </Link>
            ))}
          </nav>
        </div>

        <div className="workbench-sidebar-bottom">
          <button
            type="button"
            className="workbench-settings-toggle"
            aria-label="Настройки"
            onClick={() => setModal("settings")}
          >
            <Settings size={19} strokeWidth={1.8} />
            <span>
              Настройки
              {activeConfig && (
                <>
                  <span className="workbench-settings-config">
                    {activeConfig.name}
                  </span>
                  {activeConfig.author && <small>{activeConfig.author}</small>}
                </>
              )}
            </span>
          </button>
          <p className="workbench-version" aria-label={`Версия ${version}`}>
            {version ? `v${version}` : "—"}
          </p>
        </div>
      </aside>

      <div
        className="workbench-content"
        data-has-stats={draft ? "" : undefined}
      >
        {rules && (
          <StatsTable scores={rules.scores} roundingMode={roundingMode} />
        )}
        <main className="workbench-main">
          {draft && rules ? (
            <>
              <header className="workbench-hero workbench-hero-combat">
                <Group className="workbench-sheet-actions" justify="flex-end" gap="xs">
                  <StatusEffectBadges effects={rules.activeEffects} />
                  <Button type="button" size="compact-sm" variant="subtle" disabled={saving || !nextLevel}
                    leftSection={<ArrowUp size={16} />} onClick={() => {
                      if (!nextLevel) return;
                      setLevelUpError(null);
                      setAdvancement({ base: draft, reward: nextLevel });
                    }}>
                    Повысить уровень
                  </Button>
                  <Button type="button" size="compact-sm" variant={editing ? "filled" : "light"}
                    aria-pressed={editing} disabled={saving} leftSection={<Pencil size={15} />}
                    onClick={() => setEditingId(editing ? null : draft.id)}>
                    Режим редактирования
                  </Button>
                  <Menu position="bottom-end" shadow="md" withinPortal>
                    <Menu.Target>
                      <Button type="button" size="compact-sm" variant="subtle" disabled={saving}
                        aria-label="Действия с персонажем" title="Действия с персонажем">
                        <Ellipsis size={18} />
                      </Button>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item component="a" href={`/character-export/${encodeURIComponent(draft.id)}`}
                        download leftSection={<Download size={16} />}>
                        {dirty ? "Экспорт сохранённой версии в ZIP" : "Экспорт в ZIP"}
                      </Menu.Item>
                      <Menu.Item leftSection={<Copy size={16} />} onClick={() => setLibraryOperation({
                        kind: "duplicate", id: draft.id, name: displayName, dirty: !!dirty,
                      })}>Дублировать персонажа</Menu.Item>
                      <Menu.Divider />
                      <Menu.Item color="red" leftSection={<Trash2 size={16} />} onClick={() => setLibraryOperation({
                        kind: "delete", id: draft.id, name: displayName, dirty: !!dirty,
                      })}>Удалить персонажа</Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
                <CharacterPortrait
                  key={draft.id}
                  avatar={draft.avatar}
                  initial={characterInitial(displayName)}
                  onChange={(avatar) => {
                    setDrafts((previous) =>
                      new Map(previous).set(draft.id, {
                        ...(previous.get(draft.id) ?? draft),
                        avatar,
                      })
                    );
                  }}
                >
                  <h1>{displayName}</h1>
                  <div className="workbench-identity-details">
                    <span className="workbench-level">
                      Уровень {draft.level}
                    </span>
                    {identity}
                    {draft.configId && sheetConfig && (
                      <span>{sheetConfig.name}</span>
                    )}
                  </div>
                </CharacterPortrait>
                <section
                  className="workbench-combat"
                  aria-label="Боевые характеристики"
                >
                  <dl className="workbench-combat-values">
                    {configuredCombat.map(({ label, value }) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Ментальное КД</dt>
                      <dd>{rules.mentalCd}</dd>
                    </div>
                  </dl>
                  <CharacterHealth
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                    maxHealth={maxHealth}
                    roundingMode={roundingMode}
                    status={status}
                  />
                </section>
                <div className="workbench-save">
                  <Button
                    onClick={submitCharacter}
                    loading={saving}
                    leftSection={<Save size={17} />}
                  >
                    Сохранить персонажа
                  </Button>
                  <span
                    role="status"
                    className={
                      dirty ? "workbench-save-dirty" : "workbench-save-state"
                    }
                  >
                    {saving ? (
                      "Сохранение…"
                    ) : dirty ? (
                      "Есть несохранённые изменения"
                    ) : (
                      <>
                        <Check size={14} /> Все изменения сохранены
                      </>
                    )}
                  </span>
                </div>
                <Bonuses
                  values={rules.values}
                  activeRules={rules.activeRules}
                  combatBuffs={rules.combatBuffs}
                />
              </header>

              {hasSaveError ? (
                <div className="workbench-save-error">
                  <FormResult result={{ ok: false, message: saveError }} />
                </div>
              ) : null}
            </>
          ) : (
            <section className="workbench-hero workbench-hero-empty">
              <h1>Персонажи</h1>
              <Group gap="xs">
                <Button onClick={() => setModal("character")} leftSection={<Plus size={17} />}>
                  Новый персонаж
                </Button>
                <Button variant="light" onClick={() => setLibraryOperation({ kind: "import" })} leftSection={<Upload size={17} />}>
                  Импорт персонажа
                </Button>
              </Group>
            </section>
          )}

          <Tabs
            classNames={{
              list: "workbench-tab-list",
              tab: "workbench-tab",
              panel: "workbench-tab-panel",
            }}
            key={draft ? "sheet" : "reference-only"}
            defaultValue={draft ? "damage" : "reference"}
            keepMounted={false}
          >
            <div className="workbench-tabs-scroll">
              <Tabs.List
                aria-label={draft ? "Лист персонажа" : "Разделы приложения"}
              >
                {(draft
                  ? tabs
                  : tabs.filter(({ id }) => id === "reference")
                ).map((tab) => (
                  <Tabs.Tab
                    key={tab.id}
                    value={tab.id}
                    leftSection={<tab.icon size={17} strokeWidth={1.75} />}
                  >
                    {tab.label}
                  </Tabs.Tab>
                ))}
              </Tabs.List>
            </div>
            {draft && rules && (
              <>
                <Tabs.Panel value="damage" keepMounted>
                  <Damage
                    key={`${draft.id}:${sheetConfig?.id ?? ""}`}
                    config={damageConfig}
                    character={draft}
                    race={race}
                    rules={rules}
                    onChange={editCharacter}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="characteristics">
                  <Characteristics
                    key={draft.id}
                    character={draft}
                    scores={rules.scores}
                    onChange={editCharacter}
                    onEdit={editSheetCharacter}
                    editing={editing}
                    classes={classes}
                    races={races}
                    roundingMode={roundingMode}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="inventory">
                  <Inventory
                    editing={editing}
                    key={draft.id}
                    character={draft}
                    config={inventoryConfig}
                    carryCapacity={rules.carryCapacity}
                    strength={rules.scores.strength.value}
                    onChange={editCharacter}
                    roundingMode={roundingMode}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="abilities">
                  <Abilities
                    key={draft.id}
                    catalog={traits}
                    character={draft}
                    scores={rules.scores}
                    onChange={editing ? editSheetCharacter : undefined}
                    classes={classes}
                    races={races}
                    levels={levels}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="magic">
                  <Magic
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                    catalog={spells}
                    spellSlots={rules.spellSlots}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="journal">
                  <Journal
                    key={draft.id}
                    character={draft}
                    onChange={editCharacter}
                  />
                </Tabs.Panel>
              </>
            )}
            <Tabs.Panel value="reference" keepMounted>
              <ReferenceBooks key={sheetConfig?.id} books={referenceBooks} />
            </Tabs.Panel>
          </Tabs>
        </main>
      </div>

      {libraryOperation && <CharacterLibraryModal operation={libraryOperation}
        onClose={() => setLibraryOperation(null)} onComplete={finishLibraryOperation} />}
      {levelUp && <LevelUpModal key={levelUp.base.id} base={levelUp.base} reward={levelUp.reward}
        levels={levels} classes={classes} races={races} bonuses={bonuses} catalog={traits}
        inventoryConfig={inventoryConfig} roundingMode={roundingMode}
        saving={saving} error={levelUpError} onClose={() => setAdvancement(null)} onConfirm={submitLevelUp} />}
      {modal === "character" ? (
        <NewCharacterModal
          configs={configs}
          selectedConfigId={activeConfig?.id}
          onClose={() => setModal(null)}
          onCreate={openCreatedCharacter}
        />
      ) : null}
      {modal === "settings" ? (
        <SettingsModal
          version={version}
          configs={configs}
          activeConfig={activeConfig}
          roundingOverride={roundingOverride}
          onClose={() => setModal(null)}
        />
      ) : null}
    </div>
  );
}
