import { useEffect, useState } from "react";
import { useAdminRole } from "./account";
import { useSession } from "./store";
import { getByok, aiErrorMessage, type Byok } from "./byok";
import { toast } from "sonner";
export function useAiSettings() {
  const { session, accountVersion } = useSession();
  const userId = session?.user.id;
  const { data: isAdmin = false, isPending } = useAdminRole();
  const [settings, setSettings] = useState<{ version: number; byok: Byok | null }>();
  const byok = settings?.version === accountVersion ? settings.byok : null;
  const ready = settings?.version === accountVersion && !isPending;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const refresh = () => setSettings({ version: accountVersion, byok: userId ? getByok(userId) : null });
    refresh();
    window.addEventListener("cmq:byok-change", refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener("cmq:byok-change", refresh); window.removeEventListener("storage", refresh); };
  }, [userId, accountVersion]);
  const reportError = (error: unknown) => {
    toast.error(aiErrorMessage(error));
    const message = error instanceof Error ? error.message : "";
    if (message.includes("AI_ADMIN_ONLY") || message.includes("BYOK_INVALID_KEY")) setOpen(true);
  };
  return { userId, byok, isAdmin, ready, canUse: ready && (!!byok || isAdmin), open, setOpen, reportError };
}
export type AiSettingsState = ReturnType<typeof useAiSettings>;
