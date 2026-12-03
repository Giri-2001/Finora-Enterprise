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

        <section style={{
    width:"100%",
    maxWidth:420,
    boxSizing:"border-box",
    padding:"32px 24px",
    textAlign:"center",
    borderRadius:24,
    border:"1px solid rgba(255,255,255,0.12)",
    background:"rgba(255,255,255,0.035)",
    boxShadow:"0 24px 64px rgba(0,0,0,0.24)"
  }}>

          <h2 style={{
    margin:"0 0 24px",
    fontSize:28,
    fontWeight:800,
    letterSpacing:"0.06em",
    color:"var(--finora-theme-brand-accent, #D4AF37)"
  }}>PAISARULE</h2>
    <div aria-hidden="true" style={{
      width:64,
      height:64,
      display:"flex",
      alignItems:"center",
      justifyContent:"center",
      margin:"0 auto 20px",
      borderRadius:"50%",
      background:"rgba(255,255,255,0.06)",
      color:"var(--finora-theme-brand-accent, #D4AF37)"
    }}>
      <svg width="30" height="30" viewBox="0 0 24 24"
        fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round"
        strokeLinejoin="round">
        <path d="M20 16.5a4.5 4.5 0 0 0-2-8.5h-1.1A6 6 0 1 0 5 17h2"/>
        <path d="m10 14 6 6M16 14l-6 6"/>
      </svg>
    </div>


          <p role="status">

            {recovery==="CHECKING"
              ?"Checking your secure session..."
              :"Cloud session verification is unavailable."}

          </p>

          {recovery==="UNAVAILABLE" && (

            <button style={{
    display:"block",
    width:"100%",
    minHeight:48,
    marginTop:24,
    padding:"12px 20px",
    borderRadius:12,
    border:"1px solid var(--finora-theme-brand-accent, #D4AF37)",
    background:"var(--finora-theme-brand-accent, #D4AF37)",
    color:"#101827",
    fontFamily:"inherit",
    fontSize:15,
    fontWeight:700,
    lineHeight:1.4,
    cursor:"pointer",
    boxShadow:"0 6px 18px rgba(0,0,0,0.18)"
  }}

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