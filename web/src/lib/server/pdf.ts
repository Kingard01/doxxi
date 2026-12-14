import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import QRCode from "qrcode";
import { formatMoneyAscii } from "@/lib/currencies";
import { chainName } from "@/lib/chains";
import { CATEGORIES } from "@/lib/types";
import { env } from "./config";
import type { Verdict } from "./statements";

// Same palette as the web app (security paper, ink green, violet stamp).
const INK = rgb(0.071, 0.149, 0.114);
const MUTED = rgb(0.29, 0.369, 0.329);
const LINE = rgb(0.788, 0.839, 0.8);
const PAPER = rgb(0.973, 0.98, 0.961);
const BLUE = rgb(0.353, 0.184, 0.851); // stamp violet: payer confirmed, links
const GREEN = rgb(0.122, 0.431, 0.361); // teal: known payer
const AMBER = rgb(0.75, 0.45, 0.05);
const RED = rgb(0.75, 0.15, 0.12);

/** Standard PDF fonts are WinAnsi-only: drop anything outside printable ASCII. */
const ascii = (s: string) => s.replace(/[^\x20-\x7E]/g, "?");
const short = (a: string, n = 4) => (a.length > n * 2 + 2 ? `${a.slice(0, n)}..${a.slice(-n)}` : a);
const date = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
const TRUST: Record<string, string> = { payer_confirmed: "Payer confirmed", known_payer: "Known payer", self_declared: "Self-declared" };

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = ascii(text).split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > width && cur) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export async function renderStatementPdf(v: Verdict): Promise<Uint8Array> {
  const doc = v.document!;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Doxxi income statement ${doc.account}`);
  pdf.setAuthor("Doxxi");
  pdf.setSubject(`Income statement for ${doc.subject?.address ?? doc.earner}`);
  const sans = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serif = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);

  const W = 595.28;
  const H = 841.89;
  const M = 44;
  const verifyUrl = `${env.publicBaseUrl}/verify/${doc.account}`;
  const qr = await pdf.embedPng(await QRCode.toBuffer(verifyUrl, { type: "png", margin: 1, width: 300, color: { dark: "#141416", light: "#FBF9F2" } }));

  const stamp =
    v.status === "valid"
      ? { text: doc.dataSource === "demo" ? "ANCHORED - DEMO DATA" : "VERIFIED ON SOLANA", color: doc.dataSource === "demo" ? AMBER : BLUE }
      : v.status === "demo"
        ? { text: "DEMO - NOT ANCHORED", color: AMBER }
        : v.status === "revoked"
          ? { text: "REVOKED", color: RED }
          : v.status === "tampered"
            ? { text: "DOES NOT MATCH CHAIN", color: RED }
            : { text: "NOT YET ANCHORED", color: AMBER };

  const newPage = () => {
    const p = pdf.addPage([W, H]);
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
    return p;
  };
  const text = (p: PDFPage, s: string, x: number, y: number, size = 9, font = sans, color = INK) =>
    p.drawText(ascii(s), { x, y, size, font, color });
  const right = (p: PDFPage, s: string, xr: number, y: number, size = 9, font = sans, color = INK) =>
    text(p, s, xr - font.widthOfTextAtSize(ascii(s), size), y, size, font, color);
  const rule = (p: PDFPage, y: number, x1 = M, x2 = W - M) =>
    p.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.6, color: LINE });

  // ---------- page 1 header
  let page = newPage();
  page.drawRectangle({ x: 0, y: H - 6, width: W, height: 6, color: BLUE });
  text(page, "doxxi", M, H - 58, 30, serif);
  page.drawCircle({ x: M + serif.widthOfTextAtSize("doxxi", 30) + 5, y: H - 57, size: 3.2, color: BLUE });
  text(page, "INCOME STATEMENT", M, H - 76, 8, bold, MUTED);
  // stamp
  const sw = bold.widthOfTextAtSize(stamp.text, 9) + 20;
  page.drawRectangle({ x: W - M - sw, y: H - 70, width: sw, height: 22, borderColor: stamp.color, borderWidth: 1.4, color: PAPER });
  text(page, stamp.text, W - M - sw + 10, H - 62.5, 9, bold, stamp.color);

  let y = H - 108;
  const field = (label: string, value: string, x: number, yy: number, w = 240) => {
    text(page, label.toUpperCase(), x, yy, 6.5, bold, MUTED);
    text(page, value, x, yy - 12, 9, mono);
    void w;
  };
  field(doc.subject ? `Income wallet (${chainName(doc.subject.chain)})` : "Earner wallet", doc.subject?.address ?? doc.earner, M, y);
  field("Period", `${date(doc.period.start)}  to  ${date(doc.period.end)}`, M + 330, y);
  y -= 32;
  if (doc.subject) {
    // EVM income wallet: the Solana wallet that signed the statement gets its own row.
    field("Signed by (Solana wallet)", doc.earner, M, y);
    y -= 32;
  }
  field("Statement account", doc.account, M, y);
  field("Currency", doc.currency, M + 330, y);
  y -= 32;
  field("Network", `Solana ${doc.cluster}`, M, y);
  field("Generated", new Date(doc.generatedAt * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC", M + 330, y);
  y -= 26;
  rule(page, y);

  // ---------- totals
  y -= 34;
  text(page, "TOTAL INCOME", M, y + 14, 7, bold, MUTED);
  text(page, formatMoneyAscii(Number(doc.totals.total), doc.currency), M, y - 12, 26, serif);
  const stat = (label: string, value: string, x: number) => {
    text(page, label.toUpperCase(), x, y + 14, 7, bold, MUTED);
    text(page, value, x, y - 4, 12, bold);
  };
  stat("Monthly average", formatMoneyAscii(Number(doc.totals.monthlyAverage), doc.currency), M + 270);
  stat("Payments", String(doc.totals.lineCount), M + 410);
  stat("Payers", String(doc.totals.payerCount), M + 470);
  y -= 40;

  // trust bar
  const total = Number(doc.totals.total) || 1;
  const parts = [
    { k: "payer_confirmed", c: BLUE },
    { k: "known_payer", c: GREEN },
    { k: "self_declared", c: rgb(0.7, 0.68, 0.62) },
  ] as const;
  let bx = M;
  const bw = W - 2 * M;
  for (const pt of parts) {
    const w = (Number(doc.totals.byTrust[pt.k]) / total) * bw;
    if (w > 0) page.drawRectangle({ x: bx, y, width: w, height: 7, color: pt.c });
    bx += w;
  }
  y -= 14;
  let lx = M;
  for (const pt of parts) {
    page.drawRectangle({ x: lx, y: y - 1, width: 7, height: 7, color: pt.c });
    const label = `${TRUST[pt.k]}  ${formatMoneyAscii(Number(doc.totals.byTrust[pt.k]), doc.currency)}`;
    text(page, label, lx + 11, y, 7.5);
    lx += sans.widthOfTextAtSize(label, 7.5) + 30;
  }
  y -= 24;
  rule(page, y);

  // ---------- monthly table
  y -= 18;
  text(page, "BY MONTH", M, y, 7, bold, MUTED);
  y -= 6;
  const colW = (W - 2 * M) / 3;
  doc.totals.months.forEach((m, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = M + col * colW;
    const yy = y - 14 - row * 16;
    text(page, m.month, x, yy, 8.5, mono, MUTED);
    right(page, formatMoneyAscii(Number(m.total), doc.currency), x + colW - 18, yy, 8.5, mono);
  });
  y -= 14 + Math.ceil(doc.totals.months.length / 3) * 16;
  rule(page, y);

  // ---------- line items
  const cols = { date: M, payer: M + 64, token: M + 200, value: M + 380, trust: M + 392, grade: W - M };
  const header = (p: PDFPage, yy: number) => {
    text(p, "DATE", cols.date, yy, 6.5, bold, MUTED);
    text(p, "PAYER", cols.payer, yy, 6.5, bold, MUTED);
    text(p, "RECEIVED", cols.token, yy, 6.5, bold, MUTED);
    right(p, `VALUE (${doc.currency})`, cols.value, yy, 6.5, bold, MUTED);
    text(p, "TRUST", cols.trust, yy, 6.5, bold, MUTED);
    right(p, "PRICE", cols.grade, yy, 6.5, bold, MUTED);
  };
  y -= 18;
  text(page, "PAYMENTS", M, y, 7, bold, MUTED);
  y -= 16;
  header(page, y);
  y -= 6;
  rule(page, y);

  const footerSpace = 150;
  for (const l of doc.lines) {
    if (y < footerSpace) {
      page = newPage();
      y = H - 56;
      text(page, `doxxi  |  ${doc.account}  (continued)`, M, y + 14, 7, sans, MUTED);
      header(page, y - 6);
      y -= 12;
      rule(page, y);
    }
    y -= 14;
    const cat = CATEGORIES.find((c) => c.id === l.category)?.label ?? l.category;
    text(page, date(l.timestamp), cols.date, y, 8, mono);
    text(page, l.payerLabel ? `${l.payerLabel.slice(0, 22)}` : short(l.payer, 5), cols.payer, y, 8, l.payerLabel ? sans : mono);
    text(page, `${Number(l.amount).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${l.symbol}`.slice(0, 34), cols.token, y, 8, mono);
    right(page, Number(l.value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cols.value, y, 8, mono);
    text(page, `${TRUST[l.trust]} - ${cat}`.slice(0, 32), cols.trust, y, 7, sans, l.trust === "payer_confirmed" ? BLUE : l.trust === "known_payer" ? GREEN : MUTED);
    right(page, l.grade, cols.grade, y, 8, bold);
    y -= 4;
    rule(page, y);
  }

  // ---------- footer on last page: QR + hash + methodology
  const fy = 40;
  page.drawImage(qr, { x: W - M - 92, y: fy, width: 92, height: 92 });
  text(page, "VERIFY THIS STATEMENT", M, fy + 82, 7, bold, MUTED);
  text(page, verifyUrl, M, fy + 70, 7.5, mono, BLUE);
  text(page, "SHA-256 OF STATEMENT DOCUMENT (ANCHORED ONCHAIN)", M, fy + 54, 6.5, bold, MUTED);
  text(page, v.computedHash ?? "", M, fy + 43, 7, mono);
  const meth = wrap(
    "Price grades: A = CoinGecko listed-coin price at receipt; B/C/D = CoinGecko onchain DEX pool price (pool liquidity >= $50k / $5k-50k / < $5k). " +
      "Trust: payer confirmed = the paying wallet signed an onchain confirmation; known payer = recognised treasury or multisig; self-declared = everything else. " +
      "Excluded: own wallets, swaps, NFTs, dust, possible round-trips.",
    sans,
    6.3,
    W - 2 * M - 110,
  );
  meth.forEach((ln, i) => text(page, ln, M, fy + 28 - i * 8, 6.3, sans, MUTED));

  // page numbers
  const pages = pdf.getPages();
  pages.forEach((p, i) => right(p, `${i + 1} / ${pages.length}`, W - M, 18, 7, sans, MUTED));
  return pdf.save();
}
