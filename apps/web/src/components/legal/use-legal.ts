"use client";

import { useEffect, useState } from "react";

let request: Promise<string | null> | null = null;

/** Asked once per page load. A failed answer counts as "off" and is asked again by the next page. */
const load = () =>
  (request ??= fetch("/api/v1/legal")
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<{ version: string | null }>;
    })
    .then((body) => body.version)
    .catch(() => {
      request = null;
      return null;
    }));

/** The version of the terms and the privacy policy that is shown, a draft included, or null while they are off or not known yet. */
export function useLegalVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void load().then((value) => active && setVersion(value));
    return () => {
      active = false;
    };
  }, []);
  return version;
}
