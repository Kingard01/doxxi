"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { VerdictView } from "@/components/verdict-view";
import type { Verdict } from "@/lib/server/statements";

const KEY = "doxxi:uploaded-verdict";
const read = () => (typeof window === "undefined" ? null : sessionStorage.getItem(KEY));

export default function UploadedVerdictPage() {
  const raw = useSyncExternalStore(() => () => {}, read, () => null);
  const v = raw ? (JSON.parse(raw) as Verdict) : null;
  return (
    <div className="mx-auto max-w-6xl px-5 pb-24 pt-12">
      {v ? (
        <VerdictView v={v} uploaded />
      ) : (
        <p className="text-ink-2">
          Nothing to show. <Link className="underline" href="/verify">Upload a statement file</Link> to check it.
        </p>
      )}
    </div>
  );
}
