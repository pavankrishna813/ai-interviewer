"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useSuperAdmin } from "@/hooks/use-super-admin";
import { Loader2, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";

type RangeOption = "all" | "today" | "7d" | "30d";

interface TokenStats {
  totals: {
    trackedSessions: number;
    totalSessions: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    avgTokensPerSession: number;
    estCostInr: number;
  };
  byOrganization: Array<{
    id: string;
    name: string;
    sessions: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costInr: number;
  }>;
  byInterview: Array<{
    id: string;
    title: string;
    orgName: string;
    sessions: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costInr: number;
  }>;
  bySession: Array<{
    id: string;
    candidateName: string;
    candidateEmail: string;
    interviewTitle: string;
    orgName: string;
    durationSeconds: number | null;
    createdAt: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costInr: number;
  }>;
}

const RANGES: Array<{ value: RangeOption; label: string }> = [
  { value: "all", label: "All Time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
];

export default function AdminTokenUsagePage() {
  const { isSuperAdmin, isLoading: authLoading } = useSuperAdmin();
  const [range, setRange] = useState<RangeOption>("all");
  const [data, setData] = useState<TokenStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !isSuperAdmin) return;
    setLoading(true);
    fetch(`/api/admin/token-usage?range=${range}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return res.json() as Promise<TokenStats>;
      })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [authLoading, isSuperAdmin, range]);

  if (authLoading || (isSuperAdmin && loading && !data)) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-2 text-muted-foreground">
        <ShieldAlert className="h-8 w-8 text-destructive" />
        <p className="text-sm font-medium">Super Admin access required.</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 text-sm text-destructive">
        {error || "Failed to load token usage."}
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI Token Usage</h1>
          <p className="text-sm text-muted-foreground">
            Exact AI tokens tracked across {data.totals.trackedSessions} of {data.totals.totalSessions} sessions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {RANGES.map((r) => (
            <Button
              key={r.value}
              size="sm"
              variant={range === r.value ? "default" : "outline"}
              onClick={() => setRange(r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Tokens</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totals.totalTokens.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Input Tokens</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totals.inputTokens.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Output Tokens</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totals.outputTokens.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Avg Tokens / Session</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.totals.avgTokensPerSession.toLocaleString()}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Cost (INR)</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">₹{data.totals.estCostInr.toFixed(2)}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">By Organization</CardTitle>
        </CardHeader>
        <CardContent>
          {data.byOrganization.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tracked token usage yet. New sessions will appear here automatically.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Organization</th>
                    <th className="py-2 pr-4 font-medium">Sessions</th>
                    <th className="py-2 pr-4 font-medium">Input Tokens</th>
                    <th className="py-2 pr-4 font-medium">Output Tokens</th>
                    <th className="py-2 pr-4 font-medium">Total Tokens</th>
                    <th className="py-2 font-medium">Cost (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byOrganization.map((org) => (
                    <tr key={org.id} className="border-b last:border-0">
                      <td className="py-2 pr-4 font-medium">{org.name}</td>
                      <td className="py-2 pr-4">{org.sessions}</td>
                      <td className="py-2 pr-4">{org.inputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4">{org.outputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4 font-semibold">{org.totalTokens.toLocaleString()}</td>
                      <td className="py-2">₹{org.costInr.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">By Interview</CardTitle>
        </CardHeader>
        <CardContent>
          {data.byInterview.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tracked token usage yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Interview</th>
                    <th className="py-2 pr-4 font-medium">Organization</th>
                    <th className="py-2 pr-4 font-medium">Sessions</th>
                    <th className="py-2 pr-4 font-medium">Input Tokens</th>
                    <th className="py-2 pr-4 font-medium">Output Tokens</th>
                    <th className="py-2 pr-4 font-medium">Total Tokens</th>
                    <th className="py-2 font-medium">Cost (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byInterview.map((iv) => (
                    <tr key={iv.id} className="border-b last:border-0">
                      <td className="py-2 pr-4 font-medium">{iv.title}</td>
                      <td className="py-2 pr-4 text-muted-foreground">{iv.orgName}</td>
                      <td className="py-2 pr-4">{iv.sessions}</td>
                      <td className="py-2 pr-4">{iv.inputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4">{iv.outputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4 font-semibold">{iv.totalTokens.toLocaleString()}</td>
                      <td className="py-2">₹{iv.costInr.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">By Candidate / Session</CardTitle>
        </CardHeader>
        <CardContent>
          {data.bySession.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tracked sessions yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">Candidate</th>
                    <th className="py-2 pr-4 font-medium">Interview</th>
                    <th className="py-2 pr-4 font-medium">Duration</th>
                    <th className="py-2 pr-4 font-medium">Input</th>
                    <th className="py-2 pr-4 font-medium">Output</th>
                    <th className="py-2 pr-4 font-medium">Total</th>
                    <th className="py-2 font-medium">Cost (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.bySession.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="py-2 pr-4">
                        <div className="font-medium">{s.candidateName}</div>
                        <div className="text-xs text-muted-foreground">{s.candidateEmail}</div>
                      </td>
                      <td className="py-2 pr-4">
                        <div>{s.interviewTitle}</div>
                        <div className="text-xs text-muted-foreground">{s.orgName}</div>
                      </td>
                      <td className="py-2 pr-4">{s.durationSeconds ? `${Math.round(s.durationSeconds / 60)}m` : "—"}</td>
                      <td className="py-2 pr-4">{s.inputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4">{s.outputTokens.toLocaleString()}</td>
                      <td className="py-2 pr-4 font-semibold">{s.totalTokens.toLocaleString()}</td>
                      <td className="py-2">₹{s.costInr.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
