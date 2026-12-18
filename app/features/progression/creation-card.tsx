import { Check, Star } from "lucide-react";
import { attributeDefinitions } from "../../models/character";
import type { ConfigIdentity } from "../../config/config";
import "./character-creation.css";

export function identityCardDetail(identity: ConfigIdentity): string {
  return attributeDefinitions.flatMap(({ key, label }) => {
    const modifier = identity.statModifiers[key];
    return modifier && (modifier.value || modifier.roll) ? [label] : [];
  }).join(" · ");
}

export function CreationCard({ name, description, detail, selected, disabled, onClick }: {
  name: string;
  description?: string;
  detail?: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const summary = description?.split("\n").find((line) => line.trim())
    ?.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^[\s#>-]+|[*_`]/g, "");

  return (
    <button className="creation-card" type="button" aria-pressed={selected} disabled={disabled} onClick={onClick}>
      <span className="creation-card-title">
        {name}
        {selected && <Check size={16} aria-hidden="true" />}
      </span>
      {summary && <span className="creation-card-summary">{summary}</span>}
      {detail && <span className="creation-card-detail"><Star size={13} aria-hidden="true" />{detail}</span>}
    </button>
  );
}
