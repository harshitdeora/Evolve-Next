"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActiveRun } from "@/lib/runs";

export default function DashboardIndex() {
  const { activeId, loading } = useActiveRun();
  const router = useRouter();
  useEffect(() => {
    if (activeId) router.replace(`/dashboard/${encodeURIComponent(activeId)}`);
  }, [activeId, router]);
  if (loading || activeId) return <p>Opening command center…</p>;
  return <p>No run selected. <Link href="/connect">Start an evolution run</Link>.</p>;
}
