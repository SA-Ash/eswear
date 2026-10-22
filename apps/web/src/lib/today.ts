import { useSyncExternalStore } from "react";

// Local date as "YYYY-MM-DD".
function localIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Today's date, read on the client only. Returns null while prerendering and
// hydrating, so callers can fall back to a fixed date without a mismatch.
export function useTodayIso() {
  return useSyncExternalStore(
    () => () => {},
    localIso,
    () => null,
  );
}
