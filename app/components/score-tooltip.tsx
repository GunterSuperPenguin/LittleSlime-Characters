import { Tooltip } from "@mantine/core";
import type { ReactElement } from "react";
import type { CharacterScore } from "../config/config";
import type { RoundingMode } from "../utils/math";
import { formatRollModifier } from "../models/character";

const signedNumber = new Intl.NumberFormat("ru", { signDisplay: "always", maximumFractionDigits: 20 });
const sourceLabels = { race: "Раса", class: "Класс", bonus: "Бонус", item: "Предмет", effect: "Эффект" };

export function ScoreTooltip({ score, roundingMode, children }: {
  score: CharacterScore;
  roundingMode: RoundingMode;
  children: ReactElement;
}) {
  return (
    <Tooltip
      events={{ hover: true, focus: true, touch: false }}
      openDelay={200}
      multiline
      style={{ maxWidth: "min(20rem, calc(100vw - 1rem))", overflowWrap: "anywhere" }}
      label={(
        <>
          <div>Базовое значение: {score.base}</div>
          {score.sources.length === 0 && <div>Модификаторы отсутствуют.</div>}
          {score.sources.map(({ kind, name, value, roll, setRoll }, index) => {
            const adjustments = [
              value && `${signedNumber.format(value)} к значению`,
              roll && `${signedNumber.format(roll)} к роллу`,
              setRoll !== undefined && `ролл = ${signedNumber.format(setRoll)}`,
            ].filter(Boolean).join(", ");
            return <div key={index}>{sourceLabels[kind]} «{name}»: {adjustments}</div>;
          })}
          <div>Итоговое значение: {score.value}</div>
          <div>Итоговый ролл: {formatRollModifier(score.value, roundingMode, score.rollBonus, score.rollOverride)}</div>
        </>
      )}
    >
      {children}
    </Tooltip>
  );
}
