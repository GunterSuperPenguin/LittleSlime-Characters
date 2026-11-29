import type { RoundingMode } from "../math";
import { ATTRIBUTES, SKILL_GROUPS, formatRollModifier, type Character } from "../model";
import "./sidebar-stats.css";

type SidebarStatsProps = {
  character: Character;
  maxHealth: number;
  status: string | null;
};

export function SidebarStats({ character, maxHealth, status }: SidebarStatsProps) {
  return (
    <section className="sidebar-stats" aria-labelledby="sidebar-stats-title">
      <h2 id="sidebar-stats-title">Character summary</h2>
      <dl className="sidebar-stats-details">
        <dt>Name</dt>
        <dd>{character.name.trim() || "Unnamed character"}</dd>
        <dt>Race</dt>
        <dd>{character.ancestry || "—"}</dd>
        <dt>Class</dt>
        <dd>{character.characterClass || "—"}</dd>
        <dt>Level</dt>
        <dd>{character.level}</dd>
        <dt>Health</dt>
        <dd>{character.health} / {maxHealth} HP</dd>
      </dl>
      {status && <p className="sidebar-stats-health-status" role="status">{status}</p>}
    </section>
  );
}

export function StatsTable({ character, roundingMode }: { character: Character; roundingMode: RoundingMode }) {
  return (
    <section className="workbench-stats-column" aria-labelledby="stats-table-title">
      <h2 id="stats-table-title">Character stats</h2>
      <div className="sidebar-stats-scroll" role="region" aria-label="Ability scores and skill rolls" tabIndex={0}>
        <table className="sidebar-stats-table" aria-label="Character scores and rolls">
          <thead>
            <tr>
              <th scope="col">Stat</th>
              <th scope="col">Score</th>
              <th scope="col">Roll</th>
            </tr>
          </thead>
          {SKILL_GROUPS.map(({ attribute, skills }) => (
            <tbody key={attribute}>
              <tr className="sidebar-stats-attribute">
                <th scope="row">{ATTRIBUTES.find(({ key }) => key === attribute)?.label}</th>
                <td>{character.attributes[attribute]}</td>
                <td>{formatRollModifier(character.attributes[attribute], roundingMode)}</td>
              </tr>
              {skills.map(({ key, label }) => (
                <tr className="sidebar-stats-skill" key={key}>
                  <th scope="row">{label}</th>
                  <td>{character.skills[key]}</td>
                  <td>{formatRollModifier(character.skills[key], roundingMode)}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
