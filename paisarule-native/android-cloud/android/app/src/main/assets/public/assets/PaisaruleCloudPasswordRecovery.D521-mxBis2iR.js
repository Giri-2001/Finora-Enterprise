import{r as e}from"./rolldown-runtime-QTnfLwEv.js";import{n as t,t as n}from"./jsx-runtime-DRF4vMFQ.js";var r=e(t()),i=n();function a(){if(!(window.location.protocol===`paisarule-app:`&&window.location.hostname===`app`||window.location.protocol===`https:`&&window.location.hostname===`localhost`&&window.location.origin===`https://localhost`)||window.location.port!==``||window.top!==window||!window.isSecureContext||![`/index.html`,`/`].includes(window.location.pathname))return;let e=window.paisaruleNativeRecoveryLifecycle;if(e)try{e.cancelRecovery().catch(()=>void 0)}catch{}}var o=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,s=/^[0-9a-f]{64}$/i,c=/^[a-z][a-z0-9._]{3,23}$/,l=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@gmail\.com$/i;function u({visible:e}){return(0,i.jsx)(`span`,{"aria-hidden":`true`,style:{fontFamily:`Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif`,fontSize:`22px`,lineHeight:1,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,width:`26px`,height:`26px`},children:e?`🙈`:`👁️`})}function d({username:e,enabled:t,onClose:n,onComplete:d}){let[f,p]=(0,r.useState)(`REQUEST`),[m,h]=(0,r.useState)(e),[g,_]=(0,r.useState)(``),[v,y]=(0,r.useState)(``),[b,x]=(0,r.useState)(``),[S,C]=(0,r.useState)(``),[w,T]=(0,r.useState)(!1),[E,D]=(0,r.useState)(!1),[O,k]=(0,r.useState)(!1),[A,j]=(0,r.useState)(!1),[M,N]=(0,r.useState)(``),[P,F]=(0,r.useState)(``),[I,L]=(0,r.useState)(0),[R,z]=(0,r.useState)(Date.now()),B=(0,r.useRef)(!1),V=(0,r.useRef)(!0),H=(0,r.useRef)(!1),U=(0,r.useRef)(null),W=(0,r.useRef)(null),G=(0,r.useRef)({username:``,email:``,challengeId:``,authorizationId:``,authorizationToken:``});(0,r.useEffect)(()=>{V.current=!0;let e=W.current;e&&!e.open&&e.showModal();let t=window.setInterval(()=>z(Date.now()),1e3);return()=>{V.current=!1,U.current?.abort(),a(),window.clearInterval(t),G.current={username:``,email:``,challengeId:``,authorizationId:``,authorizationToken:``},e?.open&&e.close()}},[]);let K=Math.max(0,Math.ceil((I-R)/1e3));async function q(e,n){if(!t||!(window.location.protocol===`paisarule-app:`&&window.location.hostname===`app`||window.location.protocol===`https:`&&window.location.hostname===`localhost`&&window.location.origin===`https://localhost`)||window.location.port!==``||window.top!==window||!window.isSecureContext||![`/index.html`,`/`].includes(window.location.pathname))throw Error(`UNAVAILABLE`);let r=window.paisaruleNativeAccount;if(!r)throw Error(`UNAVAILABLE`);let i=JSON.stringify(n);if(new TextEncoder().encode(i).length>1024)throw Error(`PAYLOAD_TOO_LARGE`);let o=new AbortController;U.current=o;let s=window.setTimeout(()=>o.abort(),25e3);try{let t=await new Promise((t,i)=>{let s=()=>{a(),i(Error(`RECOVERY_UNAVAILABLE`))};if(o.signal.addEventListener(`abort`,s,{once:!0}),o.signal.aborted){s();return}(e===`request`?r.requestRecovery(n):e===`verify`?r.verifyRecovery(n):r.resetPassword(n)).then(e=>{o.signal.removeEventListener(`abort`,s),t(e)},e=>{o.signal.removeEventListener(`abort`,s),i(e)})});if(!t||!Number.isInteger(t.code)||t.code<200||t.code>=300||!t.data||typeof t.data!=`object`||o.signal.aborted)throw Error(`RECOVERY_UNAVAILABLE`);return t.data}catch(e){throw a(),e}finally{window.clearTimeout(s),U.current===o&&(U.current=null)}}async function J(e){if(!(B.current||H.current)){B.current=!0,k(!0),F(``),N(``);try{await e()}catch{V.current&&N(`Recovery could not be completed. Please try again.`)}finally{B.current=!1,V.current&&(k(!1),j(!1))}}}function Y(e=!1){B.current||H.current||e&&K>0||(j(e),J(async()=>{let t=e?G.current.username:m.trim().toLowerCase(),n=e?G.current.email:g.trim().toLowerCase();if(!c.test(t)||n.length>254||!l.test(n)){N(`Enter a valid username and registered Gmail address.`);return}let r=await q(`request`,{username:t,email:n});if(V.current){if(r.status!==`ACCEPTED`||!o.test(r.challengeId||``))throw Error(`REQUEST_FAILED`);G.current={username:t,email:n,challengeId:r.challengeId,authorizationId:``,authorizationToken:``},y(``),z(Date.now()),L(Date.now()+6e4),p(`VERIFY`),F(`If your details match an eligible account, a verification code will be sent to your registered Gmail. The code is valid for 10 minutes.`)}}))}function X(){J(async()=>{if(!/^\d{6}$/.test(v)){N(`Enter the six-digit verification code.`);return}let e=await q(`verify`,{username:G.current.username,email:G.current.email,challengeId:G.current.challengeId,code:v});if(V.current){if(e.status!==`VERIFIED`||!o.test(e.authorizationId||``)||!s.test(e.authorizationToken||``)||e.challengeId!==G.current.challengeId){y(``),N(`Please check your username, registered Gmail address and verification code, then try again.`);return}G.current.authorizationId=e.authorizationId,G.current.authorizationToken=e.authorizationToken,y(``),p(`RESET`)}})}function Z(){J(async()=>{if(b.length<12||b.length>128||new TextEncoder().encode(b).length>256||/[\u0000-\u001f\u007f]/.test(b)){N(`Use a strong password of 12 to 128 characters.`);return}if(b!==S){N(`The passwords do not match. Please enter the same password in both fields.`);return}let e=await q(`reset`,{...G.current,newPassword:b,confirmPassword:S});if(V.current){if(e.status===`PASSWORD_REUSED`){N(`Choose a password different from your existing password.`);return}if(e.status!==`RESET`){N(`Password reset could not be completed. Restart recovery if your verification has expired.`);return}H.current=!0,G.current={username:``,email:``,challengeId:``,authorizationId:``,authorizationToken:``},x(``),C(``),y(``),_(``),h(``),p(`DONE`),F(e.notificationAccepted===!1?`Your password has been securely updated. You can sign in with your new password. Email notification could not be confirmed.`:`Your password has been securely updated. You can now sign in with your new password.`)}})}function Q(e){e.preventDefault(),!M&&(f===`REQUEST`&&Y(),f===`VERIFY`&&X(),f===`RESET`&&Z())}function ee(){B.current||(N(``),G.current={username:``,email:``,challengeId:``,authorizationId:``,authorizationToken:``},y(``),x(``),C(``),T(!1),D(!1),F(``),p(`REQUEST`))}function $(){if(!B.current){if(M){N(``);return}H.current?d():n()}}return(0,i.jsx)(`dialog`,{ref:W,className:`pr-recovery-dialog`,"aria-labelledby":`pr-recovery-title`,onCancel:e=>{e.preventDefault(),$()},children:(0,i.jsxs)(`div`,{className:`pr-recovery-card`,children:[(0,i.jsx)(`style`,{children:`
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
      `}),(0,i.jsx)(`button`,{type:`button`,className:`pr-recovery-close`,"aria-label":`Close password recovery`,disabled:O,onClick:$,children:`×`}),M?(0,i.jsxs)(`section`,{className:`pr-r196b-feedback`,role:`alert`,"aria-labelledby":`pr-recovery-title`,children:[(0,i.jsx)(`div`,{className:`pr-r196b-feedback-icon`,"aria-hidden":`true`,children:(0,i.jsxs)(`svg`,{viewBox:`0 0 48 48`,width:`38`,height:`38`,children:[(0,i.jsx)(`circle`,{cx:`24`,cy:`24`,r:`21`,fill:`none`,stroke:`currentColor`,strokeWidth:`2.5`}),(0,i.jsx)(`path`,{d:`M24 12v15 M24 34h.01`,stroke:`currentColor`,strokeWidth:`3.5`,strokeLinecap:`round`})]})}),(0,i.jsx)(`h3`,{id:`pr-recovery-title`,children:f===`VERIFY`?`Verification Unsuccessful`:`Please Check Your Details`}),(0,i.jsx)(`p`,{children:M}),(0,i.jsx)(`button`,{type:`button`,className:`pr-cloud-primary`,autoFocus:!0,onClick:()=>N(``),children:`Try Again`})]}):(0,i.jsxs)(i.Fragment,{children:[(0,i.jsxs)(`header`,{className:`pr-recovery-header`,children:[f===`DONE`&&(0,i.jsx)(`div`,{className:`pr-r196b-success-icon`,"aria-hidden":`true`,children:(0,i.jsxs)(`svg`,{viewBox:`0 0 48 48`,width:`40`,height:`40`,children:[(0,i.jsx)(`circle`,{cx:`24`,cy:`24`,r:`21`,fill:`none`,stroke:`currentColor`,strokeWidth:`2.5`}),(0,i.jsx)(`path`,{d:`M14 24l7 7 13-14`,fill:`none`,stroke:`currentColor`,strokeWidth:`3.5`,strokeLinecap:`round`,strokeLinejoin:`round`})]})}),(0,i.jsx)(`h2`,{id:`pr-recovery-title`,children:f===`DONE`?`Password Reset Successful!`:`Forgot Password`}),(0,i.jsx)(`p`,{children:`Secure account recovery`})]}),f!==`DONE`&&(0,i.jsxs)(`div`,{className:`pr-recovery-steps`,children:[(0,i.jsx)(`span`,{"data-active":f===`REQUEST`,children:`1. Identity`}),(0,i.jsx)(`span`,{"data-active":f===`VERIFY`,children:`2. Verify OTP`}),(0,i.jsx)(`span`,{"data-active":f===`RESET`,children:`3. New Password`})]}),(0,i.jsxs)(`form`,{id:`paisarule-password-recovery`,method:`post`,autoComplete:`off`,noValidate:!0,onSubmit:Q,children:[f===`REQUEST`&&(0,i.jsxs)(`fieldset`,{disabled:O,children:[(0,i.jsxs)(`div`,{className:`pr-cloud-field`,children:[(0,i.jsx)(`label`,{htmlFor:`pr-recovery-username`,children:`Username`}),(0,i.jsx)(`input`,{id:`pr-recovery-username`,name:`username`,autoComplete:`off`,autoCapitalize:`none`,autoCorrect:`off`,spellCheck:!1,value:m,onChange:e=>h(e.target.value),placeholder:`Enter your username`,maxLength:24,required:!0})]}),(0,i.jsxs)(`div`,{className:`pr-cloud-field`,children:[(0,i.jsx)(`label`,{htmlFor:`pr-recovery-email`,children:`Registered Gmail`}),(0,i.jsx)(`input`,{id:`pr-recovery-email`,type:`email`,autoComplete:`off`,autoCapitalize:`none`,autoCorrect:`off`,spellCheck:!1,name:`email`,value:g,onChange:e=>_(e.target.value),placeholder:`Enter your registered Gmail`,maxLength:254,required:!0})]})]}),f===`VERIFY`&&(0,i.jsxs)(`fieldset`,{disabled:O,children:[(0,i.jsxs)(`div`,{className:`pr-cloud-field`,children:[(0,i.jsx)(`label`,{htmlFor:`pr-recovery-otp`,children:`Gmail Verification Code`}),(0,i.jsx)(`input`,{id:`pr-recovery-otp`,name:`one-time-code`,inputMode:`numeric`,autoComplete:`one-time-code`,value:v,onChange:e=>y(e.target.value.replace(/\D/g,``).slice(0,6)),placeholder:`Enter 6-digit OTP`,maxLength:6,required:!0})]}),(0,i.jsxs)(`button`,{type:`button`,className:`pr-cloud-text-button`,disabled:O||K>0,onClick:()=>Y(!0),children:[A&&O?`Sending...`:K>0?`Resend OTP in ${K}s`:`Resend OTP`,A&&O&&(0,i.jsx)(`span`,{className:`pr-r196b-resend-spinner`,"aria-hidden":`true`})]})]}),f===`RESET`&&(0,i.jsxs)(`fieldset`,{disabled:O,children:[(0,i.jsx)(`input`,{type:`text`,name:`username`,autoComplete:`username`,value:G.current.username,readOnly:!0,className:`pr-recovery-account`,"aria-label":`Account username`}),(0,i.jsxs)(`div`,{className:`pr-cloud-field`,children:[(0,i.jsx)(`label`,{htmlFor:`pr-recovery-password`,children:`New Password`}),(0,i.jsxs)(`div`,{className:`pr-recovery-password`,children:[(0,i.jsx)(`input`,{id:`pr-recovery-password`,name:`new-password`,type:w?`text`:`password`,autoComplete:`new-password`,value:b,onChange:e=>x(e.target.value),minLength:12,maxLength:128,required:!0}),(0,i.jsx)(`button`,{type:`button`,"aria-label":w?`Hide password`:`Show password`,onClick:()=>T(e=>!e),children:(0,i.jsx)(u,{visible:w})})]})]}),(0,i.jsxs)(`div`,{className:`pr-cloud-field`,children:[(0,i.jsx)(`label`,{htmlFor:`pr-recovery-confirm`,children:`Confirm New Password`}),(0,i.jsxs)(`div`,{className:`pr-recovery-password`,children:[(0,i.jsx)(`input`,{id:`pr-recovery-confirm`,name:`confirm-password`,type:E?`text`:`password`,autoComplete:`new-password`,value:S,onChange:e=>C(e.target.value),minLength:12,maxLength:128,required:!0}),(0,i.jsx)(`button`,{type:`button`,"aria-label":E?`Hide password`:`Show password`,onClick:()=>D(e=>!e),children:(0,i.jsx)(u,{visible:E})})]})]}),(0,i.jsx)(`p`,{className:`pr-recovery-hint pr-r196b-password-hint`,children:`Use a strong, unique password of at least 12 characters.`})]}),P&&(0,i.jsx)(`p`,{className:`pr-recovery-message`,role:`status`,children:P}),f===`DONE`?(0,i.jsx)(`button`,{type:`button`,className:`pr-cloud-primary`,onClick:$,children:`Back to Sign In`}):(0,i.jsxs)(`button`,{type:`submit`,className:`pr-cloud-primary`,disabled:O||!t||!!M,"aria-busy":O&&!A,style:{cursor:O?`wait`:void 0},children:[O&&!A?f===`REQUEST`?`Sending...`:f===`VERIFY`?`Verifying...`:`Please wait...`:f===`REQUEST`?`Send Verification Code`:f===`VERIFY`?`Verify OTP`:`Reset Password`,O&&!A&&(0,i.jsx)(`span`,{"aria-hidden":`true`,className:`pr-cloud-login-spinner`,style:{display:`inline-block`,width:`19px`,height:`19px`,minWidth:`19px`,flexShrink:0,boxSizing:`border-box`,border:`2.5px solid rgba(255,255,255,0.30)`,borderTopColor:`#ffffff`,borderRightColor:`#ffffff`,borderRadius:`50%`,verticalAlign:`middle`,animation:`paisaruleLoginCircleSpin 0.8s linear infinite`}})]})]}),(f===`VERIFY`||f===`RESET`)&&(0,i.jsx)(`button`,{type:`button`,className:`pr-cloud-text-button pr-recovery-restart`,disabled:O,onClick:ee,children:`Restart Recovery`})]}),(0,i.jsx)(`p`,{className:`pr-recovery-hint`,children:`Secure Cloud Access · PAISARULE`})]})})}export{d as default};