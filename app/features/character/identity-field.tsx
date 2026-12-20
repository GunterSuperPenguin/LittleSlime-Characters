import { Autocomplete, TextInput } from "@mantine/core";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { normalizeConfigIdentity, type ConfigIdentity } from "../../config/config";

type IdentityFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  identities: readonly ConfigIdentity[];
};

export function IdentityField({ identities, label, value, onChange }: IdentityFieldProps) {
  const [searching, setSearching] = useState(false);
  if (identities.length === 0) {
    return <TextInput label={label} value={value} maxLength={100} onChange={(event) => onChange(event.currentTarget.value)} />;
  }

  return (
    <Autocomplete
      label={label}
      value={value}
      onChange={(next) => {
        setSearching(true);
        onChange(next);
      }}
      onDropdownClose={() => setSearching(false)}
      maxLength={100}
      data={[...new Set(identities.map(({ name }) => name))]}
      rightSection={<ChevronDown size={16} aria-hidden="true" />}
      rightSectionPointerEvents="none"
      filter={({ options, search }) => {
        const query = normalizeConfigIdentity(search);
        if (!searching || !query) return options;
        const matchingNames = new Set(identities.filter(({ aliases }) => aliases.some((alias) => normalizeConfigIdentity(alias).includes(query))).map(({ name }) => name));
        return options.filter((option) => "value" in option && matchingNames.has(option.value));
      }}
    />
  );
}
