import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "./store";

export const accountQueryKey = (version: number) => ["account", version] as const;

export function useAccountProfile() {
  const { session, accountVersion } = useSession();
  const id = session?.user.id;
  return useQuery({
    queryKey: [...accountQueryKey(accountVersion), id, "profile"],
    enabled: !!id,
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("profiles").select("display_name")
        .eq("id", id!).abortSignal(signal).maybeSingle();
      if (error) throw error;
      return data?.display_name ?? null;
    },
  });
}

export function useAdminRole() {
  const { session, accountVersion } = useSession();
  const id = session?.user.id;
  return useQuery({
    queryKey: [...accountQueryKey(accountVersion), id, "admin"],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.from("user_roles").select("role")
        .eq("user_id", id!).abortSignal(signal);
      if (error) throw error;
      return !!data?.some((row) => row.role === "admin");
    },
  });
}
