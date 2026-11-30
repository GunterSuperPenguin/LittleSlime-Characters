import { Box, Paper, Stack, Text, Title } from "@mantine/core";
import { MarkdownPreview } from "./MarkdownPreview";
import "./sheet.css";

const metrics = [
  { target: "physical_defense", label: "Физическая защита" },
  { target: "bullet_magic", label: "Магические пули" },
  { target: "passive_perception", label: "Пассивное восприятие" },
  { target: "passive_lie_detection", label: "Пассивная проницательность" },
  { target: "thrown_damage_multiplier", label: "Урон метаемых предметов", multiplier: true },
  { target: "mental_damage_multiplier", label: "Ментальный урон", multiplier: true },
  { target: "poison_effect_multiplier", label: "Действие яда", multiplier: true },
  { target: "can_wield_two_handed_weapons_one_handed", label: "Двуручное оружие в одной руке" },
];
const combatRolls = [
  { target: "attack_roll", label: "Ролл атаки" },
  { target: "block_roll", label: "Ролл блока" },
  { target: "dodge_roll", label: "Ролл уворота" },
  { target: "counteraction_roll", label: "Ролл контрдействия" },
  { target: "fist_attack_roll", label: "Ролл атаки кулаками" },
  { target: "ranged_attack_roll", label: "Ролл дальнобойным" },
];
const numberFormat = new Intl.NumberFormat("ru", { maximumSignificantDigits: 15 });

function formatValue(value: number | boolean, multiplier = false) {
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  return multiplier ? `×${numberFormat.format(value)}` : numberFormat.format(value);
}

function formatCombatModifier(value: number | "disadvantage") {
  return value === "disadvantage" ? "Помеха" : `${value > 0 ? "+" : ""}${numberFormat.format(value)}`;
}

export function Bonuses({ values, activeRules, combatBuffs }: {
  values: Partial<Record<string, number | boolean>>;
  activeRules: readonly { key: string; description: string }[];
  combatBuffs: readonly { key: string; label: string; value: number | "disadvantage" }[];
}) {
  const configuredMetrics = metrics.flatMap(({ target, label, multiplier }) => {
    const value = values[target];
    return value === undefined ? [] : [{ target, label, value: formatValue(value, multiplier) }];
  });
  const remainingBuffs = new Map(combatBuffs.map((buff) => [buff.key, buff]));
  const rollMetrics = combatRolls.map(({ target, label }) => {
    const value = formatCombatModifier(remainingBuffs.get(target)?.value ?? 0);
    const disadvantageKey = `${target}:disadvantage`;
    const disadvantage = remainingBuffs.get(disadvantageKey);
    remainingBuffs.delete(target);
    remainingBuffs.delete(disadvantageKey);
    return { target, label, value: disadvantage ? `${value} · ${formatCombatModifier(disadvantage.value)}` : value };
  });
  const combatMetrics = Array.from(remainingBuffs.values(), ({ key, label, value }) => ({
    target: key,
    label,
    value: formatCombatModifier(value),
  }));
  const displayedMetrics = [...configuredMetrics, ...rollMetrics, ...combatMetrics];
  const descriptions = activeRules.filter(({ description }) => description.trim());

  return (
    <Paper component="section" className="sheet-panel workbench-hero-bonuses" aria-labelledby="sheet-bonuses-title" withBorder p="md">
      <Stack gap="sm">
        <Title className="sheet-title" order={2} id="sheet-bonuses-title">Бонусы характеристик</Title>

        <Box
          component="dl"
          m={0}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 12rem), 1fr))",
            gap: "var(--mantine-spacing-sm)",
          }}
        >
          {displayedMetrics.map(({ target, label, value }) => (
            <div key={target}>
              <Text component="dt" size="sm" className="sheet-muted">{label}</Text>
              <Text component="dd" m={0} fw={600}>{value}</Text>
            </div>
          ))}
        </Box>

        {descriptions.length > 0 && (
          <Box component="details">
            <Text component="summary" size="sm" fw={600} style={{ cursor: "pointer" }}>Действующие правила</Text>
            <Box component="ul" m={0} ps="md">
              {descriptions.map(({ key, description }, index) => (
                <Box component="li" mt="xs" key={`${key}-${index}`}>
                  <MarkdownPreview markdown={description} />
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </Stack>
    </Paper>
  );
}
