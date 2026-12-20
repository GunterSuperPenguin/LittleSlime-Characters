import { ActionIcon, Group, Paper, Text, Title } from "@mantine/core";
import { ChevronDown, Hand, HardHat, Layers, Minus, Plus, RectangleHorizontal, Shield, Shirt, type LucideIcon } from "lucide-react";
import type { Character } from "../../models/character";
import { maxLimbCount, type characterEquipment, type Equipment, type EquipmentSlot } from "./equipment";
import "./paper-doll.css";

type PaperDollProps = {
  doll: ReturnType<typeof characterEquipment>;
  editing: boolean;
  onChange: (character: Character) => void;
};

function Arm({ item, transform }: { item?: string; transform?: string }) {
  return (
    <g data-equipped={!!item} transform={transform}>
      <path d="M51 74l15 11-13 34-11 38-9 9-8-7 6-16 7-35z" />
      <path d="M34 115l18 6-10 28-14-4zM37 106l16 5 1 11-12 2-8-8zM28 148l14 5-5 12-8 2-5-8z" />
      <path d="M35 119l5 8-8 18-4-1zM44 85l7 6-11 18-2-2z" className="equipment-facet" />
      <path d="M32 130l16 5m-18 2 15 5" fill="none" />
    </g>
  );
}

function Silhouette({ slots, limbCount }: Equipment) {
  return (
    <svg className="equipment-figure" viewBox="0 0 180 280" fill="none" strokeLinejoin="round" aria-hidden="true">
      <g stroke="#59476f" strokeWidth=".8">
        <circle cx="90" cy="111" r="85" strokeDasharray="1 5" />
        <circle cx="90" cy="111" r="79" />
        <circle cx="90" cy="111" r="68" strokeDasharray="53 54" />
        <path d="M90 1v276M1 111h178M33 54l114 114m0-114L33 168" opacity=".5" />
        <path d="M90 4l4 8-4 8-4-8zM90 265l4 6-4 6-4-6zM5 107l4 4-4 4-4-4zM175 107l4 4-4 4-4-4z" fill="#9480ad" />
        <ellipse cx="90" cy="252" rx="60" ry="7" />
      </g>
      <g className="equipment-plate">
        {[false, true].map((right) => (
          <g key={String(right)} transform={right ? "translate(180) scale(-1 1)" : undefined}>
            <path d="M90 132H66l-8 29 5 35 14 2 13-38zM63 193l-8 45-10 9v5h26l2-14 3-40z" />
            <path d="M63 193l6 9-9 33-5 3zM90 139l-14 32-1 16 15-27z" className="equipment-facet" />
            <path d="M60 187l10-6 10 8-4 12-9 5-7-8zM55 237l16 5m-23 3 19 2" />
            {limbCount >= (right ? 4 : 3) && (
              <Arm item={right ? slots.limb4 : slots.limb3} transform="translate(17 33) scale(.8 .88)" />
            )}
            {(!right || limbCount >= 2) && (
              <Arm item={right ? slots.limb2 : slots.limb1} transform={limbCount > 2 ? "rotate(15 56 80)" : undefined} />
            )}
            <g data-equipped={!!slots.torsoOver}>
              <path d="M71 62l-16 1-13 9-4 17 20 7 12-11z" />
              <path d="M71 64L57 78l-19 9 4-15 13-9z" className="equipment-facet" />
              <path d="M41 78l15-6 11 11" fill="none" />
            </g>
          </g>
        ))}
        <g data-equipped={!!slots.torsoUnder}>
          <path d="M61 86h58l-9 38 12 35-20 8-12-9-12 9-20-8 12-35z" />
          <path d="M65 107l25 9 25-9m-48 8 23 8 23-8m-50 30 27 9 27-9" fill="none" />
        </g>
        <g data-equipped={!!slots.torso}>
          <path d="M70 60l20 7 20-7 14 20-9 23-25 10-25-10-9-23z" />
          <path d="M90 74v38l25-9 9-23-21 11zM56 80l11 17 19-4z" className="equipment-facet" />
          <path d="M58 78l23 8 9-9 9 9 23-8M90 85l6 8-6 10-6-10z" fill="none" />
        </g>
        <g data-equipped={!!(slots.belt1 || slots.belt2 || slots.belt3)}>
          <path d="M68 121l22 4 22-4 2 11-24 5-24-5z" />
          <path d="M90 120l11 10-11 10-11-10zM90 126l4 4-4 4-4-4z" />
        </g>
        <path data-equipped={!!slots.headUnder} d="M76 46l-6 17 20 12 20-12-6-17z" />
        <g data-equipped={!!slots.head}>
          <path d="M72 45l2-13 16-9 16 9 2 13-5 14-13 8-13-8z" />
          <path className="equipment-facet" d="M90 24v42l13-7 5-14-2-13z" />
          <path d="M72 39l18 5 18-5-4 9-11 3-3 15-3-15-11-3z" fill="#171321" />
          <path d="M90 23l4 10-4 8-4-8z" />
        </g>
      </g>
    </svg>
  );
}

