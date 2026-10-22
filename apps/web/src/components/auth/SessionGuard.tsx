"use client";

import { useEffect } from "react";
import { authApi } from "@/lib/api/auth";
import { setSessionLostHandler } from "@/lib/api/client";
import { setSignedIn, setSignedOut, useCartBootstrap } from "@/lib/store";

// Checks the session cookie against the API once per page load (refreshing it
// if the access cookie expired) and signs out locally when it's gone. Signing
// in loads the account's cart, wishlist and addresses (lib/shop).
export default function SessionGuard() {
  useCartBootstrap();
  useEffect(() => {
    setSessionLostHandler(setSignedOut);
    authApi.me().then(setSignedIn, setSignedOut);
  }, []);
  return null;
}
