import type { AppResult } from "../types";

/** A reported registry is not proof of package provenance or safety. */
export function reportedRegistry(app: Pick<AppResult, "source" | "registry">): string {
  for (const value of [app.source, app.registry]) {
    if (typeof value !== "string") continue;
    const label = value.trim();
    if (label && !["official", "verified", "unknown"].includes(label.toLowerCase())) return label;
  }
  return "Unknown";
}
