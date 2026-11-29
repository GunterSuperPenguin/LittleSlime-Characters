import { Tooltip } from "@mantine/core";
import type { ReactElement } from "react";
import type { CharacterScore } from "../config";
import type { RoundingMode } from "../math";
import { formatRollModifier } from "../model";

const signedNumber = new Intl.NumberFormat("ru", { signDisplay: "always", maximumFractionDigits: 20 });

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
          {score.sources.length === 0 && <div>Модификаторы расы и класса отсутствуют.</div>}
          {score.sources.map(({ kind, name, value, roll }) => {
            const adjustments = [
              value && `${signedNumber.format(value)} к значению`,
              roll && `${signedNumber.format(roll)} к роллу`,
            ].filter(Boolean).join(", ");
            return <div key={kind}>{kind === "race" ? "Раса" : "Класс"} «{name}»: {adjustments}</div>;
          })}
          <div>Итоговое значение: {score.value}</div>
          <div>Итоговый ролл: {formatRollModifier(score.value, roundingMode, score.rollBonus)}</div>
        </>
      )}
    >
      {children}
    </Tooltip>
  );
}
