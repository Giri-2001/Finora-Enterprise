import { useEffect, useState } from "react";

type Status =
  | "idle"
  | "invalid"
  | "checking"
  | "available"
  | "taken"
  | "unavailable";

type Result = {
  status: Status;
  username: string;
  retryAfterSeconds?: number;
};

// Must remain false until the real PostgreSQL-backed
// endpoint is deployed and integration-tested.
const USERNAME_API_READY = true;

const ENDPOINT =
  "https://paisarule.com/registration/username-availability";

export function usePaisaruleUsernameAvailability(
  input: string
): Result {
  const username = input.trim().toLowerCase();

  const [result, setResult] = useState<Result>({
    status: "idle",
    username: ""
  });

  useEffect(() => {
    if (!username) {
      setResult({ status: "idle", username });
      return;
    }

    if (!/^[a-z][a-z0-9._]{3,23}$/.test(username)) {
      setResult({ status: "invalid", username });
      return;
    }

    if (!USERNAME_API_READY) {
      setResult({ status: "unavailable", username });
      return;
    }

    let active = true;
    const controller = new AbortController();

    setResult({ status: "checking", username });

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          ENDPOINT + "?username=" + encodeURIComponent(username),
          {
            method: "GET",
            signal: controller.signal,
            cache: "no-store"
          }
        );

        if (response.status === 429) {
          // Never treat a rate-limited lookup as available.
          // Retry-After from the server is advisory only.
          const retryHeader = response.headers.get("Retry-After");

          const retryAfterSeconds =
            retryHeader !== null &&
            /^[1-9][0-9]{0,3}$/.test(retryHeader)
              ? Math.min(Number(retryHeader), 3600)
              : 60;

          if (active) {
            setResult({
              status: "unavailable",
              username,
              retryAfterSeconds
            });
          }

          return;
        }

        /* PAISARULE_R481_D7_RESERVED_USERNAME */
        if (response.status === 400) {
          let denied: unknown;

          try {
            denied = await response.json();
          } catch {
            denied = null;
          }

          if (
            denied !== null &&
            typeof denied === "object" &&
            "success" in denied &&
            denied.success === false &&
            "error" in denied &&
            denied.error === "RESERVED_USERNAME"
          ) {
            if (active) {
              setResult({
                status: "taken",
                username
              });
            }
            return;
          }

          if (active) {
            setResult({
              status: "unavailable",
              username
            });
          }

          return;
        }
        /* END PAISARULE_R481_D7_RESERVED_USERNAME */

        if (!response.ok) {
          throw new Error("USERNAME_API_UNAVAILABLE");
        }

        const payload = await response.json();

        if (
          payload?.success !== true ||
          payload?.verified !== true ||
          payload?.username !== username ||
          typeof payload?.available !== "boolean"
        ) {
          throw new Error("INVALID_USERNAME_RESPONSE");
        }

        if (active) {
          setResult({
            status: payload.available ? "available" : "taken",
            username
          });
        }
      } catch {
        if (active) {
          setResult({ status: "unavailable", username });
        }
      }
    }, 450);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [username]);

  return result;
}