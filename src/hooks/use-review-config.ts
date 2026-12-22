import { useEffect, useState } from "react";
import { DEFAULT_CFG, getReviewCfg } from "@/lib/review";
export function useReviewConfig() {
  const [state, set] = useState({ cfg: DEFAULT_CFG, ready: false });
  useEffect(() => {
    const refresh = () => set({ cfg: getReviewCfg(), ready: true });
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("review-settings", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("review-settings", refresh);
    };
  }, []);
  return state;
}
