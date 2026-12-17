import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { sendOrgAccountWelcomeEmail, isSmtpConfigured } from "@/lib/email/smtp";
import { nanoid } from "@/lib/id";
import { isSuperAdminUser, superAdminProcedure, router } from "../trpc";

function generateTemporaryPassword(): string {
  // Produces a readable 14-char password satisfying uppercase/lowercase/digit/symbol rules
  const raw = randomBytes(9).toString("base64url").slice(0, 11);
  return `${raw}A9!`;
}

function resolveAppLoginUrl(): string {
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://interview.troven.in";
  return `${base.replace(/\/$/, "")}/login`;
}

export const userManagementRouter = router({
  list: superAdminProcedure.query(async ({ ctx }) => {
    const [orgsRes, profilesRes, membersRes] = await Promise.all([
      ctx.supabase
        .from("organizations")
        .select("id, name, slug, ownerId, createdAt")
        .order("createdAt", { ascending: false }),
      ctx.supabase
        .from("profiles")
        .select("id, email, name, role, organization, createdAt")
        .order("createdAt", { ascending: false }),
      ctx.supabase
        .from("organization_members")
        .select("id, workspaceId, userId, role, joinedAt"),
    ]);

    const orgs = orgsRes.data ?? [];
    const profiles = profilesRes.data ?? [];
    const members = membersRes.data ?? [];

    const orgMap = new Map(
      orgs.map((o) => [
        o.id as string,
        { id: o.id as string, name: o.name as string, slug: o.slug as string },
      ]),
    );

    const membershipsByUser = new Map<
      string,
      Array<{ organizationId: string; organizationName: string; role: string }>
    >();

    for (const m of members) {
      const uid = m.userId as string;
      const org = orgMap.get(m.workspaceId as string);
      if (!org) continue;
      const arr = membershipsByUser.get(uid) ?? [];
      arr.push({
        organizationId: org.id,
        organizationName: org.name,
        role: m.role as string,
      });
      membershipsByUser.set(uid, arr);
    }

    const users = profiles.map((p) => ({
      id: p.id as string,
      email: p.email as string,
      name: (p.name as string | null) ?? null,
      role: p.role as string,
      organizationLabel: (p.organization as string | null) ?? null,
      createdAt: p.createdAt as string,
      organizations: membershipsByUser.get(p.id as string) ?? [],
    }));

    return {
      users,
      organizations: orgs.map((o) => ({
        id: o.id as string,
        name: o.name as string,
        slug: o.slug as string,
        ownerId: o.ownerId as string,
        createdAt: o.createdAt as string,
      })),
      smtpConfigured: isSmtpConfigured(),
    };
  }),

  createOrgAccount: superAdminProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(100),
        email: z.string().trim().email(),
        password: z.string().min(8).max(128).optional(),
        organizationMode: z.enum(["new", "existing"]).default("new"),
        organizationName: z.string().trim().min(1).max(100).optional(),
        existingOrganizationId: z.string().optional(),
        memberRole: z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]).default("OWNER"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const normalizedEmail = input.email.toLowerCase();

      if (input.organizationMode === "new" && !input.organizationName) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Organization name is required when creating a new organization.",
        });
      }
      if (input.organizationMode === "existing" && !input.existingOrganizationId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Please select an organization.",
        });
      }

      const { data: existingProfile } = await ctx.supabase
        .from("profiles")
        .select("id")
        .eq("email", normalizedEmail)
        .maybeSingle();

      if (existingProfile) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "An account with this email already exists.",
        });
      }

      let targetOrg: { id: string; name: string; slug: string } | null = null;
      if (input.organizationMode === "existing") {
        const { data: foundOrg } = await ctx.supabase
          .from("organizations")
          .select("id, name, slug")
          .eq("id", input.existingOrganizationId!)
          .single();

        if (!foundOrg) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Selected organization was not found.",
          });
        }
        targetOrg = {
          id: foundOrg.id as string,
          name: foundOrg.name as string,
          slug: foundOrg.slug as string,
        };
      }

      const finalPassword = input.password?.trim() || generateTemporaryPassword();
      const orgLabel =
        input.organizationMode === "new"
          ? input.organizationName!
          : targetOrg!.name;

      const { data: authCreated, error: authError } =
        await ctx.supabase.auth.admin.createUser({
          email: normalizedEmail,
          password: finalPassword,
          email_confirm: true,
          user_metadata: {
            name: input.name,
            organization: orgLabel,
          },
        });

      if (authError || !authCreated?.user) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: authError?.message || "Failed to create auth account.",
        });
      }

      const newUserId = authCreated.user.id;

      // Remove the default "Personal" organization created by the auth trigger
      await ctx.supabase
        .from("organizations")
        .delete()
        .eq("slug", `personal-${newUserId}`);

      try {
        // Ensure profile exists with isolated USER role (never Super Admin)
        const { error: profileError } = await ctx.supabase
          .from("profiles")
          .upsert(
            {
              id: newUserId,
              email: normalizedEmail,
              name: input.name,
              organization: orgLabel,
              role: "USER",
            },
            { onConflict: "id" },
          );

        if (profileError) {
          throw new Error(profileError.message);
        }

        if (input.organizationMode === "new") {
          const { data: createdOrg, error: orgError } = await ctx.supabase
            .from("organizations")
            .insert({
              name: input.organizationName!,
              slug: nanoid(8),
              ownerId: newUserId,
            })
            .select("id, name, slug")
            .single();

          if (orgError || !createdOrg) {
            throw new Error(orgError?.message || "Failed to create organization.");
          }

          targetOrg = {
            id: createdOrg.id as string,
            name: createdOrg.name as string,
            slug: createdOrg.slug as string,
          };

          const { error: projError } = await ctx.supabase.from("projects").insert({
            organizationId: targetOrg.id,
            name: "Default",
            createdBy: newUserId,
          });
          if (projError) {
            throw new Error(projError.message);
          }
        }

        const { error: memberError } = await ctx.supabase
          .from("organization_members")
          .insert({
            workspaceId: targetOrg!.id,
            userId: newUserId,
            role: input.memberRole,
          });

        if (memberError) {
          throw new Error(memberError.message);
        }
      } catch (err) {
        // Roll back auth user (cascade removes partial profile/org rows) on setup failure
        await ctx.supabase.auth.admin.deleteUser(newUserId).catch(() => {});
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: err instanceof Error ? err.message : "Failed to initialize organization account.",
        });
      }

      const emailResult = await sendOrgAccountWelcomeEmail({
        to: normalizedEmail,
        name: input.name,
        organizationName: targetOrg!.name,
        loginUrl: resolveAppLoginUrl(),
        temporaryPassword: finalPassword,
      });

      return {
        user: {
          id: newUserId,
          email: normalizedEmail,
          name: input.name,
          role: "USER",
        },
        organization: targetOrg!,
        temporaryPassword: finalPassword,
        emailResult,
      };
    }),

  updateUserOrganizations: superAdminProcedure
    .input(
      z.object({
        userId: z.string().min(1),
        memberships: z.array(
          z.object({
            organizationId: z.string().min(1),
            role: z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { data: existing, error: fetchError } = await ctx.supabase
        .from("organization_members")
        .select("id, workspaceId, role")
        .eq("userId", input.userId);

      if (fetchError) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: fetchError.message,
        });
      }

      const existingMap = new Map(
        (existing ?? []).map((m) => [m.workspaceId as string, m]),
      );
      const desiredIds = new Set(input.memberships.map((m) => m.organizationId));

      const toDeleteIds = (existing ?? [])
        .filter((m) => !desiredIds.has(m.workspaceId as string))
        .map((m) => m.id as string);

      if (toDeleteIds.length > 0) {
        const { error: delError } = await ctx.supabase
          .from("organization_members")
          .delete()
          .in("id", toDeleteIds);
        if (delError) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: delError.message,
          });
        }
      }

      for (const m of input.memberships) {
        const current = existingMap.get(m.organizationId);
        if (current) {
          if (current.role !== m.role) {
            const { error: updError } = await ctx.supabase
              .from("organization_members")
              .update({ role: m.role })
              .eq("id", current.id);
            if (updError) {
              throw new TRPCError({
                code: "INTERNAL_SERVER_ERROR",
                message: updError.message,
              });
            }
          }
        } else {
          const { error: insError } = await ctx.supabase
            .from("organization_members")
            .insert({
              id: nanoid(),
              workspaceId: m.organizationId,
              userId: input.userId,
              role: m.role,
              joinedAt: new Date().toISOString(),
            });
          if (insError) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: insError.message,
            });
          }
        }
      }

      return { success: true };
    }),

  resetPasswordAndSendWelcome: superAdminProcedure
    .input(
      z.object({
        userId: z.string(),
        newPassword: z.string().min(8).max(128).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { data: profile } = await ctx.supabase
        .from("profiles")
        .select("id, email, name, organization")
        .eq("id", input.userId)
        .single();

      if (!profile) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      }

      const { data: membership } = await ctx.supabase
        .from("organization_members")
        .select("workspace:organizations(name)")
        .eq("userId", input.userId)
        .limit(1)
        .maybeSingle();

      const orgName =
        (membership?.workspace as unknown as { name?: string } | null)?.name ||
        (profile.organization as string | null) ||
        "Your Organization";

      const temporaryPassword = input.newPassword?.trim() || generateTemporaryPassword();

      const { error } = await ctx.supabase.auth.admin.updateUserById(input.userId, {
        password: temporaryPassword,
      });

      if (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: error.message,
        });
      }

      const emailResult = await sendOrgAccountWelcomeEmail({
        to: profile.email as string,
        name: (profile.name as string | null) || (profile.email as string),
        organizationName: orgName,
        loginUrl: resolveAppLoginUrl(),
        temporaryPassword,
      });

      return {
        email: profile.email as string,
        organizationName: orgName,
        temporaryPassword,
        emailResult,
      };
    }),

  deleteAccount: superAdminProcedure
    .input(z.object({ userId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      if (input.userId === ctx.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You cannot delete your own Super Admin account.",
        });
      }

      if (await isSuperAdminUser(ctx.supabase, input.userId)) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Cannot delete a Super Admin account.",
        });
      }

      const { error } = await ctx.supabase.auth.admin.deleteUser(input.userId);
      if (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: error.message,
        });
      }

      return { success: true };
    }),
});
