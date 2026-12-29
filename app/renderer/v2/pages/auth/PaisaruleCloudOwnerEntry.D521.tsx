import GlobalLoadingOverlay from "../../components/common/feedback/GlobalLoadingOverlay";

import React, { useEffect, useState } from "react";

import { recoverCloudOwner }
  from "./paisaruleOwnerAuthClient.D521";

/* PAISARULE_R88H14R1
 * Start downloading the existing Reception module
 * while secure session recovery or login is running.
 * No authentication or financial requests are bypassed.
 */
let receptionModule:
  Promise<typeof import("./PaisaruleCloudReception.D521")>
  | undefined;

function preloadPaisaruleReception(){
  if(!receptionModule){
    receptionModule=import("./PaisaruleCloudReception.D521")
      .catch(error=>{
        receptionModule=undefined;
        throw error;
      });
  }
  return receptionModule;
}

const PaisaruleCloudReception=React.lazy(
  preloadPaisaruleReception
);

import type {
  OwnerCloudSession
} from "./paisaruleOwnerAuthClient.D521";

import PaisaruleCloudLogin
  from "./PaisaruleCloudLogin";

/* PAISARULE_R41B_LOGIN_FIRST */
const PaisaruleOwnerPasswordSetup = React.lazy(
  () => import("./PaisaruleOwnerPasswordSetup")
);

const FinoraDialogHost = React.lazy(
  () => import("../../components/common/dialog/FinoraDialogHost")
);

const SETUP_PATH = "/setup-password";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type EntryState = {
  setup: boolean;
  token: string;
};

function captureInitialEntry(): EntryState {

  if (
    window.location.origin !==
      "https://paisarule.com" ||

    window.location.pathname !== SETUP_PATH
  ) {

    return {
      setup: false,
      token: "",
    };
  }

  const params = new URLSearchParams(
    window.location.search
  );

  const tokens = params.getAll("token");

  const keys = Array.from(params.keys());

  const candidate =
    tokens.length === 1 &&
    keys.length === 1 &&
    window.location.hash === ""
      ? tokens[0]
      : "";

  const token =
    TOKEN_PATTERN.test(candidate)
      ? candidate
      : "";

  // Strip sensitive parameters immediately.
  // Never persist the invitation to browser storage.

  window.history.replaceState(
    null,
    "",
    SETUP_PATH
  );

  return {
    setup: true,
    token,
  };
}

// Capture once outside React rendering.
// StrictMode must not read an already-cleared URL.

const initialEntry = captureInitialEntry();

export default function PaisaruleCloudOwnerEntry({
  showReleaseDownloads = false,
}: {
  showReleaseDownloads?: boolean;
} = {}) {

  const [entry, setEntry] = useState<EntryState>(
    initialEntry
  );

  const [session,setSession] =
    useState<OwnerCloudSession | null>(null);

  const [recovery,setRecovery]=useState<
    "CHECKING"|"NONE"|"ACTIVE"|"UNAVAILABLE"
  >("CHECKING");

  const [recoveryRetry,setRecoveryRetry]=useState(0);

  useEffect(()=>{

    if(entry.setup)return;

    // PAISARULE_R88H14R24A
    // Login-first startup.
    // Reception loads only after authenticated session recovery
    // or successful owner login.

    let active=true;

    const controller=new AbortController();

    const nativeStartup = "paisaruleNativeAuth" in window;

    const timer=window.setTimeout(
      ()=>controller.abort(),
      (nativeStartup || window.location.origin === "https://paisarule.com") ? 155000 : 15000
    );

    setRecovery("CHECKING");

    // R195B: Keep the recovery screen pending during
    // one bounded retry of an unavailable session read.
    // NONE is authoritative and must not be retried.
    async function recoverWithRetry() {

      const limit = (nativeStartup || window.location.origin === "https://paisarule.com") ? 5 : 1;

      async function recoverAttempt() {
        try {
          return await recoverCloudOwner(
            controller.signal
          );
        } catch {
          return {kind:"UNAVAILABLE"} as const;
        }
      }

      let result = await recoverAttempt();

      for (
        let attempt = 1;
        attempt < limit &&
        result.kind === "UNAVAILABLE" &&
        active &&
        !controller.signal.aborted;
        attempt++
      ) {

        await new Promise<void>(resolve => {
          window.setTimeout(resolve, 400);
        });

        if (!active || controller.signal.aborted) {
          break;
        }

        result = await recoverAttempt();
      }

      return result;
    }

    void recoverWithRetry()
      .then(result=>{

        if(!active)return;

        if(controller.signal.aborted){
          setSession(null);
          setRecovery("UNAVAILABLE");
          return;
        }

        if(result.kind==="ACTIVE"){

          setSession(result.session);
          setRecovery("ACTIVE");

        }else if(result.kind==="NONE"){

          setSession(null);
          setRecovery("NONE");

        }else{

          setSession(null);
          setRecovery("UNAVAILABLE");
        }

      }).catch(()=>{

        if(!active)return;

        setSession(null);
        setRecovery("UNAVAILABLE");

      }).finally(()=>{

        window.clearTimeout(timer);
      });

    return ()=>{

      active=false;

      controller.abort();

      window.clearTimeout(timer);
    };

  },[entry.setup,recoveryRetry]);

  function backToLogin() {

    window.history.replaceState(
      null,
      "",
      "/"
    );

    setEntry({
      setup: false,
      token: "",
    });
  }

  if (entry.setup) {

    return (
      <PaisaruleOwnerPasswordSetup
        token={entry.token}
        enabled={
          window.location.origin ===
            "https://paisarule.com" &&
          TOKEN_PATTERN.test(entry.token)
        }
        onBackToLogin={backToLogin}
      />
    );
  }

  if (session) {

    return (
      <>
<PaisaruleCloudReception
        session={session}
        onLogout={()=>{

          setSession(null);

          setRecovery("CHECKING");

          setRecoveryRetry(value=>value+1);

        }}
      />
<FinoraDialogHost />
</>
    );
  }

  // PAISARULE_R35B: Render login during recovery.
  return (
    <PaisaruleCloudLogin
      showReleaseDownloads={showReleaseDownloads}
      sessionRecovery={recovery}
      onRetrySession={()=>{
        setRecovery("CHECKING");
        setRecoveryRetry(value=>value+1);
      }}
      enabled={
        window.location.origin ===
          "https://paisarule.com"
      }
      onAuthenticated={setSession}
    />
  );
}