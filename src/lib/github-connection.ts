import type { Data } from "./store";
import { unseal } from "./token-crypto.ts";

export function connectionStatus(github: Data["github"], userId: string) {
  const saved = Boolean(github?.sealed);
  let needsUpdate = Boolean(github?.rejected);
  if (github?.sealed) {
    try {
      if (!unseal(github.sealed,userId)) needsUpdate = true;
    } catch {
      needsUpdate = true;
    }
  }
  return {login:github?.login, syncedAt:github?.syncedAt, saved, needsUpdate};
}
