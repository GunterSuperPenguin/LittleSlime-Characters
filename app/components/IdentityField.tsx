import { Autocomplete, TextInput } from "@mantine/core";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { ConfigIdentity } from "../config";

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/[\s_-]+/g, "-");
}

export function findConfigIdentity(identities: readonly ConfigIdentity[], value: string) {
  const query = normalize(value);
  if (!query) return undefined;
  return identities.find(({ name }) => normalize(name) === query)
    ?? identities.find(({ aliases }) => aliases.some((alias) => normalize(alias) === query));
}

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
        const query = normalize(search);
        if (!searching || !query) return options;
        const matchingNames = new Set(identities.filter(({ aliases }) => aliases.some((alias) => normalize(alias).includes(query))).map(({ name }) => name));
        return options.filter((option) => "value" in option && matchingNames.has(option.value));
      }}
    />
  );
}
