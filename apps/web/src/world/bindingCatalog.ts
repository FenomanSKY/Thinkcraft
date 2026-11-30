// [Diubah oleh Codex - 2026-11-30] Gunakan katalog bersama dan tampilkan parameter yang dapat diedit.

import type { BindingOption } from "@rakit/shared";

export { bindingOption, bindingOptions } from "@rakit/shared";

export function editableParams(mapping: string, option?: BindingOption): string[] {
  if (option?.direction === "read") return Object.keys(option.params ?? {});
  const effect = mapping.split(":")[1] ?? "";
  if (effect === "rotate") return ["axis", "scale", "offset"];
  if (effect === "conveyorSpeed" || /^(rotate|offset)[XYZ]$/.test(effect)) return ["scale", "offset"];
  if (effect === "glow" || effect === "colorGlow") return ["on"];
  return [];
}
