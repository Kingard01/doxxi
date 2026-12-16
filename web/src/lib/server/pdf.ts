import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import QRCode from "qrcode";
import { getCurrency } from "@/lib/currencies";
import { chainName } from "@/lib/chains";
import { CATEGORIES } from "@/lib/types";
import { env } from "./config";
import type { Verdict } from "./statements";

/*
 * Statement PDF, set like a private-bank statement: Instrument Serif for display figures, Archivo (the site's
 * typeface) for text, IBM Plex Mono for keys and hashes. Restraint is the point: warm paper, hairline rules,
 * one ink colour (the brand's deep green), a brass accent, and a blind-embossed style seal.
 * Fonts are bundled in ./fonts (SIL OFL 1.1) and subset on embed.
 */

// ---------------------------------------------------------------- palette
const PAPER = rgb(0.984, 0.98, 0.965);
const INK = rgb(0.086, 0.094, 0.11);
const INK2 = rgb(0.37, 0.36, 0.335);
const INK3 = rgb(0.56, 0.54, 0.5);
const HAIR = rgb(0.86, 0.845, 0.81);
const GREEN = rgb(0.071, 0.149, 0.114); // brand ink green
const GREEN_SOFT = rgb(0.78, 0.82, 0.79);
const STONE = rgb(0.74, 0.72, 0.67);
const BRASS = rgb(0.62, 0.53, 0.33);
const AMBER = rgb(0.68, 0.42, 0.08);
const OXBLOOD = rgb(0.52, 0.1, 0.1);

const W = 595.28;
const H = 841.89;
const M = 58;
const CW = W - 2 * M;

// ---------------------------------------------------------------- fonts
const FONT_DIR = path.join(process.cwd(), "src/lib/server/fonts");
const FONT_FILES = {
  serif: "instrument-serif-latin-400-normal.ttf",
  serifItalic: "instrument-serif-latin-400-italic.ttf",
  light: "archivo-latin-300-normal.ttf",
  regular: "archivo-latin-400-normal.ttf",
  medium: "archivo-latin-500-normal.ttf",
  semibold: "archivo-latin-600-normal.ttf",
  mono: "ibm-plex-mono-latin-400-normal.ttf",
  monoMedium: "ibm-plex-mono-latin-500-normal.ttf",
} as const;
type FontKey = keyof typeof FONT_FILES;
let fontBytes: Record<FontKey, Uint8Array> | null = null;
const loadFontBytes = () =>
  (fontBytes ??= Object.fromEntries(
    Object.entries(FONT_FILES).map(([k, f]) => [k, new Uint8Array(readFileSync(path.join(FONT_DIR, f)))]),
  ) as unknown as Record<FontKey, Uint8Array>);

