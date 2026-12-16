import ts from "typescript";

function replaceOne(source,pattern,replacement,label){

  const matches=[...source.matchAll(
    new RegExp(pattern.source,"g"+(
      pattern.flags.replace(/g/g,"")
    ))
  )];

  if(matches.length!==1){

    throw Error(label+"_COUNT_"+matches.length);
  }

  return source.replace(pattern,()=>replacement);
}

export function polishRecovery(source){

  let result=source.replace(/\r\n/g,"\n");

  // R196B: Preserve the existing Login spinner design.
  // Presentation only: no recovery network changes.

  result=replaceOne(

    result,

    /const \[busy,setBusy\] = useState\(false\);/,

    `const [busy,setBusy] = useState(false);
     const [resending,setResending] = useState(false);
     const [feedback,setFeedback] = useState("");`,

    "RECOVERY_UI_STATE"
  );

  result=replaceOne(

    result,

    /function requestOtp\(resend = false\) \{\s*if \(resend && remaining > 0\) return;/,

    `function requestOtp(resend = false) {

      if (inFlight.current || completed.current) return;
      if (resend && remaining > 0) return;

      setResending(resend);`,

    "RESEND_LOADING"
  );

  result=replaceOne(

    result,

    /if \(alive.current\) setBusy\(false\);/,

    `if (alive.current) {
      setBusy(false);
      setResending(false);
    }`,

    "CLEAR_LOADING"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Enter a valid username and registered Gmail address\."\s*\);/,

    `setFeedback(
      "Enter a valid username and registered Gmail address."
    );`,

    "IDENTITY_FORMAT_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"The verification code is invalid or expired\."\s*\);/,

    `setFeedback(
      "Please check your username, registered Gmail address and verification code, then try again."
    );`,

    "VERIFICATION_ERROR_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Enter the six-digit verification code\."\s*\);/,

    `setFeedback(
      "Enter the six-digit verification code."
    );`,

    "OTP_FORMAT_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Recovery could not be completed\. Please try again\."\s*\);/,

    `setFeedback(
      "Recovery could not be completed. Please try again."
    );`,

    "RECOVERY_FAILURE_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\("The passwords do not match\."\);/,

    `setFeedback(
      "The passwords do not match. Please enter the same password in both fields."
    );`,

    "PASSWORD_CONFIRM_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Use a strong password of 12 to 128 characters\."\s*\);/,

    `setFeedback(
      "Use a strong password of 12 to 128 characters."
    );`,

    "PASSWORD_FORMAT_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Choose a password different from your existing password\."\s*\);/,

    `setFeedback(
      "Choose a password different from your existing password."
    );`,

    "PASSWORD_REUSE_POPUP"
  );

  result=replaceOne(

    result,

    /setMessage\(\s*"Password reset could not be completed\. Restart recovery if your verification has expired\."\s*\);/,

    `setFeedback(
      "Password reset could not be completed. Restart recovery if your verification has expired."
    );`,

    "RESET_FAILURE_POPUP"
  );

  result=replaceOne(

    result,

    /inFlight.current = true;\s*setBusy\(true\);\s*setMessage\(""\);/,

    `inFlight.current = true;
     setBusy(true);
     setMessage("");
     setFeedback("");`,

    "CLEAR_PREVIOUS_FEEDBACK"
  );

  result=replaceOne(

    result,

    /function restart\(\) \{\s*if \(inFlight.current\) return;/,

    `function restart() {
      if (inFlight.current) return;
      setFeedback("");`,

    "RESTART_FEEDBACK"
  );

  result=replaceOne(

    result,

    /function close\(\) \{\s*if \(inFlight.current\) return;/,

    `function close() {
      if (inFlight.current) return;
      if (feedback) {
        setFeedback("");
        return;
      }`,

    "DISMISS_FEEDBACK"
  );

  result=replaceOne(

    result,

    /event.preventDefault\(\);\s*if \(phase === "REQUEST"\)/,

    `event.preventDefault();
     if (feedback) return;
     if (phase === "REQUEST")`,

    "FEEDBACK_SUBMIT_GUARD"
  );

  result=replaceOne(

    result,

    /method="post" autoComplete="off" onSubmit=\{submit\}/,

    `method="post" autoComplete="off" noValidate onSubmit={submit}`,

    "APP_VALIDATION_ONLY"
  );

  result=replaceOne(

    result,

    /disabled=\{busy \|\| !enabled\}/,

    `disabled={busy || !enabled || !!feedback}
     aria-busy={busy && !resending}
     style={{cursor:busy ? "wait" : undefined}}`,

    "PRIMARY_BUSY_ACCESSIBILITY"
  );

  result=replaceOne(

    result,

    /\{busy\s*\? "Please wait\.\.\."\s*: phase === "REQUEST"\s*\? "Send Verification Code"\s*: phase === "VERIFY"\s*\? "Verify OTP"\s*: "Reset Password"\}/,

    `{busy && !resending
       ? phase === "REQUEST"
         ? "Sending..."
         : phase === "VERIFY"
           ? "Verifying..."
           : "Please wait..."
       : phase === "REQUEST"
         ? "Send Verification Code"
         : phase === "VERIFY"
           ? "Verify OTP"
           : "Reset Password"}

     {busy && !resending && (
       <span
         aria-hidden="true"
         className="pr-cloud-login-spinner"
         style={{
           display:"inline-block",
           width:"19px",
           height:"19px",
           minWidth:"19px",
           flexShrink:0,
           boxSizing:"border-box",
           border:"2.5px solid rgba(255,255,255,0.30)",
           borderTopColor:"#ffffff",
           borderRightColor:"#ffffff",
           borderRadius:"50%",
           verticalAlign:"middle",
           animation:"paisaruleLoginCircleSpin 0.8s linear infinite"
         }}
       />
     )}`,

    "THREE_STEP_BUTTON_SPINNER"
  );

  result=replaceOne(

    result,

    /\{remaining > 0\s*\? `Resend OTP in \$\{remaining\}s`\s*: "Resend OTP"\}/,

    `{resending && busy
       ? "Sending..."
       : remaining > 0
         ? \`Resend OTP in \${remaining}s\`
         : "Resend OTP"}

     {resending && busy && (
       <span
         className="pr-r196b-resend-spinner"
         aria-hidden="true"
       />
     )}`,

    "RESEND_SPINNER"
  );

  result=replaceOne(

    result,

    /<p className="pr-recovery-hint">\s*Use a strong, unique password of at least 12 characters\./,

    `<p className="pr-recovery-hint pr-r196b-password-hint">
       Use a strong, unique password of at least 12 characters.`,

    "PASSWORD_HINT_SPACING"
  );

  result=replaceOne(

    result,

    /<h2 id="pr-recovery-title">/,

    `{phase === "DONE" && (
       <div
         className="pr-r196b-success-icon"
         aria-hidden="true"
       >
         <svg viewBox="0 0 48 48" width="40" height="40">
           <circle
             cx="24" cy="24" r="21"
             fill="none" stroke="currentColor"
             strokeWidth="2.5"
           />
           <path
             d="M14 24l7 7 13-14"
             fill="none" stroke="currentColor"
             strokeWidth="3.5"
             strokeLinecap="round"
             strokeLinejoin="round"
           />
         </svg>
       </div>
     )}
     <h2 id="pr-recovery-title">`,

    "SUCCESS_ICON"
  );

  result=replaceOne(

    result,

    /\? "Password Changed"/,

    `? "Password Reset Successful!"`,

    "SUCCESS_HEADING"
  );

  result=replaceOne(

    result,

    /"Password changed\. Email notification could not be confirmed\."\s*: "Password changed successfully\."/,

    `"Your password has been securely updated. You can sign in with your new password. Email notification could not be confirmed."
     : "Your password has been securely updated. You can now sign in with your new password."`,

    "SUCCESS_MESSAGE"
  );

  result=replaceOne(

    result,

    /Back to Login\s*<\/button>/,

    `Back to Sign In
     </button>`,

    "SUCCESS_ACTION"
  );

  result=replaceOne(

    result,

    /<div className="pr-recovery-card">/,

    `<div className="pr-recovery-card">

      <style>{\`
        .pr-recovery-dialog .pr-recovery-steps {
          font-size:13px;
        }

        .pr-recovery-dialog .pr-recovery-steps span {
          font-weight:500;
        }

        .pr-recovery-dialog .pr-recovery-steps
        span[data-active="true"] {
          font-weight:600;
        }

        .pr-recovery-dialog .pr-r196b-password-hint {
          margin-bottom:14px;
          line-height:1.5;
        }

        .pr-recovery-dialog .pr-cloud-primary[aria-busy="true"] {
          opacity:1;
          cursor:wait;
        }

        .pr-recovery-dialog .pr-r196b-success-icon {
          width:76px;
          height:76px;
          display:grid;
          place-items:center;
          margin:8px auto 16px;
          border-radius:50%;
          color:#22a66c;
          background:rgba(34,166,108,.12);
        }

        .pr-recovery-dialog .pr-r196b-resend-spinner {
          display:inline-block;
          width:14px;
          height:14px;
          margin-left:8px;
          border:2px solid currentColor;
          border-right-color:transparent;
          border-radius:50%;
          vertical-align:middle;
          animation:paisaruleLoginCircleSpin .8s linear infinite;
        }

        .pr-recovery-dialog .pr-r196b-feedback {
          position:relative;
          text-align:center;
          padding:8px 0 4px;
        }

        .pr-recovery-dialog .pr-r196b-feedback-icon {
          display:grid;
          place-items:center;
          width:72px;
          height:72px;
          margin:0 auto 18px;
          border-radius:50%;
          background:var(--cloud-surface-soft);
          color:var(--cloud-accent);
        }

        .pr-recovery-dialog .pr-r196b-feedback h3 {
          font-size:21px;
          margin:0 0 12px;
          font-weight:700;
        }

        .pr-recovery-dialog .pr-r196b-feedback p {
          font-size:14px;
          line-height:1.65;
          color:var(--cloud-foreground-soft);
          margin:0 0 22px;
        }

        @media(prefers-reduced-motion:reduce) {
          .pr-recovery-dialog .pr-cloud-login-spinner,
          .pr-recovery-dialog .pr-r196b-resend-spinner {
            animation:none !important;
          }
        }
      \`}</style>`,

    "RECOVERY_SCOPED_STYLES"
  );

  // Use the existing PAISARULE modal shell.
  // Do not create a nested native browser alert.

  result=replaceOne(

    result,

    /<header className="pr-recovery-header">/,

    `{feedback ? (
       <section
         className="pr-r196b-feedback"
         role="alert"
         aria-labelledby="pr-recovery-title"
       >
         <div
           className="pr-r196b-feedback-icon"
           aria-hidden="true"
         >
           <svg viewBox="0 0 48 48" width="38" height="38">
             <circle
               cx="24" cy="24" r="21"
               fill="none"
               stroke="currentColor"
               strokeWidth="2.5"
             />
             <path
               d="M24 12v15 M24 34h.01"
               stroke="currentColor"
               strokeWidth="3.5"
               strokeLinecap="round"
             />
           </svg>
         </div>
         <h3 id="pr-recovery-title">
           {phase === "VERIFY"
             ? "Verification Unsuccessful"
             : "Please Check Your Details"}
         </h3>
         <p>{feedback}</p>
         <button
           type="button"
           className="pr-cloud-primary"
           autoFocus
           onClick={() => setFeedback("")}
         >
           Try Again
         </button>
       </section>
     ) : (
       <>
       <header className="pr-recovery-header">`,

    "PREMIUM_ERROR_VIEW"
  );

  result=replaceOne(

    result,

    /<p className="pr-recovery-hint">\s*Secure Cloud Access\s*<\/p>/,

    `</>
     )}
     <p className="pr-recovery-hint">
       Secure Cloud Access &#183; PAISARULE
     </p>`,

    "CLOSE_FEEDBACK_VIEW"
  );

  const ast=ts.createSourceFile(

    "PaisaruleCloudPasswordRecovery.D521.tsx",

    result,

    ts.ScriptTarget.Latest,

    true,

    ts.ScriptKind.TSX
  );

  if(ast.parseDiagnostics.length){

    throw Error("R196B_TRANSFORMED_TSX_INVALID");
  }

  return result;
}