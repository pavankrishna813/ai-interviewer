"use client";

import { useState, useMemo } from "react";
import { trpc } from "@/lib/trpc/client";
import { useSuperAdmin } from "@/hooks/use-super-admin";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Building2,
  Copy,
  KeyRound,
  Loader2,
  MailWarning,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";

type CredentialsSummary = {
  email: string;
  organizationName: string;
  temporaryPassword: string;
  emailSent: boolean;
  emailReason?: string;
};

export default function UserManagementPage() {
  const { toast } = useToast();
  const { isSuperAdmin, isLoading: adminLoading } = useSuperAdmin();
  const utils = trpc.useUtils();

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [orgMode, setOrgMode] = useState<"new" | "existing">("new");
  const [organizationName, setOrganizationName] = useState("");
  const [existingOrganizationId, setExistingOrganizationId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [memberRole, setMemberRole] = useState<"OWNER" | "ADMIN" | "MEMBER" | "VIEWER">("OWNER");
  const [credentialsModal, setCredentialsModal] = useState<CredentialsSummary | null>(null);
  const [editingUser, setEditingUser] = useState<{
    id: string;
    name: string | null;
    email: string;
  } | null>(null);
  const [editMemberships, setEditMemberships] = useState<
    Record<string, "OWNER" | "ADMIN" | "MEMBER" | "VIEWER">
  >({});

  const listQuery = trpc.userManagement.list.useQuery(undefined, {
    enabled: isSuperAdmin,
  });

  const createMutation = trpc.userManagement.createOrgAccount.useMutation({
    onSuccess: (res) => {
      utils.userManagement.list.invalidate();
      utils.organization.list.invalidate();
      setCreateOpen(false);
      setName("");
      setEmail("");
      setPassword("");
      setOrganizationName("");
      setExistingOrganizationId("");
      setOrgMode("new");
      setMemberRole("OWNER");
      setCredentialsModal({
        email: res.user.email,
        organizationName: res.organization.name,
        temporaryPassword: res.temporaryPassword,
        emailSent: res.emailResult.sent,
        emailReason: res.emailResult.reason,
      });
      toast({
        title: "Organization account created",
        description: res.emailResult.sent
          ? `Welcome email sent to ${res.user.email}.`
          : "Account created. Copy credentials to share with the user.",
      });
    },
    onError: (err) => {
      toast({
        title: "Failed to create account",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const resetPasswordMutation =
    trpc.userManagement.resetPasswordAndSendWelcome.useMutation({
      onSuccess: (res) => {
        setCredentialsModal({
          email: res.email,
          organizationName: res.organizationName,
          temporaryPassword: res.temporaryPassword,
          emailSent: res.emailResult.sent,
          emailReason: res.emailResult.reason,
        });
        toast({
          title: "Temporary password updated",
          description: res.emailResult.sent
            ? `Email sent to ${res.email}.`
            : "New password generated. Copy credentials from the dialog.",
        });
      },
      onError: (err) => {
        toast({
          title: "Error",
          description: err.message,
          variant: "destructive",
        });
      },
    });

  const deleteMutation = trpc.userManagement.deleteAccount.useMutation({
    onSuccess: () => {
      utils.userManagement.list.invalidate();
      utils.organization.list.invalidate();
      toast({ title: "Account deleted" });
    },
    onError: (err) => {
      toast({
        title: "Error",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const updateOrgsMutation =
    trpc.userManagement.updateUserOrganizations.useMutation({
      onSuccess: () => {
        utils.userManagement.list.invalidate();
        utils.organization.list.invalidate();
        setEditingUser(null);
        toast({ title: "Organizations updated" });
      },
      onError: (err) => {
        toast({
          title: "Error",
          description: err.message,
          variant: "destructive",
        });
      },
    });

  const filteredUsers = useMemo(() => {
    const users = listQuery.data?.users ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.name ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.organizations.some((o) =>
          o.organizationName.toLowerCase().includes(q),
        ),
    );
  }, [listQuery.data?.users, search]);

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: `${label} copied` });
    } catch {
      toast({
        title: "Copy failed",
        description: "Please copy it manually.",
        variant: "destructive",
      });
    }
  };

  if (adminLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="mx-auto max-w-lg py-16">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" />
              <CardTitle>Access Restricted</CardTitle>
            </div>
            <CardDescription>
              Only the Super Admin can access User Management and create organization accounts.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const organizations = listQuery.data?.organizations ?? [];
  const smtpConfigured = listQuery.data?.smtpConfigured ?? false;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      name,
      email,
      password: password.trim() || undefined,
      organizationMode: orgMode,
      organizationName: orgMode === "new" ? organizationName : undefined,
      existingOrganizationId:
        orgMode === "existing" ? existingOrganizationId : undefined,
      memberRole,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">User Management</h1>
          <p className="text-muted-foreground">
            Create isolated organization accounts and manage platform access.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)} className="gap-2">
          <UserPlus className="h-4 w-4" />
          Create Organization Account
        </Button>
      </div>

      {!smtpConfigured && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Registration emails are currently paused</p>
            <p className="text-xs opacity-90">
              SMTP credentials are not configured yet, so accounts are created without sending emails. Once you add{" "}
              <code className="rounded bg-black/5 px-1 py-0.5 dark:bg-white/10">SMTP_HOST</code>,{" "}
              <code className="rounded bg-black/5 px-1 py-0.5 dark:bg-white/10">SMTP_USER</code>, and{" "}
              <code className="rounded bg-black/5 px-1 py-0.5 dark:bg-white/10">SMTP_PASS</code>, welcome emails will send automatically from AI Interview.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Organizations</CardDescription>
            <CardTitle className="text-2xl">{organizations.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Accounts</CardDescription>
            <CardTitle className="text-2xl">
              {listQuery.data?.users.length ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Accounts &amp; Organizations</CardTitle>
            <CardDescription>
              Each organization account can only access its own organization&apos;s interviews, sessions, and data.
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, or org..."
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent>
          {listQuery.isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No accounts found.
            </div>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Account Type</TableHead>
                    <TableHead>Organization(s)</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((u) => {
                    const isAdminRow = u.role === "ADMIN";
                    return (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="font-medium">
                            {u.name || "Unnamed User"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {u.email}
                          </div>
                        </TableCell>
                        <TableCell>
                          {isAdminRow ? (
                            <Badge className="gap-1 bg-primary/10 text-primary hover:bg-primary/15 border-primary/20" variant="outline">
                              <ShieldCheck className="h-3 w-3" />
                              Super Admin
                            </Badge>
                          ) : (
                            <Badge variant="secondary">Organization Account</Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          {u.organizations.length === 0 ? (
                            <span className="text-xs text-muted-foreground">
                              {isAdminRow ? "All Organizations" : "None assigned"}
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {u.organizations.map((org) => (
                                <Badge
                                  key={`${u.id}-${org.organizationId}`}
                                  variant="outline"
                                  className="gap-1 font-normal"
                                >
                                  <Building2 className="h-3 w-3 text-muted-foreground" />
                                  {org.organizationName}
                                  <span className="text-[10px] text-muted-foreground">
                                    ({org.role})
                                  </span>
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-right">
                          {!isAdminRow && (
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5"
                                onClick={() => {
                                  const map: Record<
                                    string,
                                    "OWNER" | "ADMIN" | "MEMBER" | "VIEWER"
                                  > = {};
                                  for (const org of u.organizations) {
                                    map[org.organizationId] = org.role as
                                      | "OWNER"
                                      | "ADMIN"
                                      | "MEMBER"
                                      | "VIEWER";
                                  }
                                  setEditMemberships(map);
                                  setEditingUser({
                                    id: u.id,
                                    name: u.name,
                                    email: u.email,
                                  });
                                }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit Orgs
                              </Button>

                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8 gap-1.5"
                                disabled={resetPasswordMutation.isPending}
                                onClick={() =>
                                  resetPasswordMutation.mutate({ userId: u.id })
                                }
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                Reset Password
                              </Button>

                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader>
                                    <AlertDialogTitle>
                                      Delete Organization Account?
                                    </AlertDialogTitle>
                                    <AlertDialogDescription>
                                      This will permanently remove{" "}
                                      <strong>{u.email}</strong> and revoke their login access.
                                    </AlertDialogDescription>
                                  </AlertDialogHeader>
                                  <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction
                                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                      onClick={() =>
                                        deleteMutation.mutate({ userId: u.id })
                                      }
                                    >
                                      Delete Account
                                    </AlertDialogAction>
                                  </AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Organization Account Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleCreateSubmit}>
            <DialogHeader>
              <DialogTitle>Create Organization Account</DialogTitle>
              <DialogDescription>
                Register an isolated organization login. Organization accounts cannot manage API keys or view other organizations.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Organization Assignment</Label>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={orgMode === "new" ? "default" : "outline"}
                    onClick={() => setOrgMode("new")}
                    className="gap-1.5"
                  >
                    <Plus className="h-4 w-4" />
                    New Organization
                  </Button>
                  <Button
                    type="button"
                    variant={orgMode === "existing" ? "default" : "outline"}
                    onClick={() => setOrgMode("existing")}
                    disabled={organizations.length === 0}
                    className="gap-1.5"
                  >
                    <Building2 className="h-4 w-4" />
                    Existing Organization
                  </Button>
                </div>
              </div>

              {orgMode === "new" ? (
                <div className="space-y-2">
                  <Label htmlFor="um-org-name">Organization Name</Label>
                  <Input
                    id="um-org-name"
                    required
                    value={organizationName}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    placeholder="e.g. Acme Corp"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Select Organization</Label>
                  <Select
                    value={existingOrganizationId}
                    onValueChange={setExistingOrganizationId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose an organization" />
                    </SelectTrigger>
                    <SelectContent>
                      {organizations.map((org) => (
                        <SelectItem key={org.id} value={org.id}>
                          {org.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="um-name">Full Name</Label>
                  <Input
                    id="um-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jane Doe"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Organization Role</Label>
                  <Select
                    value={memberRole}
                    onValueChange={(v) =>
                      setMemberRole(v as "OWNER" | "ADMIN" | "MEMBER" | "VIEWER")
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OWNER">Owner</SelectItem>
                      <SelectItem value="ADMIN">Admin</SelectItem>
                      <SelectItem value="MEMBER">Member</SelectItem>
                      <SelectItem value="VIEWER">Viewer</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="um-email">Email</Label>
                <Input
                  id="um-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@company.com"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="um-password">
                  Password{" "}
                  <span className="font-normal text-muted-foreground">
                    (leave blank to auto-generate)
                  </span>
                </Label>
                <Input
                  id="um-password"
                  type="text"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters or auto-generated"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Create Account
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Generated Credentials Dialog */}
      <Dialog
        open={!!credentialsModal}
        onOpenChange={(open) => !open && setCredentialsModal(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Organization Account Credentials</DialogTitle>
            <DialogDescription>
              {credentialsModal?.emailSent
                ? `Welcome email was sent to ${credentialsModal.email}.`
                : "Email sending is currently skipped (SMTP not configured). Share these login details directly with the user."}
            </DialogDescription>
          </DialogHeader>

          {credentialsModal && (
            <div className="space-y-3 rounded-lg border bg-muted/40 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Organization:</span>
                <span className="font-medium">
                  {credentialsModal.organizationName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Email:</span>
                <div className="flex items-center gap-1.5">
                  <code className="rounded bg-background px-2 py-0.5 text-xs border">
                    {credentialsModal.email}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => copyText(credentialsModal.email, "Email")}
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Temporary Password:</span>
                <div className="flex items-center gap-1.5">
                  <code className="rounded bg-background px-2 py-0.5 text-xs border">
                    {credentialsModal.temporaryPassword}
                  </code>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() =>
                      copyText(
                        credentialsModal.temporaryPassword,
                        "Temporary password",
                      )
                    }
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button onClick={() => setCredentialsModal(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Organizations</DialogTitle>
            <DialogDescription>
              Manage organization memberships and roles for{" "}
              <strong>{editingUser?.name || editingUser?.email}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[340px] space-y-2 overflow-y-auto py-2">
            {(listQuery.data?.organizations ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No organizations available.
              </p>
            ) : (
              (listQuery.data?.organizations ?? []).map((org) => {
                const assignedRole = editMemberships[org.id];
                const isChecked = Boolean(assignedRole);
                return (
                  <div
                    key={org.id}
                    className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
                  >
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-input accent-primary"
                        checked={isChecked}
                        onChange={(e) => {
                          setEditMemberships((prev) => {
                            const next = { ...prev };
                            if (e.target.checked) {
                              next[org.id] = "MEMBER";
                            } else {
                              delete next[org.id];
                            }
                            return next;
                          });
                        }}
                      />
                      <Building2 className="h-4 w-4 text-muted-foreground" />
                      <span>{org.name}</span>
                    </label>

                    {isChecked && (
                      <Select
                        value={assignedRole}
                        onValueChange={(val) =>
                          setEditMemberships((prev) => ({
                            ...prev,
                            [org.id]: val as
                              | "OWNER"
                              | "ADMIN"
                              | "MEMBER"
                              | "VIEWER",
                          }))
                        }
                      >
                        <SelectTrigger className="h-8 w-28">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="OWNER">OWNER</SelectItem>
                          <SelectItem value="ADMIN">ADMIN</SelectItem>
                          <SelectItem value="MEMBER">MEMBER</SelectItem>
                          <SelectItem value="VIEWER">VIEWER</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditingUser(null)}
              disabled={updateOrgsMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              disabled={updateOrgsMutation.isPending}
              onClick={() => {
                if (!editingUser) return;
                updateOrgsMutation.mutate({
                  userId: editingUser.id,
                  memberships: Object.entries(editMemberships).map(
                    ([organizationId, role]) => ({
                      organizationId,
                      role,
                    }),
                  ),
                });
              }}
            >
              {updateOrgsMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
