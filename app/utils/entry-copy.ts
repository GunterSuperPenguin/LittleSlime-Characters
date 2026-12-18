export function copyEntryLabel(label: string): string {
  const suffix = " (копия)";
  return `${label.trim().slice(0, 100 - suffix.length).trimEnd()}${suffix}`.trim();
}
