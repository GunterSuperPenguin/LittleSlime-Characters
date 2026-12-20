import { Alert, Badge, Button, Group, Modal, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { ArrowUp, Sparkles } from "lucide-react";
import { useState } from "react";
import type { BonusRule } from "../character/bonus-rules";
import { calculateCharacterRules } from "../character/character-rules";
import { findConfigIdentity, type ConfigIdentity, type ConfigLevel, type ConfigTrait } from "../../config/config";
import { getCreationClassRankLimit, getCreationProgression } from "./creation";
import type { InventoryConfig } from "../inventory/inventory-config";
import { getLevelUpSkillGroups, spentAttributePoints, type LevelUpChoices } from "./level-up";
import type { RoundingMode } from "../../utils/math";
import { attributeDefinitions, attributeMax, setBaseAttribute, skillMax, type Character } from "../../models/character";
import { ClassDevelopmentTree } from "./class-development-tree";
import { PointInput } from "./creation-stats";
import { TraitCards, traitCategoryLabels } from "../character/trait-cards";

export function LevelUpModal({ base, reward, levels, classes, races, bonuses, catalog, inventoryConfig, roundingMode,
  saving, error, onClose, onConfirm }: {
  base: Character;
  reward: ConfigLevel;
  levels: readonly ConfigLevel[];
  classes: readonly ConfigIdentity[];
  races: readonly ConfigIdentity[];
  bonuses: readonly BonusRule[];
  catalog: readonly ConfigTrait[];
  inventoryConfig: InventoryConfig;
  roundingMode: RoundingMode;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (choices: LevelUpChoices) => void;
}) {
  const [choices, setChoices] = useState<LevelUpChoices>(() => ({
    level: reward.level, attributes: base.attributes, skills: base.skills, traitIds: base.traitIds, classDevelopment: base.classDevelopment,
  }));
  const character = { ...base, ...choices };
  const race = findConfigIdentity(races, character.ancestry);
  const characterClass = findConfigIdentity(classes, character.characterClass);
  const rules = calculateCharacterRules(character, race, characterClass, bonuses, roundingMode, inventoryConfig);
  const previousMaxHealth = calculateCharacterRules(base, race, characterClass, bonuses, roundingMode, inventoryConfig).maxHealth;
  const { classPoints } = getCreationProgression(levels, reward.level);
  const remaining = reward.statPoints - spentAttributePoints(base.attributes, character.attributes);
  const skillGroups = getLevelUpSkillGroups(base, character, roundingMode)
    .filter(({ attribute, spent }) => character.attributes[attribute] > base.attributes[attribute] || spent > 0);
  const overspentSkills = skillGroups.some(({ earned, spent }) => spent > earned);
  const traitChoices = reward.traitChoices.map(({ count, categories }) => ({
    count, categories: categories.filter((category) => category !== "origin"),
  })).filter(({ categories }) => categories.length > 0);

  return (
    <Modal opened title="Повышение уровня" onClose={onClose} size="xl" centered
      closeOnEscape={!saving} closeOnClickOutside={!saving} withCloseButton={!saving}>
      <Stack gap="lg">
        <Paper withBorder className="level-up-rewards" p="md">
          <Stack gap="xs">
            <Group gap="xs" align="center">
              <Sparkles size={22} aria-hidden="true" />
              <Title order={2} size="h3">Поздравляем с {reward.level}-м уровнем!</Title>
            </Group>
            <Text size="sm" c="dimmed">Уровень {base.level} → {reward.level}</Text>
            <Group gap="xs">
              <Badge variant="light">Максимум ХП: {previousMaxHealth} → {rules.maxHealth}</Badge>
              {reward.statPoints > 0 && <Badge variant="light">Очки характеристик: +{reward.statPoints}</Badge>}
              {reward.classPoints > 0 && <Badge variant="light">Очки класса: +{reward.classPoints}</Badge>}
              {reward.abilityPoints > 0 && <Badge variant="light">Очки способностей: +{reward.abilityPoints}</Badge>}
              {reward.unlocksDevelopmentLevel !== null && <Badge variant="light">Ранг развития {reward.unlocksDevelopmentLevel} открыт</Badge>}
              {traitChoices.map(({ count, categories }, index) => (
                <Badge key={index} variant="light">Черты: +{count} · {categories.map((category) => traitCategoryLabels.get(category) ?? category).join(" / ")}</Badge>
              ))}
            </Group>
          </Stack>
        </Paper>

        <fieldset className="level-up-fields" disabled={saving}>
          <Stack gap="lg">
            {reward.statPoints > 0 && <section aria-labelledby="level-up-attributes">
              <Group justify="space-between" mb="xs" gap="xs">
                <Title order={3} size="h4" id="level-up-attributes">Характеристики</Title>
                <Badge variant="light" aria-live="polite">Осталось очков: {remaining}</Badge>
              </Group>
              <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
                {attributeDefinitions.map(({ key, label }) => (
                  <PointInput key={key} label={label} value={character.attributes[key]} effectiveValue={rules.scores[key].value}
                    min={base.attributes[key]} max={Math.min(attributeMax, character.attributes[key] + remaining)}
                    onChange={(value) => setChoices((current) => ({ ...current, ...setBaseAttribute(current, key, value) }))} />
                ))}
              </SimpleGrid>
              <Text size="sm" c="dimmed" mt="xs" aria-live="polite">
                Атлетика от силы: {rules.scores.athletics.value}
              </Text>
            </section>}
            {skillGroups.length > 0 && <section aria-labelledby="level-up-skills">
              <Title order={3} size="h4" id="level-up-skills" mb="xs">Навыки</Title>
              <Stack gap="sm">
                {skillGroups.map(({ attribute, skills, earned, spent }) => (
                  <Paper key={attribute} withBorder p="sm" className="sheet-panel">
                    <Group justify="space-between" gap="xs" mb="xs">
                      <Title order={4} size="h5">{attributeDefinitions.find(({ key }) => key === attribute)?.label}</Title>
                      <Badge variant="light" color={spent > earned ? "red" : "violet"} aria-live="polite">
                        Очки навыков: {spent} / {earned}
                      </Badge>
                    </Group>
                    {spent > earned && <Text size="sm" c="orange.3" mb="xs">Уменьшите распределённые очки навыков или снова повысьте характеристику.</Text>}
                    {earned === 0 && spent === 0
                      ? <Text size="sm" c="dimmed">Это повышение не даёт очков навыков с текущим округлением.</Text>
                      : <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
                        {skills.map(({ key, label }) => (
                          <PointInput key={key} label={label} value={character.skills[key]} effectiveValue={rules.scores[key].value}
                            min={base.skills[key]} max={Math.min(skillMax, character.skills[key] + Math.max(0, earned - spent))}
                            onChange={(value) => setChoices((current) => ({ ...current, skills: { ...current.skills, [key]: value } }))} />
                        ))}
                      </SimpleGrid>}
                  </Paper>
                ))}
              </Stack>
            </section>}
            {classPoints > 0 && <ClassDevelopmentTree characterClass={characterClass} points={classPoints}
              rankLimit={getCreationClassRankLimit(levels, reward.level)} development={character.classDevelopment ?? []}
              minimumDevelopment={base.classDevelopment}
              onChange={(classDevelopment) => setChoices((current) => ({ ...current, classDevelopment }))} />}
            {traitChoices.length > 0 && <TraitCards character={character} scores={rules.scores} catalog={catalog}
              choices={traitChoices} existing={base.traitIds}
              onChange={(traitIds) => setChoices((current) => ({ ...current, traitIds }))} />}
          </Stack>
        </fieldset>

        {error && <Alert color="red" role="alert">{error}</Alert>}
        <Group justify="space-between" gap="xs">
          <Button variant="default" disabled={saving} onClick={onClose}>Отмена</Button>
          <Button leftSection={<ArrowUp size={17} />} loading={saving} disabled={overspentSkills} onClick={() => onConfirm(choices)}>Подтвердить повышение</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
