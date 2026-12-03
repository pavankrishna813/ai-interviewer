"use client";

import { useAuth } from "@/components/auth-provider";
import { trpc } from "@/lib/trpc/client";

export function useSuperAdmin() {
  const { user, profile, loading: authLoading } = useAuth();
  const query = trpc.user.accessInfo.useQuery(undefined, {
    enabled: !!user && !authLoading,
    staleTime: 60_000,
    retry: false,
  });

  const isSuperAdmin =
    profile?.role === "ADMIN" || query.data?.isSuperAdmin === true;

  return {
    isSuperAdmin,
    isLoading:
      authLoading ||
      (!!user && profile?.role !== "ADMIN" && query.isLoading),
  };
}
