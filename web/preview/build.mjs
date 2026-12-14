// Builds web/preview/dist/index.html: the real Doxxi UI compiled for the browser with mock API/wallet/routing.
// Run from web/:  node preview/build.mjs
import { build } from "esbuild";
import { execFileSync } from "child_process";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "preview", "dist");
mkdirSync(out, { recursive: true });

const js = await build({
  entryPoints: [path.join(root, "preview/app/main.tsx")],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  tsconfig: path.join(root, "tsconfig.json"),
  alias: {
    "next/link": path.join(root, "preview/mocks/next-link.tsx"),
    "next/navigation": path.join(root, "preview/mocks/next-navigation.ts"),
    "@solana/wallet-adapter-react": path.join(root, "preview/mocks/wallet-adapter-react.tsx"),
    "server-only": path.join(root, "test/server-only-stub.ts"),
  },
  inject: [path.join(root, "preview/mocks/buffer-shim.ts")],
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_SITE_URL": '"https://doxxi.example"', "process.env": "{}", global: "globalThis" },
  loader: { ".json": "json" },
  logLevel: "warning",
});

execFileSync("npx", ["@tailwindcss/cli", "-i", "src/app/globals.css", "-o", "preview/dist/app.css", "--minify"], { cwd: root, stdio: "inherit" });
const guilloche = "data:image/svg+xml;base64," + readFileSync(path.join(root, "public/guilloche.svg")).toString("base64");
const css = readFileSync(path.join(out, "app.css"), "utf8").replaceAll('url("/guilloche.svg")', `url("${guilloche}")`).replaceAll("url(/guilloche.svg)", `url("${guilloche}")`);
const code = js.outputFiles[0].text.replaceAll("</script", "<\\/script");

writeFileSync(
  path.join(out, "index.html"),
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Doxxi preview</title>
<meta name="claude:search" content="An interactive preview of Doxxi, an app that turns a Solana wallet's payments into an income statement in local currency. You scan a demo wallet, review income lines, sign a simulated statement, verify it, confirm a payment as a payer and try the paid verification API. It looks like a printed pay stub on tinted security paper with a violet rubber stamp, set in a clean white product interface.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..900&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
<div id="root"><p style="font:16px system-ui;padding:40px;color:#4a5d53">Loading the Doxxi preview…</p></div>
<script>${code}</script>
</body>
</html>
`,
);
console.log("preview/dist/index.html", Math.round((code.length + css.length) / 1024), "KB");
