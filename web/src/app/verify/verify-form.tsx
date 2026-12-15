"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Notice } from "@/components/ui";
import { readJson } from "@/lib/read-json";

/** Paste a link/account, or upload a statement JSON to check it against the chain. */
export function VerifyForm() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const m = value.trim().match(/([1-9A-HJ-NP-Za-km-z]{32,44})\/?$/);
    if (!m) return setError("Paste the statement link or its account address.");
    router.push(`/verify/${m[1]}`);
  }

  async function upload(file: File) {
    setError(null);
    setBusy(true);
    try {
      const document = JSON.parse(await file.text());
      const res = await fetch("/api/v1/statements/verify-document", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ document }),
      });
      const json = await readJson(res);
      if (!res.ok) throw new Error(json.error ?? "That file isn't a Doxxi statement.");
      sessionStorage.setItem("doxxi:uploaded-verdict", JSON.stringify(json));
      router.push(`/verify/uploaded`);
    } catch (e) {
      setError(e instanceof SyntaxError ? "That file isn't valid JSON." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 md:grid-cols-2">
      <form onSubmit={submit} className="card p-6">
        <h2 className="type-wide text-xl">Paste a link</h2>
        <p className="mt-1 text-sm text-ink-2">The link under the QR code, or the statement&apos;s account address.</p>
        <input
          className="field type-mono mt-5"
          placeholder="https://…/verify/7Xc…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          spellCheck={false}
          aria-label="Statement link or account"
        />
        <button className="btn btn-primary mt-4 w-full">Check statement</button>
      </form>
      <label
        className="card flex cursor-pointer flex-col justify-center border-2 border-dashed border-rule p-6 transition-colors hover:border-stamp"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) upload(f);
        }}
      >
        <h2 className="type-wide text-xl">Or upload the statement file</h2>
        <p className="mt-1 text-sm text-ink-2">
          Drop the statement JSON here. Doxxi hashes it and compares it with Solana, so you&apos;re not relying on Doxxi&apos;s copy.
        </p>
        <span className="btn btn-ghost mt-5 self-start">{busy ? "Checking…" : "Choose file"}</span>
        <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      {error && (
        <div className="md:col-span-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </div>
  );
}
