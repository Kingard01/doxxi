// Hash routing for the preview: artifact URLs only carry a plain #name.
export function toHash(href: string): string | null {
  if (/^(https?:|mailto:|#)/.test(href)) return null;
  if (href.startsWith("/api/") || href.endsWith(".txt")) return null;
  const path = href.split("?")[0].replace(/\/$/, "");
  if (path === "" || path === "/") return "#home";
  const m = path.match(/^\/verify\/(.+)$/);
  if (m) return `#verify-${m[1]}`;
  return `#${path.slice(1).replace(/\//g, "-")}`;
}

export function navigate(href: string) {
  const h = toHash(href);
  if (h) {
    location.hash = h;
    window.scrollTo(0, 0);
  }
}