export function PaperDoll({ doll, editing, onChange }: PaperDollProps) {
  const { limbCount, slots } = doll.equipment;

  function slot(key: EquipmentSlot, label: string, Icon: LucideIcon) {
    const choices = doll.options(key);
    const selected = choices.find((item) => item.id === slots[key]);
    return (
      <label key={key} className="equipment-slot" data-equipped={!!selected} title={selected?.name ?? label}>
        <Icon size={19} aria-hidden="true" />
        <span>{label}</span>
        <select aria-label={label} value={slots[key] ?? ""} onChange={(event) => onChange(doll.select(key, event.currentTarget.value))}>
          <option value="">Пусто</option>
          {choices.map(({ id, name, hands }) => (
            <option key={id} value={id}>{name}{hands > 1 ? ` · ${hands} рук.` : ""}</option>
          ))}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </label>
    );
  }

  return (
    <Paper component="section" className="sheet-panel equipment" aria-labelledby="equipment-title" withBorder p="md">
      <Group justify="space-between" gap="xs" mb="md">
        <Title className="sheet-title" order={2} id="equipment-title">Экипировка</Title>
        <Group gap={6}>
          <Text size="xs" className="sheet-muted">Конечности</Text>
          {editing && <ActionIcon size="sm" variant="light" aria-label="Убрать конечность" disabled={limbCount <= 1}
            onClick={() => onChange(doll.resize(limbCount - 1))}><Minus size={14} /></ActionIcon>}
          <Text size="sm" fw={600} aria-live="polite">{limbCount}</Text>
          {editing && <ActionIcon size="sm" variant="light" aria-label="Добавить конечность" disabled={limbCount >= maxLimbCount}
            onClick={() => onChange(doll.resize(limbCount + 1))}><Plus size={14} /></ActionIcon>}
        </Group>
      </Group>
      <div className="equipment-layout">
        <Silhouette {...doll.equipment} />
        <div className="equipment-head">
          {slot("head", "Шлем", HardHat)}
          {slot("headUnder", "Подшлемник", Layers)}
          {slot("belt1", doll.belts.length > 1 ? "Пояс 1" : "Пояс", RectangleHorizontal)}
        </div>
        <div className="equipment-body">
          {slot("torsoOver", "Броня · доп. слой", Layers)}
          {slot("torso", "Броня · основа", Shield)}
          {slot("torsoUnder", "Броня · нижний", Shirt)}
        </div>
        <div className="equipment-limbs">
          {doll.limbs.map((key, index) => slot(key, `Конечность ${index + 1}`, Hand))}
          {doll.belts.slice(1).map((key, index) => slot(key, `Пояс ${index + 2}`, RectangleHorizontal))}
        </div>
      </div>
      {doll.unplaced.length > 0 && (
        <Text size="xs" mt="sm" className="sheet-muted" role="status">
          Экипированы вне схемы: {doll.unplaced.map(({ name }) => name).join(", ")}.
        </Text>
      )}
    </Paper>
  );
}
