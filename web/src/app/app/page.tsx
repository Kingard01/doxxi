import type { Metadata } from "next";
import { StatementBuilder } from "./statement-builder";

export const metadata: Metadata = { title: "Make an income statement" };

export default function AppPage() {
  return <StatementBuilder />;
}
