import type { Metadata } from "next";
import { ConfirmPayments } from "./confirm-payments";

export const metadata: Metadata = { title: "Confirm a payment" };

export default function ConfirmPage() {
  return (
    <div className="mx-auto max-w-7xl px-5 pb-24 pt-10">
      <span className="chip bg-stamp-soft text-stamp">For DAOs, companies and clients</span>
      <h1 className="type-display mt-4 text-[2.25rem] sm:text-[2.9rem]">Confirm what you paid someone</h1>
      <p className="mt-3 max-w-2xl text-ink-2">
        Paid a contributor, freelancer or bounty winner? One signature tells their landlord, bank or visa officer that the
        money was payment for work. It doesn&apos;t move any funds and takes about a minute.
      </p>
      <div className="mt-10">
        <ConfirmPayments />
      </div>
    </div>
  );
}
