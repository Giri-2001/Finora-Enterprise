import { useEffect, useState } from "react";

import { recoverCloudOwner }
  from "./paisaruleOwnerAuthClient.D521";

import PaisaruleCloudReception
  from "./PaisaruleCloudReception.D521";

import type {
  OwnerCloudSession
} from "./paisaruleOwnerAuthClient.D521";

import PaisaruleCloudLogin
  from "./PaisaruleCloudLogin";

import PaisaruleOwnerPasswordSetup
  from "./PaisaruleOwnerPasswordSetup";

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

export default function PaisaruleCloudOwnerEntry() {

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

    let active=true;

    const controller=new AbortController();

    const timer=window.setTimeout(
      ()=>controller.abort(),
      15000
    );

    setRecovery("CHECKING");

    void recoverCloudOwner(controller.signal)
      .then(result=>{

        if(!active)return;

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
      <PaisaruleCloudReception
        session={session}
        onLogout={()=>{

          setSession(null);

          setRecovery("CHECKING");

          setRecoveryRetry(value=>value+1);

        }}
      />
    );
  }

  if(recovery==="CHECKING" || recovery==="UNAVAILABLE"){

    return (

      <main style={{

        minHeight:"100dvh",

        display:"grid",

        placeItems:"center",

        padding:24,

        textAlign:"center",

        background:"#101827",

        color:"#ffffff"

      }}>

        <section>

          <h2>PAISARULE</h2>

          <p role="status">

            {recovery==="CHECKING"
              ?"Checking your secure session..."
              :"Cloud session verification is unavailable."}

          </p>

          {recovery==="UNAVAILABLE" && (

            <button

              type="button"

              onClick={()=>setRecoveryRetry(value=>value+1)}

            >

              Retry Connection

            </button>
          )}

        </section>

      </main>
    );
  }

  return (
    <PaisaruleCloudLogin
      enabled={
        window.location.origin ===
          "https://paisarule.com"
      }
      onAuthenticated={setSession}
    />
  );
}