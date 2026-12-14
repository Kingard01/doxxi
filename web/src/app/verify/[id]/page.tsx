import type { Metadata } from "next";
import { Suspense } from "react";
import QRCode from "qrcode";
import { VerdictView } from "@/components/verdict-view";
import { env } from "@/lib/server/config";
import { verifyStatement } from "@/lib/server/statements";

export const metadata: Metadata = { title: "Statement check" };

async function Verdict({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id)) {
    return <VerdictView v={{ status: "not_found", account: id, checks: [], document: null, storedHash: null, computedHash: null, onchain: null, txSignature: null }} />;
  }
  const v = await verifyStatement(id);
  const qr = v.document
    ? await QRCode.toDataURL(`${env.publicBaseUrl}/verify/${id}`, { margin: 1, width: 200, color: { dark: "#0f1f18", light: "#f9fbf7" } }).catch(() => null)
    : null;
  return <VerdictView v={v} qr={qr} />;
}

export default function VerifyStatementPage({ params }: PageProps<"/verify/[id]">) {
  return (
    <div className="mx-auto max-w-7xl px-5 pb-24 pt-10">
      <Suspense
        fallback={
          <div className="flex items-center gap-3 py-24 text-ink-2">
            <span className="spinner" aria-hidden /> Checking the statement against Solana…
          </div>
        }
      >
        <Verdict params={params} />
      </Suspense>
    </div>
  );
}
