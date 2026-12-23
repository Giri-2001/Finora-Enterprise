import{r as e}from"./rolldown-runtime-QTnfLwEv.js";import{n as t,t as n}from"./jsx-runtime-DRF4vMFQ.js";import{t as r}from"./react-dom-CEVbmmCH.js";import{n as i,t as a}from"./finoraProcessing.service-bSR26MHB.js";import{t as o}from"./createLucideIcon-CnTsgVUp.js";import{t as s}from"./trash-2-C55t7nhH.js";import{t as c}from"./triangle-alert-Zrczfhuj.js";import{t as l}from"./x-CveiqbDO.js";var u=o(`image-plus`,[[`path`,{d:`M16 5h6`,key:`1vod17`}],[`path`,{d:`M19 2v6`,key:`4bpg5p`}],[`path`,{d:`M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5`,key:`1ue2ih`}],[`path`,{d:`m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21`,key:`1xmnt7`}],[`circle`,{cx:`9`,cy:`9`,r:`2`,key:`af1f0g`}]]),d=e(t()),f=r(),p=n();function m({onCancel:e,onConfirm:t}){let[n,r]=(0,d.useState)(``),i=(0,d.useRef)(null),a=(0,d.useRef)(null),o=(0,d.useId)(),s=(0,d.useId)(),l=(0,d.useId)(),u=Array.from(n.replace(/\s/gu,``)).length,m=u>=10;(0,d.useEffect)(()=>{let e=i.current,t=document.activeElement;if(e)return e.showModal(),a.current?.focus(),()=>{e.open&&e.close(),t instanceof HTMLElement&&t.isConnected&&t.focus()}},[]);function h(){m&&t()}return(0,f.createPortal)((0,p.jsxs)(`dialog`,{ref:i,className:`paisarule-photo-remove-confirm`,"aria-labelledby":o,onCancel:t=>{t.preventDefault(),e()},children:[(0,p.jsx)(`style`,{children:`
        .paisarule-photo-remove-confirm {
          position: fixed;
          inset: 0;
          margin: auto;
          width: min(440px, calc(100% - 32px));
          max-width: calc(100% - 32px);
          max-height: calc(100dvh - 32px);
          box-sizing: border-box;
          padding: 26px;
          border: 1px solid #e2e5e9;
          border-radius: 20px;
          background: #ffffff;
          color: #17202c;
          box-shadow: 0 20px 80px rgba(0,0,0,.28);
          font-family: Arial, sans-serif;
          overflow: auto;
        }

        .paisarule-photo-remove-confirm::backdrop {
          background: rgba(17,24,39,.58);
          backdrop-filter: blur(4px);
        }

        .paisarule-photo-remove-confirm__brand {
          text-align: center;
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 3px;
          margin-bottom: 10px;
        }

        .paisarule-photo-remove-confirm__accent {
          width: 42px;
          height: 3px;
          border-radius: 4px;
          background: #b88b12;
          margin: 0 auto 18px;
        }

        .paisarule-photo-remove-confirm__warning {
          width: 66px;
          height: 66px;
          display: grid;
          place-items: center;
          margin: 0 auto 16px;
          border: 2px solid #d97706;
          border-radius: 50%;
          color: #b45309;
          background: #fff7ed;
        }

        .paisarule-photo-remove-confirm__title {
          margin: 0 0 10px;
          font-size: 21px;
          font-weight: 800;
          text-align: center;
        }

        .paisarule-photo-remove-confirm__message {
          font-size: 14px;
          line-height: 1.5;
          color: #475569;
          text-align: center;
          margin-bottom: 20px;
        }

        .paisarule-photo-remove-confirm__label {
          display: block;
          margin-bottom: 8px;
          font-size: 12px;
          font-weight: 700;
        }

        .paisarule-photo-remove-confirm__input {
          display: block;
          width: 100%;
          min-height: 46px;
          box-sizing: border-box;
          padding: 10px 12px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          font-size: 16px;
          color: #17202c;
          background: #ffffff;
          text-transform: none !important;
        }

        .paisarule-photo-remove-confirm__input:focus {
          outline: 2px solid #b88b12;
          outline-offset: 2px;
        }

        .paisarule-photo-remove-confirm__helper {
          font-size: 12px;
          color: #64748b;
          margin: 8px 0 20px;
          line-height: 1.5;
        }

        .paisarule-photo-remove-confirm__helper--valid {
          color: #15803d;
        }

        .paisarule-photo-remove-confirm__actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }

        .paisarule-photo-remove-confirm__actions button {
          flex: 1 1 125px;
          min-height: 44px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .paisarule-photo-remove-confirm__cancel {
          border: 1px solid #cbd5e1;
          color: #334155;
          background: #f8fafc;
        }

        .paisarule-photo-remove-confirm__confirm {
          border: 1px solid #dc2626;
          background: #dc2626;
          color: #ffffff;
        }

        .paisarule-photo-remove-confirm__confirm:disabled {
          border-color: #e2e8f0;
          background: #e2e8f0;
          color: #94a3b8;
          cursor: not-allowed;
        }
      `}),(0,p.jsx)(`div`,{className:`paisarule-photo-remove-confirm__brand`,children:`PAISARULE`}),(0,p.jsx)(`div`,{className:`paisarule-photo-remove-confirm__accent`,"aria-hidden":`true`}),(0,p.jsx)(`div`,{className:`paisarule-photo-remove-confirm__warning`,children:(0,p.jsx)(c,{size:30,"aria-hidden":`true`})}),(0,p.jsx)(`h2`,{id:o,className:`paisarule-photo-remove-confirm__title`,children:`Confirm Photo Removal`}),(0,p.jsx)(`p`,{className:`paisarule-photo-remove-confirm__message`,children:`Are you sure you want to remove this photo?`}),(0,p.jsx)(`label`,{htmlFor:s,className:`paisarule-photo-remove-confirm__label`,children:`Enter confirmation reason`}),(0,p.jsx)(`input`,{ref:a,id:s,className:`paisarule-photo-remove-confirm__input`,type:`text`,autoComplete:`off`,autoCapitalize:`none`,spellCheck:!1,"aria-describedby":l,value:n,onChange:e=>{r(e.currentTarget.value)},placeholder:`Enter reason (minimum 10 characters)`}),(0,p.jsxs)(`p`,{id:l,"aria-live":`polite`,className:`paisarule-photo-remove-confirm__helper`+(m?` paisarule-photo-remove-confirm__helper--valid`:``),children:[u,` / 10 characters (excluding spaces)`,` - `,m?`Valid confirmation`:`Minimum 10 characters, excluding spaces`]}),(0,p.jsxs)(`div`,{className:`paisarule-photo-remove-confirm__actions`,children:[(0,p.jsx)(`button`,{type:`button`,className:`paisarule-photo-remove-confirm__cancel`,onClick:e,children:`Cancel`}),(0,p.jsx)(`button`,{type:`button`,className:`paisarule-photo-remove-confirm__confirm`,disabled:!m,onClick:h,children:`Confirm Remove`})]})]}),document.body)}var h=`image/jpeg,image/png,image/webp`,g=[`image/jpeg`,`image/png`,`image/webp`];function _(e){return g.includes(e.type.toLowerCase())}function v(e){return new Promise((t,n)=>{if(!_(e)){n(Error(`Only JPG, PNG and WEBP images are supported.`));return}let r=new FileReader;r.onload=()=>{let e=r.result;if(typeof e!=`string`||!e.startsWith(`data:image/`)){n(Error(`The selected image could not be read.`));return}t(e)},r.onerror=()=>{n(Error(`The selected image could not be read.`))},r.onabort=()=>{n(Error(`Image selection was cancelled.`))},r.readAsDataURL(e)})}function y(e){return e instanceof Error?e.message:`Unable to process the selected image.`}function b({photo:e,alt:t,onClose:n}){let r=(0,d.useRef)(null);return(0,d.useEffect)(()=>{let e=r.current;if(!e)return;let t=document.activeElement;return e.showModal(),()=>{e.open&&e.close(),t instanceof HTMLElement&&t.isConnected&&t.focus()}},[]),(0,f.createPortal)((0,p.jsxs)(`dialog`,{ref:r,className:`paisarule-settings-fullscreen-photo`,"aria-label":`Full screen photo preview`,onCancel:e=>{e.preventDefault(),n()},onClick:e=>{e.target===e.currentTarget&&n()},children:[(0,p.jsx)(`style`,{children:`
        .paisarule-settings-fullscreen-photo {
          position: fixed;
          inset: 0;
          width: 100%;
          height: 100%;
          height: 100dvh;
          max-width: none;
          max-height: none;
          margin: 0;
          padding: 0;
          border: 0;
          box-sizing: border-box;
          background: #111318;
          color: #ffffff;
          overflow: hidden;
        }

        .paisarule-settings-fullscreen-photo[open] {
          display: flex;
          flex-direction: column;
        }

        .paisarule-settings-fullscreen-photo::backdrop {
          background: rgba(0,0,0,.94);
        }

        .paisarule-settings-fullscreen-photo__header {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 12px 16px;
          padding-top: max(
            12px,
            env(safe-area-inset-top)
          );
          background: #202329;
        }

        .paisarule-settings-fullscreen-photo__title {
          font-size: 13px;
          font-weight: 700;
          overflow-wrap: anywhere;
          color: #ffffff;
        }

        .paisarule-settings-fullscreen-photo__close {
          flex-shrink: 0;
          width: 44px;
          height: 44px;
          display: grid;
          place-items: center;
          border: 1px solid #62666d;
          border-radius: 10px;
          background: #34383e;
          color: #ffffff;
          cursor: pointer;
        }

        .paisarule-settings-fullscreen-photo__body {
          flex: 1 1 auto;
          min-height: 0;
          min-width: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
          overflow: hidden;
        }

        .paisarule-settings-fullscreen-photo__image {
          display: block;
          width: 100%;
          height: 100%;
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
          border-radius: 0;
        }

        .paisarule-settings-fullscreen-photo__footer {
          flex: 0 0 auto;
          padding: 10px;
          padding-bottom: max(
            10px,
            env(safe-area-inset-bottom)
          );
          text-align: center;
          font-size: 12px;
          color: #d1d5db;
        }
      `}),(0,p.jsxs)(`header`,{className:`paisarule-settings-fullscreen-photo__header`,children:[(0,p.jsxs)(`span`,{className:`paisarule-settings-fullscreen-photo__title`,children:[`PAISARULE - `,t]}),(0,p.jsx)(`button`,{type:`button`,className:`paisarule-settings-fullscreen-photo__close`,"aria-label":`Close photo preview`,onClick:n,autoFocus:!0,children:(0,p.jsx)(l,{size:24,"aria-hidden":`true`})})]}),(0,p.jsx)(`div`,{className:`paisarule-settings-fullscreen-photo__body`,onClick:e=>{e.target===e.currentTarget&&n()},children:(0,p.jsx)(`img`,{className:`paisarule-settings-fullscreen-photo__image`,src:e,alt:t,draggable:!1})}),(0,p.jsx)(`footer`,{className:`paisarule-settings-fullscreen-photo__footer`,children:`Press ESC or close to return`})]}),document.body)}function x({photo:e,alt:t,index:n,disabled:r=!1,onRemove:i}){let[a,o]=(0,d.useState)(!1);return(0,p.jsxs)(`article`,{className:`finora-settings-photo-preview`,children:[(0,p.jsxs)(`div`,{className:`finora-settings-photo-preview__image-frame`,children:[(0,p.jsxs)(p.Fragment,{children:[(0,p.jsx)(`style`,{children:`
                img[aria-haspopup="dialog"] {
                  cursor: zoom-in;
                }
              `}),(0,p.jsx)(`img`,{role:`button`,tabIndex:0,"aria-label":`Open ${t} full screen`,"aria-haspopup":`dialog`,onClick:()=>o(!0),onKeyDown:e=>{(e.key===`Enter`||e.key===` `)&&(e.preventDefault(),o(!0))},className:`finora-settings-photo-preview__image`,src:e,alt:t}),a&&(0,p.jsx)(b,{photo:e,alt:t,onClose:()=>o(!1)})]}),(0,p.jsx)(`span`,{className:`finora-settings-photo-preview__number`,children:n+1})]}),(0,p.jsxs)(`button`,{type:`button`,className:`finora-settings-photo-preview__remove`,disabled:r,"aria-label":`Remove ${t}`,onClick:()=>i(n),children:[(0,p.jsx)(s,{className:`finora-settings-photo-preview__remove-icon`,"aria-hidden":`true`}),(0,p.jsx)(`span`,{className:`finora-settings-photo-preview__remove-label`,children:`Remove`})]})]})}function S({label:e,description:t,photos:n,maxPhotos:r,photoAltPrefix:o,disabled:s=!1,onChange:c,onError:l}){let[f,g]=(0,d.useState)(null),_=Math.max(0,r-n.length),b=_===0;function S(e){l?.(e)}async function C(e){let t=e.currentTarget,o=Array.from(t.files??[]);if(t.value=``,s||o.length===0)return;if(b){S(`A maximum of ${r} photos is allowed.`);return}let l=o.slice(0,_);if(o.length>_&&S(`Only ${_} more photo${_===1?``:`s`} can be added.`),l.length===0)return;let u=a(l.length===1?`Preparing Photo...`:`Preparing Photos...`);try{let e=[...n];for(let t of l)try{let n=await v(t);e.includes(n)||e.push(n)}catch(e){S(y(e))}e.length!==n.length&&c(e)}finally{i(u)}}function w(e){if(s||f!==null)return;let t=n[e];t!==void 0&&g({index:e,photo:t})}function T(){g(null)}function E(){let e=f;if(s||e===null||n[e.index]!==e.photo){g(null);return}g(null),c(n.filter((t,n)=>n!==e.index))}return(0,p.jsxs)(`section`,{className:`finora-settings-photo-field`,children:[(0,p.jsxs)(`div`,{className:`finora-settings-photo-field__header`,children:[(0,p.jsxs)(`div`,{className:`finora-settings-photo-field__heading`,children:[(0,p.jsx)(`h3`,{className:`finora-settings-photo-field__title`,children:e}),(0,p.jsx)(`p`,{className:`finora-settings-photo-field__description`,children:t})]}),(0,p.jsxs)(`span`,{className:`finora-settings-photo-field__count`,children:[n.length,` / `,r]})]}),n.length>0&&(0,p.jsx)(`div`,{className:`finora-settings-photo-field__grid`,children:n.map((e,t)=>(0,p.jsx)(x,{photo:e,alt:`${o} ${t+1}`,index:t,disabled:s,onRemove:w},`${t}-${e.slice(0,32)}`))}),(0,p.jsxs)(`div`,{className:`finora-settings-photo-field__actions`,children:[(0,p.jsxs)(`label`,{className:[`finora-settings-photo-field__upload`,s||b?`finora-settings-photo-field__upload--disabled`:``].filter(Boolean).join(` `),children:[(0,p.jsx)(u,{className:`finora-settings-photo-field__upload-icon`,"aria-hidden":`true`}),(0,p.jsx)(`span`,{className:`finora-settings-photo-field__upload-label`,children:b?`Photo Limit Reached`:n.length>0?`Add Photo`:`Upload Photos`}),(0,p.jsx)(`input`,{className:`finora-settings-photo-field__input`,type:`file`,accept:h,multiple:!0,disabled:s||b,onChange:e=>void C(e)})]}),(0,p.jsxs)(`span`,{className:`finora-settings-photo-field__helper`,children:[`JPG, PNG or WEBP • Up to `,r,` photos`]})]}),f!==null&&!s&&(0,p.jsx)(m,{onCancel:T,onConfirm:E})]})}export{S as t};