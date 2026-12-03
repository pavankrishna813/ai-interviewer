import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { isSuperAdminUser, protectedProcedure, router } from "../trpc";

export const userRouter = router({
  accessInfo: protectedProcedure.query(async ({ ctx }) => {
    const isSuperAdmin = await isSuperAdminUser(
      ctx.supabase,
      ctx.user.id,
      ctx.user.email,
    );
    const { data: profile } = await ctx.supabase
      .from("profiles")
      .select("role")
      .eq("id", ctx.user.id)
      .single();

    return {
      isSuperAdmin,
      role: (profile?.role as string | undefined) ?? "USER",
    };
  }),

  updateName: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(100),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { error } = await ctx.supabase
        .from("profiles")
        .update({ name: input.name })
        .eq("id", ctx.user.id);

      if (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: error.message,
        });
      }

      return { success: true };
    }),
});
