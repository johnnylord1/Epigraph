import type { FirstRunPath, FirstRunStep } from "../../lib/firstRun";

export const ENTRY_CHOICES: readonly { path: FirstRunPath; step: FirstRunStep; key: string }[] = [
  { path: "sync", step: "sync", key: "sync" },
  { path: "fresh", step: "sources", key: "fresh" },
  { path: "backup", step: "backup", key: "backup" },
];
