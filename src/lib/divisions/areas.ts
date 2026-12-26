/** "Composites (Bamboo; Sisal); Tribology" → two areas. HR separates with ";" or ","; brackets stay whole. */
export function splitAreas(text: string | null | undefined): string[] {
  return (text ?? '').split(/[;,](?![^(]*\))/).map(s => s.trim()).filter(Boolean);
}
