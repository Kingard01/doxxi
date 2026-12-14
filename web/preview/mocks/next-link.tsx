import type { AnchorHTMLAttributes, ReactNode } from "react";
import { toHash } from "./route";

type Props = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode; prefetch?: boolean };

export default function Link({ href, prefetch: _p, onClick, ...rest }: Props) {
  void _p;
  const h = toHash(href);
  return (
    <a
      href={h ?? href}
      onClick={(e) => {
        onClick?.(e);
        if (h) window.scrollTo(0, 0);
      }}
      {...rest}
    />
  );
}
