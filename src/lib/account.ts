import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "./store";

export const accountQueryKey = (version: number) => ["account", version] as const;

export function useAccountIdentity() {
  const { session, accountVersion } = useSession();
  const id = session?.user.id;
  return useQuery({
    queryKey: [...accountQueryKey(accountVersion), id, "profile"],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("profiles")
        .select("display_name,avatar_path,bio,is_public")
        .eq("id", id!)
        .abortSignal(signal)
        .maybeSingle();
      if (error) {
        if (error.code !== "42703" && error.code !== "PGRST204") throw error;
        const old = await supabase
          .from("profiles")
          .select("display_name")
          .eq("id", id!)
          .abortSignal(signal)
          .maybeSingle();
        if (old.error) throw old.error;
        return { display_name: old.data?.display_name ?? null, avatar_path: null, bio: "", is_public: false };
      }
      return { display_name: data?.display_name ?? null, avatar_path: data?.avatar_path ?? null, bio: data?.bio ?? "", is_public: data?.is_public ?? false };
    },
  });
}

export function useAccountProfile() {
  const identity = useAccountIdentity();
  return { ...identity, data: identity.data?.display_name };
}

export function useAdminRole() {
  const { session, accountVersion } = useSession();
  const id = session?.user.id;
  return useQuery({
    queryKey: [...accountQueryKey(accountVersion), id, "admin"],
    enabled: !!id,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", id!)
        .abortSignal(signal);
      if (error) throw error;
      return !!data?.some((row) => row.role === "admin");
    },
  });
}
