import type { CharacterScore, CharacterScores } from "../config";
import type { RoundingMode } from "../math";
import {
  ATTRIBUTES,
  SKILL_GROUPS,
  formatRollModifier,
  type Character,
} from "../model";
import { ScoreTooltip } from "./ScoreTooltip";
import "./sidebar-stats.css";

type SidebarStatsProps = {
  character: Character;
  maxHealth: number;
  status: string | null;
};

function StatsRow({
  label,
  score,
  roundingMode,
  className,
}: {
  label: string;
  score: CharacterScore;
  roundingMode: RoundingMode;
  className: string;
}) {
  const modified = score.sources.length > 0;
  return (
    <ScoreTooltip score={score} roundingMode={roundingMode}>
      <tr className={className} tabIndex={modified ? 0 : undefined}>
        <th scope="row">
          <span className={modified ? "score-modifier-label" : undefined}>
            {label}
          </span>
        </th>
        <td>{score.value}</td>
        <td>
          {formatRollModifier(
            score.value,
            roundingMode,
            score.rollBonus,
            score.rollOverride
          )}
        </td>
      </tr>
    </ScoreTooltip>
  );
}

export function StatsTable({
  scores,
  roundingMode,
}: {
  scores: CharacterScores;
  roundingMode: RoundingMode;
}) {
  return (
    <section
      className="workbench-stats-column"
      aria-labelledby="stats-table-title"
    >
      <h2 id="stats-table-title">Характеристики и навыки</h2>
      <div
        className="sidebar-stats-scroll"
        role="region"
        aria-label="Таблица характеристик и навыков"
        tabIndex={0}
      >
        <table
          className="sidebar-stats-table"
          aria-label="Значения и роллы персонажа"
        >
          <thead>
            <tr>
              <th scope="col">Параметр</th>
              <th scope="col">Значение</th>
              <th scope="col">Ролл</th>
            </tr>
          </thead>
          {SKILL_GROUPS.map(({ attribute, skills }) => (
            <tbody key={attribute}>
              <StatsRow
                className="sidebar-stats-attribute"
                label={
                  ATTRIBUTES.find(({ key }) => key === attribute)?.label ??
                  attribute
                }
                score={scores[attribute]}
                roundingMode={roundingMode}
              />
              {skills.map(({ key, label }) => (
                <StatsRow
                  key={key}
                  className="sidebar-stats-skill"
                  label={label}
                  score={scores[key]}
                  roundingMode={roundingMode}
                />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