// ---------------------------------------------------------------- formatting
/** The bundled fonts cover Latin; keep user-supplied strings (token symbols, labels) to what they can draw. */
const safe = (s: string) => s.replace(/[^\x20-\x7E -ÿ–—‘’“”•]/g, "?");
const short = (a: string, n = 4) => (a.length > n * 2 + 2 ? `${a.slice(0, n)}...${a.slice(-n)}` : a);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const shortDate = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCDate()).padStart(2, "0")} ${MONTHS[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
};
const money = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (v: number) =>
  v >= 1e9 ? `${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${(v / 1e3).toFixed(0)}K` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toFixed(0);
const TRUST: Record<string, string> = { payer_confirmed: "Payer confirmed", known_payer: "Known payer", self_declared: "Self-declared" };
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = safe(text).split(/\s+/);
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

// ---------------------------------------------------------------- renderer
export async function renderStatementPdf(v: Verdict): Promise<Uint8Array> {
  const doc = v.document!;
  const cur = getCurrency(doc.currency);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const isReport = doc.kind === "report";
  pdf.setTitle(`Doxxi ${isReport ? "wallet income report" : "income statement"} ${doc.account}`);
  pdf.setAuthor("Doxxi");
  pdf.setSubject(`${isReport ? "Third-party wallet income report" : "Verified income statement"} for ${doc.subject?.address ?? doc.earner}`);
  pdf.setCreator("Doxxi");

  const bytes = loadFontBytes();
  const F = {} as Record<FontKey, PDFFont>;
  for (const k of Object.keys(FONT_FILES) as FontKey[]) F[k] = await pdf.embedFont(bytes[k], { subset: true });

  const verifyUrl = `${env.publicBaseUrl}/verify/${doc.account}`;
  const qr = await pdf.embedPng(
    await QRCode.toBuffer(verifyUrl, { type: "png", margin: 0, width: 360, errorCorrectionLevel: "M", color: { dark: "#12261D", light: "#FBFAF6" } }),
  );

  const demo = doc.dataSource === "demo";
  const state =
    v.status === "report"
      ? demo
        ? { word: "Specimen", ring: "DEMONSTRATION DATA  •  THIRD-PARTY REPORT  •  ", color: AMBER, watermark: "Specimen", note: "Demonstration data. Not a real wallet history." }
        : { word: "Report", ring: "THIRD-PARTY REPORT  •  NOT ATTESTED BY THE WALLET OWNER  •  ", color: INK2, watermark: null, note: "Third-party report. Not proof of wallet ownership." }
      : v.status === "valid"
      ? demo
        ? { word: "Specimen", ring: "DEMONSTRATION DATA  •  ANCHORED ON SOLANA  •  ", color: AMBER, watermark: "Specimen", note: "Anchored on Solana, built from demonstration data." }
        : { word: "Verified", ring: `ANCHORED ON SOLANA ${doc.cluster.toUpperCase()}  •  DOXXI REGISTRY  •  `, color: GREEN, watermark: null, note: null }
      : v.status === "demo"
        ? { word: "Specimen", ring: "DEMONSTRATION DATA  •  NOT ANCHORED  •  ", color: AMBER, watermark: "Specimen", note: "Demonstration data. Not anchored on Solana." }
        : v.status === "revoked"
          ? { word: "Revoked", ring: "REVOKED BY THE EARNER  •  NOT VALID  •  ", color: OXBLOOD, watermark: "Revoked", note: "Revoked by the earner. This statement is no longer valid." }
          : v.status === "tampered"
            ? { word: "Void", ring: "DOES NOT MATCH THE CHAIN RECORD  •  VOID  •  ", color: OXBLOOD, watermark: "Void", note: "This document does not match the fingerprint recorded on Solana." }
            : { word: "Draft", ring: "NOT YET SIGNED BY THE EARNER  •  DRAFT  •  ", color: AMBER, watermark: "Draft", note: "Not yet signed by the earner." };

  // ---------- drawing helpers
  const text = (p: PDFPage, s: string, x: number, y: number, size: number, font: PDFFont, color: RGB = INK) =>
    p.drawText(safe(s), { x, y, size, font, color });
  const width = (s: string, size: number, font: PDFFont) => font.widthOfTextAtSize(safe(s), size);
  const right = (p: PDFPage, s: string, xr: number, y: number, size: number, font: PDFFont, color: RGB = INK) =>
    text(p, s, xr - width(s, size, font), y, size, font, color);
  const trackedWidth = (s: string, size: number, font: PDFFont, track: number) =>
    [...safe(s)].reduce((w, ch) => w + font.widthOfTextAtSize(ch, size) + track, 0) - track;
  /** Tracked uppercase label: the small-caps voice of the document. */
  const label = (p: PDFPage, s: string, x: number, y: number, opts: { size?: number; color?: RGB; align?: "left" | "right" } = {}) => {
    const size = opts.size ?? 6.4;
    const font = F.medium;
    const track = size * 0.16;
    const up = safe(s.toUpperCase());
    let cx = opts.align === "right" ? x - trackedWidth(up, size, font, track) : x;
    for (const ch of up) {
      p.drawText(ch, { x: cx, y, size, font, color: opts.color ?? INK3 });
      cx += font.widthOfTextAtSize(ch, size) + track;
    }
  };
  const hair = (p: PDFPage, y: number, x1 = M, x2 = W - M, color: RGB = HAIR, thickness = 0.5) =>
    p.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });

  /** Text set on a circle, centred on the top, reading clockwise. */
  const ringText = (p: PDFPage, s: string, cx: number, cy: number, r: number, size: number, font: PDFFont, color: RGB) => {
    const chars = [...safe(s)];
    const track = size * 0.22;
    const adv = chars.map((ch) => font.widthOfTextAtSize(ch, size) + track);
    const total = adv.reduce((a, b) => a + b, 0);
    const scale = Math.min(1, (2 * Math.PI * r) / total);
    let a = Math.PI / 2 + (total * scale) / r / 2;
    chars.forEach((ch, i) => {
      const step = (adv[i] * scale) / r;
      const mid = a - step / 2;
      const hw = font.widthOfTextAtSize(ch, size) / 2;
      p.drawText(ch, {
        x: cx + r * Math.cos(mid) - hw * Math.sin(mid),
        y: cy + r * Math.sin(mid) + hw * Math.cos(mid),
        size,
        font,
        color,
        rotate: degrees((mid * 180) / Math.PI - 90),
      });
      a -= step;
    });
  };

  /** Blind-embossed notary-style seal: hairline rings, set text, a serif word in the centre. */
  const seal = (p: PDFPage, cx: number, cy: number) => {
    const c = state.color;
    p.drawCircle({ x: cx, y: cy, size: 37, borderColor: c, borderWidth: 0.9 });
    p.drawCircle({ x: cx, y: cy, size: 35, borderColor: c, borderWidth: 0.3 });
    // Repeat the ring text until it closes the circle.
    let ring = state.ring;
    while (trackedWidth(ring + state.ring, 4.5, F.medium, 4.5 * 0.22) < 2 * Math.PI * 29.2) ring += state.ring;
    ringText(p, ring, cx, cy, 29.2, 4.5, F.medium, c);
    p.drawCircle({ x: cx, y: cy, size: 24.5, borderColor: c, borderWidth: 0.3 });
    for (let i = 0; i < 120; i++) {
      const t = (i / 120) * 2 * Math.PI;
      p.drawLine({
        start: { x: cx + 21.6 * Math.cos(t), y: cy + 21.6 * Math.sin(t) },
        end: { x: cx + 24 * Math.cos(t), y: cy + 24 * Math.sin(t) },
        thickness: 0.25,
        color: c,
        opacity: 0.7,
      });
    }
    const wsize = state.word.length > 7 ? 13 : 15;
    text(p, state.word, cx - width(state.word, wsize, F.serifItalic) / 2, cy - 2, wsize, F.serifItalic, c);
    if (state.word === "Verified" || state.word === "Report") {
      const sub = new Date((v.onchain?.createdAt ?? v.report?.createdAt ?? doc.generatedAt) * 1000).toISOString().slice(0, 10);
      text(p, sub, cx - width(sub, 5, F.mono) / 2, cy - 11, 5, F.mono, c);
    }
  };

  // ---------- page furniture
  const statementNo = `${doc.account.slice(0, 4)} ${doc.account.slice(4, 8)} ${doc.account.slice(-4)}`.toUpperCase();
  const issuedTs = v.onchain?.createdAt ?? doc.generatedAt;
  const microtext = (p: PDFPage, y: number) => {
    const unit = isReport ? "DOXXI WALLET INCOME REPORT  " : "DOXXI VERIFIED INCOME STATEMENT  ";
    let s = "";
    while (width(s + unit, 2.3, F.medium) < CW) s += unit;
    text(p, s.trimEnd(), M, y, 2.3, F.medium, BRASS);
  };
  const newPage = (continued: boolean) => {
    const p = pdf.addPage([W, H]);
    p.drawRectangle({ x: 0, y: 0, width: W, height: H, color: PAPER });
    p.drawRectangle({ x: 0, y: H - 4, width: W, height: 4, color: GREEN });
    if (state.watermark) {
      const s = state.watermark;
      const size = 150;
      const ww = width(s, size, F.serifItalic);
      const a = (32 * Math.PI) / 180;
      p.drawText(s, {
        x: W / 2 - (ww / 2) * Math.cos(a) + size * 0.3 * Math.sin(a),
        y: H / 2 - (ww / 2) * Math.sin(a) - size * 0.3 * Math.cos(a),
        size,
        font: F.serifItalic,
        color: state.color,
        opacity: 0.06,
        rotate: degrees(32),
      });
    }
    // Masthead.
    const top = H - 50;
    const ws = continued ? 20 : 26;
    text(p, "doxxi", M, top - 20, ws, F.serif, GREEN);
    p.drawCircle({ x: M + width("doxxi", ws, F.serif) + 3.5, y: top - 19.2, size: continued ? 2 : 2.5, color: BRASS });
    label(p, isReport ? "Report no." : "Statement no.", W - M - 150, top - 4);
    text(p, statementNo, W - M - 150, top - 16, 8.5, F.monoMedium, INK);
    label(p, "Issued", W - M - 52, top - 4);
    text(p, shortDate(issuedTs), W - M - 52, top - 16, 8.5, F.regular, INK);
    hair(p, top - 32, M, W - M, INK, 0.6);
    microtext(p, top - 36.5);
    return p;
  };

  // ================================================================ page 1
  let page = newPage(false);
  let y = H - 50 - 78;

  // ---------- title + seal
  label(page, isReport ? "Third-party report of wallet income" : "Statement of verified income", M, y + 8, { color: BRASS, size: 6.8 });
  text(page, isReport ? "Wallet Income Report" : "Income Statement", M, y - 30, 38, F.serif, INK);
  text(page, `${longDate(doc.period.start)} – ${longDate(doc.period.end)}`, M, y - 50, 10.5, F.light, INK2);
  seal(page, W - M - 38, y - 22);
  y -= 84;

  // ---------- hero figure
  hair(page, y + 8);
  y -= 14;
  label(page, isReport ? "Total income received" : "Total verified income", M, y);
  label(page, `${titleCase(cur.name)}  •  ${cur.code}`, W - M, y, { align: "right" });
  y -= 52;
  const total = Number(doc.totals.total);
  const [whole, frac] = money(total).split(".");
  text(page, cur.code, M, y + 30, 9, F.medium, INK2);
  const hx = M + width(cur.code, 9, F.medium) + 6;
  const heroSize = Math.min(54, (CW - 270) / (width(whole, 1, F.serif) || 1));
  text(page, whole, hx, y, heroSize, F.serif, INK);
  text(page, `.${frac}`, hx + width(whole, heroSize, F.serif) + 1, y + heroSize * 0.44, heroSize * 0.4, F.serif, INK2);
  const kf = [
    ["Monthly average", money(Number(doc.totals.monthlyAverage))],
    ["Receipts", String(doc.totals.lineCount)],
    ["Payers", String(doc.totals.payerCount)],
  ];
  const kx = W - M - 220;
  const kxs = [kx, kx + 112, kx + 172];
  kf.forEach(([l, val], i) => {
    const x = kxs[i];
    if (i) page.drawLine({ start: { x: x - 12, y: y - 2 }, end: { x: x - 12, y: y + 34 }, thickness: 0.5, color: HAIR });
    label(page, l, x, y + 28, { size: 5.8 });
    text(page, val, x, y + 4, i ? 20 : 15, F.serif, INK);
  });
  y -= 22;
  hair(page, y);

  // ---------- particulars
  y -= 22;
  const subjectChain = chainName(doc.subject?.chain ?? doc.chain ?? "solana");
  const pay = v.report?.payment;
  const particulars: [string, string, boolean][] = isReport
    ? [
        [`Wallet  •  ${subjectChain}`, doc.earner, true],
        ["Report id", doc.account, true],
        ["Ownership", "Not attested. The wallet's owner did not sign this report", false],
        ...(pay ? ([["Purchased", `${pay.asset} on Solana ${doc.cluster}, transaction ${short(pay.signature, 8)}`, false]] as [string, string, boolean][]) : []),
        ["Valuation", `${titleCase(cur.name)}, at CoinGecko market prices on the date of each receipt`, false],
      ]
    : [
        [`Wallet  •  ${subjectChain}`, doc.subject?.address ?? doc.earner, true],
        ...(doc.subject ? ([["Signer  •  Solana", doc.earner, true]] as [string, string, boolean][]) : []),
        ["Statement account", doc.account, true],
        ["Record", `Solana ${doc.cluster}, program ${short(doc.programId, 6)}`, false],
        ["Valuation", `${titleCase(cur.name)}, at CoinGecko market prices on the date of each receipt`, false],
      ];
  for (const [l, val, isMono] of particulars) {
    label(page, l, M, y);
    text(page, val, M + 150, y - 0.5, isMono ? 8.2 : 8.8, isMono ? F.mono : F.regular, INK);
    y -= 8;
    hair(page, y, M, W - M, HAIR, 0.35);
    y -= 13;
  }

  // ---------- monthly chart + evidence
  y -= 12;
  label(page, "Income by month", M, y, { color: INK });
  label(page, "Evidence", M + CW * 0.66, y, { color: INK });
  y -= 14;
  const months = doc.totals.months;
  const chartW = CW * 0.6;
  const chartH = 58;
  const base = y - chartH;
  const max = Math.max(...months.map((m) => Number(m.total)), 1);
  const slot = chartW / Math.max(months.length, 1);
  const bw = Math.min(26, slot * 0.56);
  months.forEach((m, i) => {
    const val = Number(m.total);
    const h = val > 0 ? Math.max(2, (val / max) * (chartH - 12)) : 0;
    const x = M + i * slot + (slot - bw) / 2;
    if (h) page.drawRectangle({ x, y: base, width: bw, height: h, color: GREEN });
    else page.drawLine({ start: { x, y: base + 0.6 }, end: { x: x + bw, y: base + 0.6 }, thickness: 1.2, color: GREEN_SOFT });
    const vl = val ? compact(val) : "–";
    text(page, vl, x + bw / 2 - width(vl, 6, F.regular) / 2, base + h + 3, 6, F.regular, val ? INK2 : INK3);
    const [yy, mm] = m.month.split("-").map(Number);
    const ml = months.length > 6 ? MONTHS[mm - 1].slice(0, 1) : MONTHS[mm - 1].slice(0, 3);
    text(page, ml, x + bw / 2 - width(ml, 6.2, F.medium) / 2, base - 10, 6.2, F.medium, INK3);
    if (i === 0 || mm === 1) text(page, String(yy), x + bw / 2 - width(String(yy), 5.2, F.regular) / 2, base - 17, 5.2, F.regular, INK3);
  });
  hair(page, base, M, M + chartW, INK3, 0.4);

  const ex = M + CW * 0.66;
  const ew = CW * 0.34;
  const parts = [
    { k: "payer_confirmed", c: GREEN },
    { k: "known_payer", c: BRASS },
    { k: "self_declared", c: STONE },
  ] as const;
  const totalOr1 = total || 1;
  let bx = ex;
  for (const pt of parts) {
    const w = (Number(doc.totals.byTrust[pt.k]) / totalOr1) * ew;
    if (w > 0) page.drawRectangle({ x: bx, y: y - 4, width: w, height: 4, color: pt.c });
    bx += w;
  }
  let ey = y - 20;
  for (const pt of parts) {
    const amt = Number(doc.totals.byTrust[pt.k]);
    page.drawRectangle({ x: ex, y: ey, width: 5, height: 5, color: pt.c });
    text(page, TRUST[pt.k], ex + 10, ey, 7.6, F.regular, INK);
    right(page, money(amt), ex + ew - 26, ey, 7.6, F.regular, INK);
    right(page, `${Math.round((amt / totalOr1) * 100)}%`, ex + ew, ey, 7.6, F.medium, INK2);
    ey -= 9;
    hair(page, ey + 4.5, ex, ex + ew, HAIR, 0.3);
    ey -= 6;
  }
  y = base - 34;

  // ---------- receipts table
  const cols = { date: M, from: M + 62, asset: M + 156, evid: M + 258, grade: M + 382, value: W - M };
  const tableHead = (p: PDFPage, yy: number) => {
    label(p, "Date", cols.date, yy);
    label(p, "From", cols.from, yy);
    label(p, "Received", cols.asset, yy);
    label(p, "Evidence", cols.evid, yy);
    label(p, "Price", cols.grade, yy);
    label(p, `Value (${cur.code})`, cols.value, yy, { align: "right" });
    hair(p, yy - 6, M, W - M, INK, 0.5);
  };
  label(page, "Receipts", M, y, { color: INK });
  y -= 16;
  tableHead(page, y);
  y -= 6;

  const ROW = 19;
  const FOOT = 196; // the verification footer fills the bottom of the last page
  const BOTTOM = 70;
  const lines = doc.lines;
  for (let i = 0; i < lines.length; i++) {
    const fitsWithFooter = y - (lines.length - i) * ROW - 30 >= FOOT;
    if (!fitsWithFooter && y - ROW < BOTTOM) {
      right(page, "Continued overleaf", W - M, BOTTOM - 16, 8, F.serifItalic, INK3);
      page = newPage(true);
      y = H - 50 - 64;
      tableHead(page, y);
      y -= 6;
    }
    const l = lines[i];
    y -= ROW;
    const cat = CATEGORIES.find((c) => c.id === l.category)?.label ?? l.category;
    text(page, shortDate(l.timestamp), cols.date, y + 6, 8, F.regular, INK);
    if (l.payerLabel) text(page, l.payerLabel.slice(0, 20), cols.from, y + 6, 8, F.regular, INK);
    else text(page, short(l.payer, 5), cols.from, y + 6, 7.4, F.mono, INK);
    text(page, `${Number(l.amount).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${l.symbol}`.slice(0, 24), cols.asset, y + 6, 8, F.regular, INK);
    const dot = l.trust === "payer_confirmed" ? GREEN : l.trust === "known_payer" ? BRASS : STONE;
    page.drawCircle({ x: cols.evid + 2, y: y + 8.6, size: 1.8, color: dot });
    text(page, TRUST[l.trust], cols.evid + 8, y + 6, 7.6, F.regular, INK);
    text(page, cat.toLowerCase(), cols.evid + 8 + width(TRUST[l.trust], 7.6, F.regular) + 4, y + 6, 7.6, F.light, INK3);
    text(page, l.grade, cols.grade + 3, y + 6, 8, F.semibold, INK);
    right(page, money(Number(l.value)), cols.value, y + 6, 8.4, F.medium, INK);
    hair(page, y, M, W - M, HAIR, 0.35);
  }
  y -= 20;
  label(page, "Total", cols.evid, y + 2, { color: INK });
  right(page, `${cur.code} ${money(total)}`, cols.value, y, 14, F.serif, INK);
  hair(page, y - 7, cols.evid, W - M, INK, 0.6);
  hair(page, y - 9, cols.evid, W - M, INK, 0.3);

  if (y - 30 < FOOT) page = newPage(true);

  // ================================================================ verification footer
  const fy = FOOT - 10;
  hair(page, fy, M, W - M, INK, 0.6);
  const q = 70;
  page.drawImage(qr, { x: M, y: fy - 16 - q, width: q, height: q });
  const tx = M + q + 18;
  let ty = fy - 22;
  label(page, isReport ? "Verify this report" : "Verify this statement", tx, ty, { color: INK });
  ty -= 12;
  text(page, verifyUrl.replace(/^https?:\/\//, ""), tx, ty, 7.2, F.mono, GREEN);
  ty -= 16;
  label(page, "Document fingerprint  •  SHA-256", tx, ty);
  ty -= 11;
  text(page, v.computedHash ?? "", tx, ty, 6.6, F.mono, INK2);
  ty -= 16;
  const sigs: [string, string][] = isReport
    ? [
        ["Signed by Doxxi", short(doc.issuer, 6)],
        ["Issuer signature", short(v.report?.issuerSignature ?? "", 6)],
      ]
    : [
        [doc.subject ? "Signed by the earner (Solana)" : "Signed by the earner", short(doc.earner, 6)],
        ["Countersigned by Doxxi", short(doc.issuer, 6)],
      ];
  sigs.forEach(([l, k], i) => {
    const x = tx + i * 150;
    label(page, l, x, ty);
    text(page, k, x, ty - 11, 7, F.mono, INK2);
  });
  if (state.note)
    wrap(state.note, F.serifItalic, 9, W - M - (tx + 300)).forEach((ln, i) => text(page, ln, tx + 300, ty - 6 - i * 11 + (ln === state.note ? 0 : 5), 9, F.serifItalic, state.color));

  const fine = wrap(
    (isReport
      ? "This is a third-party report: Doxxi prepared it from public chain data and CoinGecko prices for whoever requested it. It shows what the wallet received; " +
        "it does not show who owns or controls the wallet, and the wallet's owner has not reviewed or signed it. The Doxxi issuer key signed the fingerprint above, " +
        "so any change to the report breaks the signature. For proof of ownership, ask the wallet's owner for a Doxxi income statement. "
      : "Doxxi computed every figure from public chain data and CoinGecko prices; none was typed in by the earner. The earner's wallet signed this statement, " +
        "the Doxxi issuer key countersigned it, and the fingerprint above is recorded on Solana, so any change to the statement breaks the match. ") +
      "Price grade A is a CoinGecko listed-coin price at receipt; B, C and D are CoinGecko onchain pool prices (liquidity above $50k, $5k to $50k, below $5k). " +
      "Payer confirmed means the paying wallet signed an onchain confirmation; known payer, a recognised treasury or multisig. Own-wallet transfers, swaps, NFTs, dust and round-trips are excluded.",
    F.light,
    6,
    CW,
  );
  fine.forEach((ln, i) => text(page, ln, M, 66 - i * 8, 6, F.light, INK3));

  // ---------- page numbers + bottom microtext
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    microtext(p, 30);
    label(p, `Page ${i + 1} of ${pages.length}`, W - M, 20, { align: "right", size: 5.6 });
    label(p, isReport ? "doxxi  •  third-party wallet report" : "doxxi  •  verified onchain income", M, 20, { size: 5.6 });
  });
  return pdf.save();
}
