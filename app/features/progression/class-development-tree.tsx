import { Badge, Group, Stack, Text, Title } from "@mantine/core";
import { Check, Lock } from "lucide-react";
import { useId } from "react";
import { getClassDevelopmentTiers, type ConfigIdentity } from "../../config/config";
import type { ClassDevelopment } from "../../models/character";
import { MarkdownPreview } from "../../components/markdown-preview";
import "./character-creation.css";

export function ClassDevelopmentTree({ characterClass, points, rankLimit, development, minimumDevelopment, required, onChange }: {
  characterClass?: ConfigIdentity;
  points: number;
  rankLimit: number;
  development: ClassDevelopment[];
  minimumDevelopment?: readonly ClassDevelopment[];
  required?: boolean;
  onChange?: (development: ClassDevelopment[]) => void;
}) {
  const headingId = useId();
  const spent = getClassDevelopmentTiers(characterClass, development).length;

  return (
    <Stack component="section" aria-labelledby={headingId} gap="sm">
      <Group justify="space-between" gap="xs">
        <Title id={headingId} order={3} size="h4">Путь развития</Title>
        <Badge variant="light" aria-live="polite">Очки класса: {spent} / {points}</Badge>
      </Group>
      {characterClass?.branches.length ? (
        <>
          {onChange && <Text size="sm" c="dimmed">
            {required && "Выберите хотя бы один ранг. "}
            Каждый ранг стоит 1 очко и открывает следующий в своей ветви.
          </Text>}
          <div className="creation-tree">
            <div className="creation-tree-root">{characterClass.name}</div>
            <div className="creation-tree-branches">
              {characterClass.branches.map(({ id, name, tiers }) => {
                const currentRank = development.find(({ branchId }) => branchId === id)?.rank;
                const currentIndex = tiers.filter(({ rank }) => currentRank !== undefined && rank <= currentRank).length - 1;
                const minimumRank = minimumDevelopment?.find(({ branchId }) => branchId === id)?.rank;
                return (
                  <section key={id} className="creation-tree-branch">
                    <Title order={4} size="h5">{name}</Title>
                    <ol>
                      {tiers.map(({ rank, abilities, spellSlots }, index) => {
                        const selected = index <= currentIndex;
                        const locked = !selected && (index !== currentIndex + 1 || spent >= points || rank > rankLimit);
                        const editable = !!onChange && !locked && !(selected && minimumRank !== undefined && rank <= minimumRank);
                        return (
                          <li key={rank} className="creation-tree-node" data-selected={selected}>
                            <button
                              type="button"
                              aria-label={`${name}, ранг ${rank}`}
                              aria-pressed={selected}
                              disabled={!editable}
                              onClick={() => {
                                const next = development.filter(({ branchId }) => branchId !== id);
                                const nextRank = selected ? tiers[index - 1]?.rank : rank;
                                if (nextRank !== undefined) next.push({ branchId: id, rank: nextRank });
                                onChange?.(next);
                              }}
                            >
                              Ранг {rank}
                              {selected ? <Check size={15} aria-hidden="true" /> : locked && <Lock size={14} aria-hidden="true" />}
                            </button>
                            {!selected && rank > rankLimit && <Text size="xs" c="dimmed">Требует уровня развития {rank}</Text>}
                            {(abilities.length > 0 || spellSlots > 0) && (
                              <details>
                                <summary>{abilities.map(({ name }) => name).join(", ") || "Ячейки заклинаний"}</summary>
                                {abilities.map(({ name, description }, index) => (
                                  <div key={index}>
                                    <Text size="xs" fw={700}>{name}</Text>
                                    <MarkdownPreview markdown={description} />
                                  </div>
                                ))}
                                {spellSlots > 0 && <Text size="xs">Ячейки заклинаний: +{spellSlots}</Text>}
                              </details>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </section>
                );
              })}
            </div>
          </div>
        </>
      ) : <Text size="sm" c="dimmed">
        {characterClass ? "Для этого класса не настроены пути развития." : "Выберите класс, чтобы увидеть его дерево развития."}
      </Text>}
    </Stack>
  );
}
