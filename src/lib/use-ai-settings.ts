import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useStore } from "./store";
import { getAiAccess } from "./ai-access.functions";
import { getByok, aiErrorMessage, type Byok } from "./byok";
import { toast } from "sonner";
export function useAiSettings() {
  const { session } = useStore();
  const userId = session?.user.id;
  const access = useServerFn(getAiAccess);
  const [byok, setConfig] = useState<Byok | null>(null);
  const [isAdmin, setAdmin] = useState(false);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setAdmin(false); setReady(false);
    const refresh = () => setConfig(userId ? getByok(userId) : null);
    refresh();
    window.addEventListener("cmq:byok-change", refresh);
    window.addEventListener("storage", refresh);
    if (userId) void access().then((r) => { if (active) setAdmin(r.isAdmin); }).catch(() => {}).finally(() => { if (active) setReady(true); });
    return () => { active = false; window.removeEventListener("cmq:byok-change", refresh); window.removeEventListener("storage", refresh); };
  }, [userId, access]);
  const reportError = (error: unknown) => {
    toast.error(aiErrorMessage(error));
    const message = error instanceof Error ? error.message : "";
    if (message.includes("AI_ADMIN_ONLY") || message.includes("BYOK_INVALID_KEY")) setOpen(true);
  };
  return { userId, byok, isAdmin, ready, canUse: ready && (!!byok || isAdmin), open, setOpen, reportError };
}
export type AiSettingsState = ReturnType<typeof useAiSettings>;
