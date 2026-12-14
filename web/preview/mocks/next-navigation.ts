import { navigate } from "./route";

export function useRouter() {
  return { push: navigate, replace: navigate, back: () => history.back(), refresh: () => {}, prefetch: () => {} };
}
export function usePathname() {
  return "/" + location.hash.slice(1);
}
