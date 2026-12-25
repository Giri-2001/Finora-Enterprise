const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./esm-DgyeS9WW.js","./rolldown-runtime-QTnfLwEv.js","./dist-HxONCgc5.js","./main-BkDrvww5.js","./jsx-runtime-DRF4vMFQ.js","./react-dom-CEVbmmCH.js","./provider-Cs2He6bt.js","./main-CUlZ3urE.css","./definitions-DlpntO5o.js","./esm-chHERP9z.js"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-QTnfLwEv.js";import{n as t,t as n}from"./jsx-runtime-DRF4vMFQ.js";import{t as r}from"./react-dom-CEVbmmCH.js";import{n as i}from"./provider-Cs2He6bt.js";import{t as a}from"./dist-HxONCgc5.js";import{l as o,t as s}from"./main-BkDrvww5.js";import{d as c,i as l}from"./authStore-CK8mAyrX.js";import{n as u,t as d}from"./finoraProcessing.service-bSR26MHB.js";import{t as f}from"./finoraDateTimeDisplay-Cr-PYwfH.js";import{t as p}from"./arrow-left-CE2yl1Pi.js";import{a as m,i as h,n as g,r as _,t as v}from"./CollectionHistory-D9gPdBuV.js";import{t as y}from"./calendar-j9ENTuFc.js";import{A as b,C as ee,D as x,E as S,M as C,N as w,O as T,S as te,T as E,_ as D,a as ne,b as re,c as O,d as ie,f as k,g as ae,h as oe,i as se,j as A,k as ce,l as j,m as M,n as le,o as ue,p as de,r as N,s as fe,t as pe,u as me,v as he,w as P,x as ge,y as F}from"./loansOffice.layout-3fRtjJ9M.js";import{t as _e}from"./download-DZ6aId0c.js";import{t as ve}from"./eye-B3sqgQ8c.js";import{n as ye,o as be}from"./loanService-LBTWMD3d.js";import{t as xe}from"./share-2-CFLR7PVQ.js";import{i as Se}from"./businessContextService-otneGilQ.js";import{r as Ce,t as I}from"./paisaruleCollectionRefresh.D521-CnQXs6lo.js";import{a as we,o as Te}from"./finoraDialog.service-C7OMXbNv.js";import{n as Ee}from"./finoraServerSettingsIdentity-CNf2SBRS.js";import{t as De}from"./StudioLayout-DiHOuZfF.js";import{r as Oe,t as ke}from"./accountsCloudLoanReader-Bw2fLNf9.js";import{n as Ae,t as je}from"./collectionReadMetadata.D521-Bsqu2sj8.js";import{t as Me}from"./paisaruleNativeReceiptBinding.T5-EGoRRm4H.js";import{t as Ne}from"./paisaruleBusinessFocusRefresh-Fzv_VTwn.js";var Pe=r(),L=e(t()),R=n();function z(e){let t=Number(e);return Number.isFinite(t)?Math.max(0,t):0}function B(e){return String(e??``).trim().toLowerCase()}function V(e){return`₹ ${z(e).toLocaleString(`en-IN`)}`}function H(e){if(!e)return`--`;let t=f(e);return t===`—`?e:t}function Fe(e){return B(e.status)===`preclosed`?0:Math.max(0,e.installmentAmount-e.paidAmount-e.waivedAmount)}function Ie(e){return typeof e==`number`&&Number.isFinite(e)&&e>=0?e:null}function Le(e){let t=Math.round(e.penaltyAmount*100);if(t===0)return(e.penaltyPaidAmount??0)===0&&(e.penaltyWaivedAmount??0)===0?0:null;if(e.penaltyPaidAmount===null||e.penaltyWaivedAmount===null)return null;let n=Math.round(e.penaltyPaidAmount*100),r=Math.round(e.penaltyWaivedAmount*100);return n+r>t?null:(t-n-r)/100}function Re(e){let t=B(e.status);if(t===`paid`||t===`overdue paid`||t===`preclosed`){let t=e.penaltyPaidAmount;return V(e.installmentAmount)+(t===null&&e.penaltyAmount>0?` (Penalty unverified)`:t!==null&&t>0?` + `+V(t):``)}let n=Fe(e),r=Le(e);return r===null?V(n)+` + Penalty unverified`:V(n)+(r>0?` + `+V(r):``)}function ze(e){let t=Le(e),n=Fe(e);return(t===null?`Contract balance `+V(n)+`; penalty unverified`:`Remaining payable `+V(n+t))+`; penalty assessed `+V(e.penaltyAmount)+`; penalty paid `+(e.penaltyPaidAmount===null?`Not recorded`:V(e.penaltyPaidAmount))+`; penalty waived `+(e.penaltyWaivedAmount===null?`Not recorded`:V(e.penaltyWaivedAmount))}function Be(e){let t=B(e);return t===`overdue paid`?`OVERDUE PAID`:t===`preclosed`?`PRECLOSED`:t===`paid`?`PAID`:t===`overdue`?`OVERDUE`:t===`partial`?`PARTIAL`:String(e||`Pending`).toUpperCase()}function Ve({loanId:e,receiptSnapshot:t,historical:n=!1}){let[r,i]=(0,L.useState)([]),[a,o]=(0,L.useState)(!0),[s,c]=(0,L.useState)(``);(0,L.useEffect)(()=>{if(n){if(i([]),o(!1),c(``),!e||!t?.scheduleAvailable||!Array.isArray(t.installments)||t.installments.length===0){c(`Historical EMI snapshot is not available.`);return}try{let e=new Set,n=t.installments.map(t=>{if(!Number.isSafeInteger(t.number)||t.number<=0||e.has(t.number)||typeof t.dueDate!=`string`||typeof t.status!=`string`||![t.amount,t.paidAmount,t.waivedAmount,t.penaltyAmount].every(e=>typeof e==`number`&&Number.isFinite(e)&&e>=0))throw Error(`HISTORICAL_EMI_SNAPSHOT_INVALID`);return e.add(t.number),{installmentNumber:t.number,dueDate:t.dueDate,installmentAmount:t.amount,paidAmount:t.paidAmount,waivedAmount:t.waivedAmount,penaltyAmount:t.penaltyAmount,penaltyPaidAmount:Ie(t.penaltyPaidAmount),penaltyWaivedAmount:Ie(t.penaltyWaivedAmount),status:t.status}});n.sort((e,t)=>e.installmentNumber-t.installmentNumber),i(n)}catch{i([]),c(`Unable to verify the saved EMI snapshot.`)}return}let r=!1;async function a(){let t=String(e??``).trim();if(!t){r||(i([]),c(``),o(!1));return}o(!0),c(``);try{let e=await ye(t);if(r)return;let n=(Array.isArray(e?.schedule)?e.schedule:[]).map(e=>({installmentNumber:z(e.installmentNumber),dueDate:String(e.dueDate??``),installmentAmount:z(e.installmentAmount),paidAmount:z(e.paidAmount),waivedAmount:z(e.waivedAmount),penaltyAmount:z(e.penaltyAmount),penaltyPaidAmount:Ie(e.penaltyPaidAmount),penaltyWaivedAmount:Ie(e.penaltyWaivedAmount),status:String(e.status??`Pending`),receiptNumber:String(e.receiptNumber??``),paidDate:String(e.paidDate??``)})).filter(e=>e.installmentNumber>0).sort((e,t)=>e.installmentNumber-t.installmentNumber);i(n)}catch(e){console.error(`PAISARULE VIEW EMI SCHEDULE LOAD ERROR:`,e),r||(i([]),c(`Unable to load the EMI schedule for this loan.`))}finally{r||o(!1)}}a();function s(){a()}return window.addEventListener(`FINORA_LOAN_UPDATED`,s),window.addEventListener(`FINORA_COLLECTION_UPDATED`,s),()=>{r=!0,window.removeEventListener(`FINORA_LOAN_UPDATED`,s),window.removeEventListener(`FINORA_COLLECTION_UPDATED`,s)}},[e,n,t]);let l=(0,L.useMemo)(()=>r.reduce((e,t)=>e+Fe(t),0),[r]);return(0,R.jsxs)(`section`,{"aria-label":`EMI Schedule`,style:g.section,children:[(0,R.jsx)(`div`,{style:g.header,children:(0,R.jsxs)(`div`,{style:g.headerTitle,children:[(0,R.jsx)(m,{"aria-hidden":`true`,style:g.headerIcon}),(0,R.jsxs)(`div`,{style:g.headerContent,children:[(0,R.jsx)(`h2`,{style:g.title,children:`EMI SCHEDULE`}),(0,R.jsx)(`p`,{style:g.subtitle,children:n?`Installment schedule captured at the time of this collection.`:`Authoritative persisted installment schedule for this loan.`})]})]})}),a?(0,R.jsx)(`div`,{style:h.loadingSchedule,children:`Loading EMI schedule...`}):s?(0,R.jsx)(`div`,{style:h.errorSchedule,children:s}):r.length===0?(0,R.jsx)(`div`,{style:h.emptySchedule,children:`No EMI schedule is stored for this loan.`}):(0,R.jsxs)(`div`,{style:{...h.schedule,overflow:`auto`},children:[(0,R.jsxs)(`div`,{style:{...h.scheduleTableHeader,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,R.jsx)(`span`,{children:`EMI`}),(0,R.jsx)(`span`,{children:`DUE DATE`}),(0,R.jsx)(`span`,{children:`AMOUNT`}),(0,R.jsx)(`span`,{children:`STATUS`})]}),(0,R.jsxs)(`div`,{style:h.scheduleTable,children:[r.map(e=>{let t=B(e.status),n={...h.status,...t===`paid`||t===`overdue paid`?h.statusPaid:t===`preclosed`?h.statusPreclosed:t===`overdue`?h.statusOverdue:h.statusPending},r=Re(e);return(0,R.jsxs)(`div`,{style:{...h.scheduleTableRow,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,R.jsxs)(`span`,{style:{...h.emiName,fontSize:`12px`},children:[`EMI`,` `,e.installmentNumber]}),(0,R.jsx)(`span`,{style:{...h.scheduleTableCell,fontSize:`12px`},children:H(e.dueDate)}),(0,R.jsx)(`strong`,{style:{...h.emiAmount,fontSize:`14px`},title:ze(e),children:r}),(0,R.jsx)(`span`,{style:{...n,fontSize:`9px`},children:Be(e.status)})]},e.installmentNumber)}),(0,R.jsxs)(`div`,{style:{...h.emiTotalRow,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,R.jsx)(`strong`,{style:{...h.emiTotalLabel,fontSize:`12px`},children:`CONTRACT BALANCE`}),(0,R.jsx)(`span`,{}),(0,R.jsx)(`strong`,{style:{...h.emiTotalAmount,fontSize:`14px`},children:V(l)}),(0,R.jsx)(`span`,{})]})]})]})]})}function He(e){return String(e??``).replace(/^FIN-(CUS|LOAN|RCP|COL)-/i,`PAISA-$1-`)}function Ue(e){return typeof e==`number`&&Number.isFinite(e)?e:0}function U(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,maximumFractionDigits:0}).format(Ue(e))}function We(e){return e==null||String(e).trim()===``?`--`:String(e)}function Ge(e){if(!e)return`--`;let t=f(e);return t===`—`?`--`:t}function Ke(e){if(typeof e!=`string`||!/(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(e))return`Not available`;let t=new Date(e);if(!Number.isFinite(t.getTime()))return`Not available`;let n=new Intl.DateTimeFormat(`en-GB`,{timeZone:`Asia/Kolkata`,calendar:`gregory`,numberingSystem:`latn`,year:`numeric`,month:`2-digit`,day:`2-digit`,weekday:`short`,hour:`2-digit`,minute:`2-digit`,hourCycle:`h12`}).formatToParts(t),r=e=>n.find(t=>t.type===e)?.value??``,i=r(`day`),a=r(`month`),o=r(`year`),s=r(`hour`).padStart(2,`0`),c=r(`minute`),l=r(`dayPeriod`).toUpperCase(),u=r(`weekday`).toUpperCase();return i+`-`+a+`-`+o+` : `+s+`:`+c+` `+l+` : `+u}function qe(e){return e.collectionType===`emi`||e.selectedEmiNumbers?.length?`EMI Collection`:(e.collectionType,`Manual Collection`)}function Je({collection:e,loanDocuments:t=[],onBack:n}){let{theme:r}=i(),a={"--finora-theme-background-page":r.colors.background.page,"--finora-theme-background-surface":r.colors.background.surface,"--finora-theme-background-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-text-primary":r.colors.text.primary,"--finora-theme-text-secondary":r.colors.text.secondary,"--finora-theme-text-muted":r.colors.text.muted,"--finora-theme-border-default":r.colors.border.default,"--finora-theme-border-strong":r.colors.border.strong,"--finora-theme-brand-primary":r.colors.brand.primary,"--finora-theme-brand-accent-soft":r.colors.brand.accentSoft,"--finora-theme-success":r.colors.status.success,"--finora-theme-success-soft":r.colors.status.successSoft},o=Ae(e),s=Array.isArray(e.selectedEmiNumbers)&&e.selectedEmiNumbers.length===0;function c(e){return(o?.allocations.reduce((t,n)=>t+Math.round(n[e]*100),0)??0)/100}function l(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,minimumFractionDigits:0,maximumFractionDigits:2}).format(e)}let u=e.selectedEmiNumbers?.length?e.selectedEmiNumbers.join(`, `):`No EMI selected`;return(0,R.jsxs)(`main`,{className:`finora-view-collection-page`,style:{...ee,...a},children:[(0,R.jsxs)(`header`,{className:`finora-view-collection-header`,style:he,children:[(0,R.jsxs)(`div`,{style:D,children:[(0,R.jsx)(`button`,{type:`button`,onClick:n,style:de,children:`← Back`}),(0,R.jsxs)(`div`,{children:[(0,R.jsx)(`h1`,{style:A,children:`View Collection Details`}),(0,R.jsx)(`p`,{style:b,children:`Read-only persisted collection transaction.`})]})]}),(0,R.jsx)(`span`,{style:P,children:He(e.receiptNumber)||`No Receipt`})]}),(0,R.jsxs)(`div`,{className:`finora-view-collection-grid`,style:oe,children:[(0,R.jsxs)(`div`,{style:M,children:[(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Customer Information`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Customer Name`,value:e.customerName}),(0,R.jsx)(W,{label:`Customer ID`,value:He(e.customerId)}),(0,R.jsx)(W,{label:`Phone Number`,value:e.customerPhone}),(0,R.jsx)(W,{label:`Collection Type`,value:qe(e)})]})]}),(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Loan Information`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Loan Number`,value:He(e.loanNumber)}),(0,R.jsx)(W,{label:`Loan Date`,value:Ge(e.loanDate)}),(0,R.jsx)(W,{label:`Original Principal`,value:typeof e.loanAmount==`number`&&e.loanAmount>0?U(e.loanAmount):`Not recorded`}),(0,R.jsx)(W,{label:`Interest Rate`,value:typeof e.loanInterestRate==`number`&&Number.isFinite(e.loanInterestRate)?`${e.loanInterestRate}%`:`Not recorded`})]})]}),(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Payment Details`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Collected Amount`,value:U(e.paymentAmount),amount:!0}),(0,R.jsx)(W,{label:`Payment Method`,value:e.paymentMethod?.toUpperCase()}),(0,R.jsx)(W,{label:`Reference Number`,value:e.paymentReference}),(0,R.jsx)(W,{label:`Receipt Date`,value:Ge(e.receiptDate)})]})]}),(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Remarks`}),(0,R.jsx)(`div`,{style:E,children:e.remarks?.trim()?e.remarks:`No remarks recorded for this collection.`})]})]}),(0,R.jsxs)(`div`,{style:M,children:[(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`EMI Information`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Selected EMI Numbers`,value:u}),o&&(0,R.jsxs)(R.Fragment,{children:[(0,R.jsx)(W,{label:`Allocated EMI Numbers`,value:o.allocatedEmiNumbers.map(e=>String(e).padStart(2,`0`)).join(`, `)}),(0,R.jsx)(W,{label:`Allocated EMI Scheduled Amount`,value:l(c(`scheduledAmount`))})]}),(0,R.jsx)(W,{label:`Selected EMI Scheduled Amount`,value:e.receiptSnapshot?.scheduleAvailable&&e.selectedEmiNumbers?.length&&e.selectedEmiNumbers.every(t=>e.receiptSnapshot?.installments.some(e=>e.number===t&&Number.isFinite(e.amount)))?U(e.receiptSnapshot.installments.filter(t=>e.selectedEmiNumbers?.includes(t.number)).reduce((e,t)=>e+t.amount,0)):s?`Not applicable`:`Not recorded`}),o&&(0,R.jsxs)(R.Fragment,{children:[(0,R.jsx)(W,{label:`Future Due (Allocated, Before Payment)`,value:l(o.futureDueBefore)}),(0,R.jsx)(W,{label:`Remaining Allocated Payable`,value:l(c(`emiRemaining`)+c(`penaltyRemaining`))})]})]})]}),(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Settlement Details`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Penalty Received`,value:U(e.penaltyAmount)}),o&&(0,R.jsx)(W,{label:`Remaining Allocated Penalty`,value:l(c(`penaltyRemaining`))}),(0,R.jsx)(W,{label:`Discount`,value:U(e.discountAmount)}),(0,R.jsx)(W,{label:`EMI Waiver`,value:typeof e.emiWaiverAmount==`number`&&typeof e.penaltyWaiverAmount==`number`&&Number.isFinite(e.emiWaiverAmount)&&Number.isFinite(e.penaltyWaiverAmount)&&e.emiWaiverAmount>=0&&e.penaltyWaiverAmount>=0&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100)?U(e.emiWaiverAmount):`Not recorded`}),(0,R.jsx)(W,{label:`Penalty Waiver`,value:typeof e.emiWaiverAmount==`number`&&typeof e.penaltyWaiverAmount==`number`&&Number.isFinite(e.emiWaiverAmount)&&Number.isFinite(e.penaltyWaiverAmount)&&e.emiWaiverAmount>=0&&e.penaltyWaiverAmount>=0&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100)?U(e.penaltyWaiverAmount):`Not recorded`}),(0,R.jsx)(W,{label:`Advance Adjustment`,value:U(e.advanceAdjustment)}),(0,R.jsx)(W,{label:`Outstanding`,value:U(e.outstandingBalance),amount:!0})]})]}),(0,R.jsxs)(`section`,{style:x,children:[(0,R.jsx)(`h2`,{style:T,children:`Receipt & Audit`}),(0,R.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:F,children:[(0,R.jsx)(W,{label:`Receipt Number`,value:He(e.receiptNumber)}),(0,R.jsxs)(`div`,{style:re,children:[(0,R.jsx)(`span`,{style:ge,children:`Status`}),(0,R.jsx)(`span`,{style:ce,children:e.status})]}),(0,R.jsx)(W,{label:`Updated At`,value:Ke(e.updatedAt)}),(0,R.jsx)(W,{label:`Generated At`,value:Ke(e.createdAt)})]})]})]})]}),(0,R.jsx)(`div`,{style:te,children:(0,R.jsx)(_,{documents:t,loanId:e?.loanId??``,customerId:e?.customerId??``})}),(0,R.jsx)(`div`,{style:te,children:(0,R.jsx)(Ve,{loanId:e.loanId,receiptSnapshot:e.receiptSnapshot,historical:!0},e.receiptNumber)}),(0,R.jsx)(`div`,{style:te,children:(0,R.jsx)(v,{loanId:e.loanId})}),(0,R.jsx)(`footer`,{style:ae,children:(0,R.jsx)(`button`,{type:`button`,onClick:n,style:de,children:`← Back to Collections Office`})}),(0,R.jsx)(`style`,{children:S})]})}function W({label:e,value:t,amount:n=!1}){return(0,R.jsxs)(`div`,{style:re,children:[(0,R.jsx)(`span`,{style:ge,children:e}),(0,R.jsx)(`span`,{style:n?k:C,children:We(t)})]})}var G={background:`var(--finora-theme-background-page, var(--finora-theme-page, #0B1220))`,surface:`var(--finora-theme-background-surface, var(--finora-theme-surface, #111C2E))`,surfaceMuted:`var(--finora-theme-background-surface-muted, var(--finora-theme-surface-muted, #142238))`,textPrimary:`var(--finora-theme-text-primary, #FFFFFF)`,textSecondary:`var(--finora-theme-text-secondary, #CBD5E1)`,textMuted:`var(--finora-theme-text-muted, #94A3B8)`,textInverse:`var(--finora-theme-text-inverse, #FFFFFF)`,border:`var(--finora-theme-border-default, rgba(148,163,184,0.16))`,borderStrong:`var(--finora-theme-border-strong, rgba(148,163,184,0.30))`,primary:`var(--finora-theme-brand-primary, #C9A227)`,accentSoft:`var(--finora-theme-brand-accent-soft, rgba(201,162,39,0.12))`,success:`var(--finora-theme-success, #34D399)`,successSoft:`var(--finora-theme-success-soft, rgba(16,185,129,0.10))`,info:`var(--finora-theme-info, #60A5FA)`,infoSoft:`var(--finora-theme-info-soft, rgba(96,165,250,0.10))`,warning:`var(--finora-theme-warning, #F59E0B)`,warningSoft:`var(--finora-theme-warning-soft, rgba(245,158,11,0.10))`,shadow:`var(--finora-theme-overlay-shadow, rgba(0,0,0,0.18))`},K=`4% 18% 12% 18% 5% 11% 11% 8% 8% 5%`,Ye={fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,width:`100%`,minWidth:0,minHeight:`100%`,boxSizing:`border-box`,padding:`28px 24px 40px`,background:G.background,color:G.textPrimary},Xe={display:`flex`,alignItems:`flex-start`,justifyContent:`space-between`,gap:`20px`,marginBottom:`18px`},Ze={minWidth:0},Qe={margin:0,color:G.textPrimary,fontSize:`24px`,fontWeight:750,lineHeight:1.15,letterSpacing:`-0.02em`},$e={margin:`7px 0 0`,color:G.textMuted,fontSize:`14px`,fontWeight:450,lineHeight:1.4},q={flexShrink:0,minHeight:`38px`,padding:`0 18px`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,gap:`7px`,border:`1px solid ${G.borderStrong}`,borderRadius:`9px`,background:G.primary,color:G.textInverse,fontSize:`13px`,fontWeight:750,cursor:`pointer`,boxShadow:`0 7px 18px ${G.shadow}`,whiteSpace:`nowrap`},et={display:`grid`,gridTemplateColumns:`repeat(5, minmax(0, 1fr))`,gap:`14px`,width:`100%`,marginBottom:`20px`},tt={minWidth:0,minHeight:`80px`,boxSizing:`border-box`,padding:`16px`,border:`1px solid ${G.border}`,borderRadius:`10px`,background:G.surface,boxShadow:`0 6px 18px ${G.shadow}`},nt={display:`block`,marginBottom:`8px`,color:G.textMuted,fontSize:`14px`,fontWeight:550,lineHeight:1.2},rt={display:`block`,color:G.textPrimary,fontSize:`20px`,fontWeight:750,lineHeight:1.1},it={width:`100%`,minWidth:0,boxSizing:`border-box`,overflow:`hidden`,border:`1px solid ${G.border}`,borderRadius:`12px`,background:G.surface,boxShadow:`0 10px 28px ${G.shadow}`},at={display:`flex`,alignItems:`center`,justifyContent:`space-between`,gap:`14px`,minHeight:`58px`,boxSizing:`border-box`,padding:`0 14px`,borderBottom:`1px solid ${G.border}`,background:`
    linear-gradient(
      90deg,
      ${G.surfaceMuted},
      ${G.surface}
    )
  `},ot={display:`flex`,alignItems:`center`,gap:`8px`,color:G.textPrimary,fontSize:`15px`,fontWeight:750,lineHeight:1.2},st={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`7px`,minWidth:0,flexWrap:`nowrap`},ct={width:`auto`,margin:0,padding:0,border:`none`,background:`transparent`},lt={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`7px`,padding:0,flexWrap:`nowrap`},ut={display:`flex`,flexDirection:`row`,alignItems:`center`,gap:`5px`,minWidth:0},dt={color:G.textMuted,fontSize:`12px`,fontWeight:650,whiteSpace:`nowrap`},J={height:`31px`,boxSizing:`border-box`,padding:`0 8px`,border:`1px solid ${G.border}`,borderRadius:`7px`,outline:`none`,background:G.background,color:G.textPrimary,fontSize:`13px`,fontWeight:550},ft={...J,width:`90px`,cursor:`pointer`};({...J});var pt={display:`flex`,alignItems:`center`,gap:`6px`,marginLeft:`1px`},mt={minHeight:`31px`,padding:`0 9px`,border:`1px solid ${G.border}`,borderRadius:`7px`,background:G.surfaceMuted,color:G.textSecondary,fontSize:`12px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`},ht={minHeight:`31px`,padding:`0 11px`,border:`1px solid ${G.primary}`,borderRadius:`7px`,background:G.primary,color:G.textInverse,fontSize:`12px`,fontWeight:700,cursor:`pointer`,whiteSpace:`nowrap`},gt={minHeight:`31px`,padding:`0 10px`,border:`1px solid ${G.border}`,borderRadius:`7px`,background:G.surfaceMuted,color:G.textSecondary,fontSize:`12px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`},_t={display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minHeight:`31px`,padding:`0 9px`,border:`1px solid ${G.borderStrong}`,borderRadius:`999px`,background:G.successSoft,color:G.success,fontSize:`12px`,fontWeight:700,whiteSpace:`nowrap`},vt={width:`100%`,minWidth:`1080px`,overflowX:`auto`},yt={display:`grid`,gridTemplateColumns:K,alignItems:`center`,width:`100%`,minHeight:`34px`,boxSizing:`border-box`,padding:`0 12px`,borderBottom:`1px solid ${G.border}`,background:G.surfaceMuted},bt={minWidth:0,padding:`0 7px`,boxSizing:`border-box`,color:G.textMuted,fontSize:`12px`,fontWeight:650,lineHeight:1.2,textAlign:`left`,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`},xt={...bt,textAlign:`right`},St={...bt,textAlign:`center`},Ct={width:`100%`},wt={display:`grid`,gridTemplateColumns:K,alignItems:`center`,width:`100%`,minHeight:`64px`,boxSizing:`border-box`,padding:`0 12px`,borderBottom:`1px solid ${G.border}`,background:G.surface},Tt={minWidth:0,padding:`7px`,boxSizing:`border-box`,color:G.textSecondary,fontSize:`14px`,fontWeight:550,lineHeight:1.25,overflow:`hidden`,textOverflow:`ellipsis`},Et={...Tt,textAlign:`right`},Dt={...Tt,display:`flex`,alignItems:`center`,justifyContent:`center`,textAlign:`center`},Ot={...Dt,fontSize:`14px`,fontWeight:700},kt={display:`flex`,flexDirection:`column`,minWidth:0,gap:`3px`},At={color:G.textPrimary,fontSize:`14px`,fontWeight:750,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`};G.textMuted;var jt={color:G.textPrimary,fontSize:`14px`,fontWeight:700,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`},Mt={marginTop:`4px`,color:G.textMuted,fontSize:`13px`,fontWeight:500,whiteSpace:`nowrap`},Nt={display:`flex`,flexDirection:`column`,minWidth:0,gap:`3px`},Pt={color:G.textPrimary,fontSize:`13px`,fontWeight:750,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`};G.textMuted;var Ft={color:G.textPrimary,fontSize:`14px`,fontWeight:700,whiteSpace:`nowrap`},It={display:`inline-block`,padding:`3px 7px`,borderRadius:`6px`,background:G.successSoft,color:G.success,fontSize:`14px`,fontWeight:750,whiteSpace:`nowrap`};function Lt(e){let t=e===`EMI`;return{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minWidth:`58px`,minHeight:`24px`,padding:`0 9px`,border:`1px solid ${t?G.primary:G.borderStrong}`,borderRadius:`999px`,background:t?G.accentSoft:G.surfaceMuted,color:t?G.primary:G.textSecondary,fontSize:`11px`,fontWeight:700,whiteSpace:`nowrap`}}function Rt(e){let t=String(e??``).trim().toUpperCase()===`APPROVED`;return{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minWidth:`62px`,minHeight:`24px`,padding:`0 9px`,border:`1px solid ${t?G.success:G.borderStrong}`,borderRadius:`999px`,background:t?G.successSoft:G.surfaceMuted,color:t?G.success:G.textMuted,fontSize:`11px`,fontWeight:700,whiteSpace:`nowrap`}}var zt={minHeight:`28px`,padding:`0 9px`,border:`1px solid ${G.borderStrong}`,borderRadius:`6px`,background:G.accentSoft,color:G.primary,fontSize:`11px`,fontWeight:750,cursor:`pointer`,whiteSpace:`nowrap`},Bt={minHeight:`250px`,display:`flex`,flexDirection:`column`,alignItems:`center`,justifyContent:`center`,padding:`36px 24px`,boxSizing:`border-box`,textAlign:`center`,background:G.surface},Vt={color:G.textPrimary,fontSize:`15px`,fontWeight:750},Ht={maxWidth:`560px`,marginTop:`8px`,color:G.textMuted,fontSize:`12px`,lineHeight:1.45},Ut={marginTop:`16px`,minHeight:`38px`,padding:`0 17px`,border:`1px solid ${G.borderStrong}`,borderRadius:`8px`,background:G.primary,color:G.textInverse,fontSize:`12px`,fontWeight:750,cursor:`pointer`},Wt={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,minHeight:`36px`,padding:`0 14px`,borderTop:`1px solid ${G.border}`,background:G.surface,boxSizing:`border-box`},Gt={color:G.textMuted,fontSize:`11px`,fontWeight:550},Kt={width:`100%`,minWidth:0,minHeight:`46px`,boxSizing:`border-box`,padding:`7px 14px`,display:`flex`,alignItems:`center`,justifyContent:`space-between`,gap:`12px`,borderTop:`1px solid ${G.border}`,background:G.surface},qt={color:G.textMuted,fontSize:`11px`,fontWeight:550,whiteSpace:`nowrap`},Jt={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`5px`,flexWrap:`wrap`},Yt={minWidth:`58px`,minHeight:`30px`,padding:`0 9px`,border:`1px solid ${G.border}`,borderRadius:`7px`,background:G.surfaceMuted,color:G.textSecondary,fontSize:`10px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`};function Xt(e){return{minWidth:`30px`,minHeight:`30px`,padding:`0 7px`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,border:`1px solid ${e?G.primary:G.border}`,borderRadius:`7px`,background:e?G.primary:G.surfaceMuted,color:e?G.textInverse:G.textSecondary,fontSize:`10px`,fontWeight:e?750:650,cursor:`pointer`}}var Zt={minWidth:`22px`,color:G.textMuted,fontSize:`11px`,fontWeight:700,textAlign:`center`};function Qt({collection:e,index:t,tokens:n,formatCurrency:r,formatDate:a,getCollectionType:o,onView:s,closedHighlight:c}){let{theme:l}=i(),u=o(e),d={color:l.colors.text.muted,fontSize:`${n.typography.mobileLabel+ +(n.viewport===`mobile`)}px`,fontWeight:650,lineHeight:1.2,textTransform:`uppercase`,letterSpacing:`0.02em`},f={color:l.colors.text.primary,fontSize:`${n.typography.mobileValue+ +(n.viewport===`mobile`)}px`,fontWeight:650,lineHeight:1.35,minWidth:0,overflowWrap:`anywhere`},p={...f,color:l.colors.text.secondary},m=e=>{if(n.viewport!==`mobile`)return e;let t=e.fontSize;if(typeof t==`number`)return{...e,fontSize:t+1};if(typeof t==`string`){let n=/^(\d+(?:\.\d+)?)px$/.exec(t);if(n)return{...e,fontSize:`${Number(n[1])+1}px`}}return e},h={...N(n),borderTop:`1px solid ${l.colors.border.subtle}`,background:c?l.colors.status.dangerSoft:l.colors.background.surface,...c?{borderBottom:`1px solid ${l.colors.status.danger}`,boxShadow:`inset 3px 0 0 ${l.colors.status.danger}`}:{}},g=()=>({...le(n),borderBottom:n.layout.mobileFieldSeparator?`1px solid ${l.colors.border.subtle}`:void 0}),_=(e,t,n,r=!1)=>(0,R.jsxs)(`div`,{style:g(),children:[(0,R.jsx)(`div`,{style:d,children:e}),(0,R.jsx)(`div`,{style:r?p:f,children:t})]},n),v=[_(`S.No.`,t+1,`serial`,!0),_(`Receipt`,(0,R.jsx)(`div`,{style:kt,children:(0,R.jsx)(`div`,{style:{...m(At),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:String(e.receiptNumber||`--`).replace(/^FIN-RCP-/i,`PAISA-RCP-`)})}),`receipt`),_(`Customer`,(0,R.jsxs)(`div`,{children:[(0,R.jsx)(`div`,{style:{...m(jt),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:e.customerName||`--`}),(0,R.jsx)(`div`,{style:{...m(Mt),whiteSpace:`normal`},children:e.customerPhone||`--`})]}),`customer`),_(`Loan`,(0,R.jsx)(`div`,{style:Nt,children:(0,R.jsx)(`div`,{style:{...m(Pt),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:String(e.loanNumber||`--`).replace(/^FIN-LOAN-/i,`PAISA-LOAN-`)})}),`loan`),_(`Type`,(0,R.jsx)(`span`,{style:m(Lt(u)),children:u===`EMI`?`EMI`:`Manual`}),`type`),_(`Collected`,(0,R.jsx)(`span`,{style:m(Ft),children:r(e.paymentAmount)}),`amount`),_(`Outstanding`,(0,R.jsx)(`span`,{style:m(It),children:r(e.outstandingBalance)}),`outstanding`),_(`Collection Date`,a(e.receiptDate||e.createdAt),`date`,!0),_(`Status`,(0,R.jsx)(`span`,{style:m(Rt(e.status)),children:e.status}),`status`),_(`View`,(0,R.jsx)(`button`,{type:`button`,onClick:()=>s(e),style:{...m(zt),minHeight:`32px`,padding:`0 12px`},children:`View Collection`}),`view`)];if(n.viewport===`mobile`)return(0,R.jsx)(`article`,{style:h,children:v});let y=[];for(let e=0;e<v.length;e+=2)y.push((0,R.jsxs)(`div`,{style:j(n),children:[v[e],v[e+1]??null]},`row-${e}`));return(0,R.jsx)(`article`,{style:h,children:y})}function Y(e){return String(e??``).replace(/^FIN-(CUS|LOAN|RCP|COL)-/i,`PAISA-$1-`)}function $t(e){return String(e??``).replace(/^FIN-(RCP|LOAN)-/i,`PAISA-$1-`)}var en=`FINORA_V2_OPEN_COLLECTION_STUDIO`,tn=10;function X(e){return typeof e==`number`&&Number.isFinite(e)?e:0}function Z(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,maximumFractionDigits:0}).format(X(e)).replace(/^\u20B9\s*/,`₹ `)}function nn(e){if(!e)return`--`;let t=new Date(e);return Number.isNaN(t.getTime())?`--`:`${String(t.getDate()).padStart(2,`0`)}/${String(t.getMonth()+1).padStart(2,`0`)}/${t.getFullYear()}`}function rn(e){if(!e)return``;if(/^\d{4}-\d{2}-\d{2}$/.test(e))return e;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,`0`)}-${String(t.getDate()).padStart(2,`0`)}`}function an(e){return e.receiptDate||e.createdAt||e.updatedAt||``}function on(e){return Array.isArray(e.selectedEmiNumbers)&&e.selectedEmiNumbers.length>0||e.collectionType===`emi`?`EMI`:`MANUAL`}function sn(e){let t=[e.updatedAt,e.createdAt,e.receiptDate];for(let e of t){if(!e)continue;let t=new Date(e).getTime();if(Number.isFinite(t))return t}return 0}function cn(){return(0,R.jsx)(`svg`,{width:`15`,height:`15`,viewBox:`0 0 24 24`,fill:`none`,"aria-hidden":`true`,children:(0,R.jsx)(`path`,{d:`M12 5v14M5 12h14`,stroke:`currentColor`,strokeWidth:`2`,strokeLinecap:`round`})})}function ln(e){if(!e)return;let t=e.parentElement;for(;t;){let e=window.getComputedStyle(t).overflowY;/^(auto|scroll|overlay|hidden)$/.test(e)&&t.scrollTop!==0&&(t.scrollTop=0),t=t.parentElement}let n=document.scrollingElement;n&&n.scrollTop!==0&&(n.scrollTop=0)}function Q({collectionCreateDisabled:e,collectionCreateTitle:t}){let n=c(l()?.businessDate)??``,{theme:r}=i(),{tokens:f}=ie(),m={"--finora-theme-background-page":r.colors.background.page,"--finora-theme-page":r.colors.background.page,"--finora-theme-background-surface":r.colors.background.surface,"--finora-theme-surface":r.colors.background.surface,"--finora-theme-background-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-text-primary":r.colors.text.primary,"--finora-theme-text-secondary":r.colors.text.secondary,"--finora-theme-text-muted":r.colors.text.muted,"--finora-theme-text-inverse":r.colors.text.inverse,"--finora-theme-border-default":r.colors.border.default,"--finora-theme-border-strong":r.colors.border.strong,"--finora-theme-brand-primary":r.colors.brand.primary,"--finora-theme-brand-accent-soft":r.colors.brand.accentSoft,"--finora-theme-success":r.colors.status.success,"--finora-theme-success-soft":r.colors.status.successSoft,"--finora-theme-info":r.colors.status.info,"--finora-theme-info-soft":r.colors.status.infoSoft,"--finora-theme-warning":r.colors.status.warning,"--finora-theme-warning-soft":r.colors.status.warningSoft,"--finora-theme-overlay-shadow":r.colors.overlay.shadow},h={...Ye,...se(f),...m},g={...Xe,...me(f)},_={...et,...O(f),...f.viewport!==`mobile`&&f.viewport!==`tablet`?{gridTemplateColumns:`repeat(5, minmax(0, 1fr))`}:{}},v={...tt,...fe(f)},b={...lt,...pe(f)},ee={...at,...ue(f),paddingTop:f.viewport===`mobile`?`18px`:f.viewport===`tablet`?`8px`:void 0,paddingBottom:f.viewport===`mobile`?`12px`:f.viewport===`tablet`?`8px`:void 0},x={...st,...ne(f),width:f.viewport===`mobile`||f.viewport===`tablet`?`100%`:void 0},[S,C]=(0,L.useState)([]),[T,te]=(0,L.useState)([]),[E,D]=(0,L.useState)(null),[re,k]=(0,L.useState)(!0),[ae,oe]=(0,L.useState)(!1),[A,ce]=(0,L.useState)(1),[j,M]=(0,L.useState)(1),[le,de]=(0,L.useState)(`ALL`),[N,he]=(0,L.useState)(``),[P,ge]=(0,L.useState)(``),[F,ye]=(0,L.useState)(`ALL`),[Se,Ee]=(0,L.useState)(``),[Ae,z]=(0,L.useState)(``),B=(0,L.useCallback)(async(e=!1)=>{e?oe(!0):k(!0);try{let e=Ce(),[t,n]=await Promise.all([Oe(),ke()]);I(e),te(n);let r=await je(t,n);I(e);let i=[...r].sort((e,t)=>sn(t)-sn(e));C(i),D(e=>{if(!e)return null;let t=e;return i.find(n=>{let r=n;return t.id&&r.id?t.id===r.id:n.receiptNumber===e.receiptNumber&&n.loanId===e.loanId})??e})}catch(e){console.error(`FINORA COLLECTIONS OFFICE LOAD ERROR:`,e),C([]),te([])}finally{k(!1),oe(!1)}},[]);(0,L.useEffect)(()=>{B()},[B]),(0,L.useEffect)(()=>{let e=!1,t=!1,n=()=>{t||e||(e=!0,queueMicrotask(()=>{e=!1,t||B(!0)}))};window.addEventListener(`FINORA_COLLECTION_UPDATED`,n),window.addEventListener(`FINORA_LOAN_UPDATED`,n),window.addEventListener(`online`,n);let r=Ne(n);return()=>{t=!0,window.removeEventListener(`FINORA_COLLECTION_UPDATED`,n),window.removeEventListener(`FINORA_LOAN_UPDATED`,n),window.removeEventListener(`online`,n),r()}},[B]);let V=r.id===`royal-navy`||r.id===`amethyst`||r.id===`emerald`,[H,Fe]=(0,L.useState)(()=>window.sessionStorage.getItem(`finora:receipt-page:collections`)===`1`),[Ie,Le]=(0,L.useState)(``),[Re,ze]=(0,L.useState)(``),[Be,Ve]=(0,L.useState)(``),[He,Ue]=(0,L.useState)(``),[U,We]=(0,L.useState)(``),[Ge,Ke]=(0,L.useState)(!1);(0,L.useEffect)(()=>{let e=()=>{mn(),Ue(``),We(``)};return window.addEventListener(`FINORA_COLLECTION_UPDATED`,e),window.addEventListener(`FINORA_LOAN_UPDATED`,e),H||e(),()=>{mn(),window.removeEventListener(`FINORA_COLLECTION_UPDATED`,e),window.removeEventListener(`FINORA_LOAN_UPDATED`,e)}},[H]);let[qe,W]=(0,L.useState)(H);(0,L.useEffect)(()=>{qe!==H&&(W(H),H&&B(!0))},[H,qe,B]);let G=(0,L.useMemo)(()=>{let e=n,t=S.filter(t=>rn(an(t))===e),r=S.reduce((e,t)=>e+X(t.paymentAmount),0),i=S.reduce((e,t)=>e+X(t.discountAmount),0),a=T.reduce((e,t)=>{let n=String(t.status??``).trim().toUpperCase(),r=X(t.outstanding);return(n===`ACTIVE`||n===`RUNNING`)&&r>0?e+r:e},0);return{total:S.length,today:t.length,collected:r,discount:i,outstanding:a}},[n,S,T]),K=(0,L.useMemo)(()=>S.filter(e=>{let t=on(e);if(F!==`ALL`&&F!==t)return!1;let n=rn(an(e));return!(Se&&(!n||n<Se)||Ae&&(!n||n>Ae))}),[S,F,Se,Ae]),J=Math.max(1,Math.ceil(K.length/tn)),Q=(A-1)*tn,dn=K.slice(Q,Q+tn),$=K.length===0?0:Q+1,pn=Math.min(Q+tn,K.length);(0,L.useEffect)(()=>{A>J&&ce(J);let e=Math.floor((J-1)/5)*5+1;M(t=>Math.min(t,e))},[A,J]);let gn=Math.min(J,j+4),_n=j>1,vn=gn<J,yn=(0,L.useMemo)(()=>{let e=gn-j+1;return Array.from({length:e},(e,t)=>j+t)},[gn,j]);function bn(){M(e=>Math.max(1,e-5))}function xn(){let e=Math.floor((J-1)/5)*5+1;M(t=>Math.min(e,t+5))}async function Sn(){if(N&&P&&N>P){await we(`From Date cannot be later than To Date.`);return}ye(le),Ee(N),z(P),ce(1)}function Cn(){de(`ALL`),he(``),ge(``),ye(`ALL`),Ee(``),z(``),ce(1)}function wn(){window.dispatchEvent(new CustomEvent(en))}let Tn=E?T.find(e=>e.id===E.loanId):void 0;if(E)return(0,R.jsx)(De,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,R.jsx)(Je,{collection:E,loanDocuments:Tn?.documents??[],onBack:()=>D(null)})});if(H){let e=Ie.trim().toLowerCase(),t=S.filter(t=>{let n=[t.customerName,t.customerId,t.receiptNumber,t.collectionNumber,t.loanId].map(e=>String(e??``)).join(` `).toLowerCase(),r=String(t.receiptDate??``).slice(0,10);return(!e||n.includes(e))&&(!Re||r>=Re)&&(!Be||r<=Be)}),n=q.backgroundColor??q.background,r=typeof n==`string`?n:`currentColor`;return(0,R.jsx)(De,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,R.jsxs)(`main`,{className:`finora-receipts-page`,style:{...h,display:`grid`,gap:14,alignContent:`start`,paddingTop:20},children:[(0,R.jsxs)(`header`,{className:`finora-receipts-heading`,children:[(0,R.jsxs)(`div`,{children:[(0,R.jsx)(`h1`,{style:{...Qe,fontSize:24,margin:`0 0 4px`},children:`Share Receipts`}),(0,R.jsx)(`p`,{style:$e,children:`Search and manage your saved collection receipts.`})]}),(0,R.jsx)(`button`,{type:`button`,className:`finora-receipts-back`,onClick:()=>(window.sessionStorage.removeItem(`finora:receipt-page:collections`),Fe(!1)),style:{color:V?`var(--finora-theme-text-primary)`:r,border:V?`1px solid var(--finora-theme-border-strong)`:`1px solid ${r}`,background:`transparent`},children:(0,R.jsxs)(`span`,{style:{display:`inline-flex`,alignItems:`center`,gap:8},children:[(0,R.jsx)(p,{size:18,strokeWidth:1.9,"aria-hidden":`true`}),`Back to Collections`]})})]}),(0,R.jsxs)(`section`,{className:`finora-receipts-panel`,children:[(0,R.jsxs)(`div`,{className:`finora-receipts-toolbar`,children:[(0,R.jsxs)(`div`,{children:[(0,R.jsx)(`h2`,{style:{margin:0,fontSize:19,fontWeight:700},children:`Receipt Library`}),(0,R.jsx)(`p`,{style:{fontSize:12,color:`var(--finora-theme-text-secondary)`},children:`Find a receipt by customer, number or date.`})]}),(0,R.jsxs)(`span`,{className:`finora-receipts-count`,children:[t.length,` Receipts`]})]}),(0,R.jsx)(`style`,{children:`
              /* FINORA_R206_B_SAFE_CALENDAR_LAYOUT */
              .finora-receipts-page .finora-receipts-filters {
                display: grid;
                grid-template-columns: repeat(4, minmax(0, 1fr));
                gap: 12px;
                align-items: end;
                margin: 16px 0;
              }
              .finora-receipts-page .finora-receipts-filters > * {
                box-sizing: border-box;
                min-width: 0;
                max-width: 100%;
              }
              .finora-receipts-page .finora-r206-date-controls {
                grid-column: span 2;
                display: grid;
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 12px;
                min-width: 0;
              }
              .finora-receipts-page .finora-r206-date-field {
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 7px;
                min-width: 0;
                width: 100%;
              }
              .finora-receipts-page .finora-r206-date-label {
                font-size: 12px;
                font-weight: 650;
                color: var(--finora-theme-text-secondary);
              }
              .finora-receipts-page .finora-r206-date-field > *:last-child {
                width: 100%;
                min-width: 0;
                max-width: 100%;
              }
              .finora-receipts-page .finora-receipts-filters input {
                box-sizing: border-box;
                min-width: 0;
                max-width: 100%;
              }
              .finora-receipts-page .finora-receipts-filters > .finora-receipts-clear {
                display: block;
                position: static;
                grid-column: auto;
                width: 100%;
                min-width: 0;
                min-height: 46px;
                margin: 0;
              }
              @media (max-width: 900px) {
                .finora-receipts-page .finora-receipts-filters {
                  grid-template-columns: repeat(2, minmax(0, 1fr));
                }
                .finora-receipts-page .finora-r206-date-controls,
                .finora-receipts-page .finora-receipts-filters > .finora-receipts-clear {
                  grid-column: 1 / -1;
                }
              }
              @media (max-width: 560px) {
                .finora-receipts-page .finora-receipts-filters {
                  display: flex;
                  flex-direction: column;
                  align-items: stretch;
                  gap: 12px;
                }
                .finora-receipts-page .finora-receipts-filters > * {
                  width: 100%;
                  min-width: 0;
                  flex: 0 0 auto;
                }
                .finora-receipts-page .finora-r206-date-controls {
                  display: flex;
                  flex-direction: column;
                  gap: 12px;
                  width: 100%;
                }
                .finora-receipts-page .finora-r206-date-field {
                  width: 100%;
                  min-width: 0;
                }
                .finora-receipts-page .finora-receipts-filters > .finora-receipts-clear {
                  display: block;
                  position: static;
                  width: 100%;
                  min-height: 44px;
                  margin: 0;
                }
              }
            `}),(0,R.jsxs)(`div`,{className:`finora-receipts-filters`,children:[(0,R.jsxs)(`label`,{children:[(0,R.jsx)(`span`,{children:`Customer / Receipt Search`}),(0,R.jsx)(`input`,{type:`search`,value:Ie,placeholder:`Search saved receipts...`,onChange:e=>Le(e.target.value)})]}),(0,R.jsxs)(`div`,{className:`finora-r206-date-controls`,children:[(0,R.jsxs)(`div`,{className:`finora-r206-date-field`,children:[(0,R.jsx)(`span`,{className:`finora-r206-date-label`,children:`FROM`}),(0,R.jsx)(y,{value:Re,onChange:ze,max:Be||void 0,ariaLabel:`From Date`,placeholder:`DD/MM/YYYY`,allowClear:!1})]}),(0,R.jsxs)(`div`,{className:`finora-r206-date-field`,children:[(0,R.jsx)(`span`,{className:`finora-r206-date-label`,children:`TO`}),(0,R.jsx)(y,{value:Be,onChange:Ve,min:Re||void 0,ariaLabel:`To Date`,placeholder:`DD/MM/YYYY`,allowClear:!1})]})]}),(0,R.jsx)(`button`,{type:`button`,className:`finora-receipts-clear`,onClick:()=>{Le(``),ze(``),Ve(``)},children:`Clear Filters`})]}),(0,R.jsx)(`div`,{className:`finora-receipts-toolbar`,children:(0,R.jsx)(`span`,{style:{fontSize:12,color:`var(--finora-theme-text-secondary)`},children:`Newest first`})}),(0,R.jsx)(`style`,{children:`
              .finora-receipts-page .finora-receipts-list {
                display: grid !important;
                grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
                align-items: stretch;
                gap: 14px !important;
                min-width: 0;
              }
              .finora-receipts-page .finora-receipts-list > * {
                min-width: 0;
                max-width: 100%;
                box-sizing: border-box;
              }
              .finora-receipts-page .finora-receipts-list > :not(.finora-receipts-empty) {
                display: flex !important;
                flex-direction: column !important;
                align-items: stretch !important;
                gap: 10px;
                height: 100%;
                overflow-wrap: anywhere;
              }
              .finora-receipts-page .finora-receipts-list .finora-receipts-empty {
                grid-column: 1 / -1;
              }
              .finora-receipts-page .finora-receipts-list span,
              .finora-receipts-page .finora-receipts-list p,
              .finora-receipts-page .finora-receipts-list button {
                font-weight: 500;
              }
              .finora-receipts-page .finora-receipts-list strong {
                font-weight: 700;
              }
              @media (max-width: 1100px) {
                .finora-receipts-page .finora-receipts-list {
                  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
                }
              }
              @media (max-width: 600px) {
                .finora-receipts-page .finora-receipts-list {
                  grid-template-columns: minmax(0, 1fr) !important;
                }
              }
            `}),(0,R.jsx)(`div`,{className:`finora-receipts-list`,children:t.length===0?(0,R.jsxs)(`div`,{className:`finora-receipts-empty`,children:[(0,R.jsx)(`strong`,{children:`No Receipts Found`}),(0,R.jsx)(`span`,{children:`Saved collections matching your filters will appear here.`})]}):t.map((e,t)=>{let n=[e.loanId,e.receiptNumber,t].join(`:`),r=He===n,i=async t=>{if(Ge)return;let r=t===`whatsapp`&&!(a.isNativePlatform()&&a.getPlatform()===`android`)&&/Windows/i.test(navigator.userAgent)&&!/Electron/i.test(navigator.userAgent)&&!window.finoraReceiptClipboard,i,o,c=r?(async()=>{if(!window.isSecureContext||!navigator.clipboard?.write||typeof ClipboardItem>`u`)throw Error(`Image clipboard is unavailable in this browser.`);let e=new Promise((e,t)=>{i=e,o=t});return e.catch(()=>void 0),await navigator.clipboard.write([new ClipboardItem({"image/png":e})]),{ok:!0,error:void 0}})():null;c&&c.catch(()=>void 0),Ke(!0);let l=a.isNativePlatform()&&a.getPlatform()===`android`,f=l?d(t===`preview`?`Preparing Collection Receipt Preview...`:t===`download`?`Preparing Collection Receipt PNG...`:t===`whatsapp`?`Preparing Receipt for WhatsApp...`:`Preparing Collection Receipt to Share...`):null;try{let a=Ce(),o=await(l?fn(()=>Oe(),!0):Oe());I(a);let d=o.filter(t=>t.receiptNumber===e.receiptNumber&&t.collectionNumber===e.collectionNumber&&t.loanId===e.loanId&&t.customerId===e.customerId);if(d.length!==1)throw Error(`COLLECTION_RECEIPT_IDENTITY_NOT_CONFIRMED`);let p=d[0],m=/^PAISA-RCP-(\d{6})-(\d{3})-(\d{3})$/.exec(p.receiptNumber),h=m&&Number(m[3])>1?`PAISA-RCP-`+m[1]+`-`+m[2]+`-`+String(Number(m[3])-1).padStart(3,`0`):null,g=h?o.filter(e=>e.loanId===p.loanId&&e.customerId===p.customerId&&e.receiptNumber===h):[],_=await je([...d,...g]);I(a);let v=_.filter(e=>e.receiptNumber===p.receiptNumber&&e.collectionNumber===p.collectionNumber&&e.loanId===p.loanId&&e.customerId===p.customerId);if(v.length!==1)throw Error(`ENRICHED_RECEIPT_IDENTITY_INVALID`);let y=v[0],b=await hn(y,a);if(I(a),t===`preview`){if(Ue(n),b.blob.type!==`image/png`||!b.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`NATIVE_RECEIPT_PREVIEW_INVALID`);I(a),We(b.dataUrl);return}if(t===`whatsapp`&&!l&&/Windows/i.test(navigator.userAgent)){if(b.blob.type!==`image/png`||!b.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Receipt is not a valid PNG image.`);let e=window.finoraReceiptClipboard;if(b.blob.size===0)throw Error(`Invalid receipt PNG.`);if(I(a),!r&&!e?.copyPng)throw Error(`Electron native clipboard unavailable. Restart PAISARULE.`);r&&i?.(b.blob);let t=r?await c:await e.copyPng(b.dataUrl);if(I(a),!t.ok)throw Error(t.error??`Receipt photo clipboard failed.`);await Te({kind:`success`,heading:`Receipt Photo Copied`,message:`Open WhatsApp and paste the photo using Ctrl+V.`,confirmLabel:`Open WhatsApp`,cancelLabel:`Close`,showCancel:!0})&&(I(a),window.open(`https://web.whatsapp.com/`,`_blank`,`noopener,noreferrer`));return}if(l&&(t===`share`||t===`whatsapp`)){let{Filesystem:e,Directory:t}=await s(async()=>{let{Filesystem:e,Directory:t}=await import(`./esm-DgyeS9WW.js`).then(e=>e.n);return{Filesystem:e,Directory:t}},__vite__mapDeps([0,1,2,3,4,5,6,7,8]),import.meta.url),{Share:n}=await s(async()=>{let{Share:e}=await import(`./esm-chHERP9z.js`).then(e=>e.n);return{Share:e}},__vite__mapDeps([9,1,2,3,4,5,6,7]),import.meta.url);if(!b.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection receipt PNG data is invalid.`);let r=b.filename.replace(/[^a-zA-Z0-9_.-]/g,`_`).slice(0,120);await e.writeFile(Me(a,{path:`finora_receipt_share/.nomedia`,data:``,directory:t.Cache,recursive:!0}));let i=await e.writeFile(Me(a,{path:`finora_receipt_share/${Date.now()}_${r}`,data:b.dataUrl.split(`,`)[1],directory:t.Cache,recursive:!0}));if(!i.uri)throw Error(`Collection receipt cache URI missing.`);f!==null&&u(f);try{await n.share(Me(a,{title:`PAISARULE Collection Receipt`,files:[i.uri],dialogTitle:`Share collection receipt photo`}))}catch(e){let t=e instanceof Error?e.message:String(e),n=e instanceof Error?e.name:``;if(!(n===`AbortError`||n===`Canceled`||n===`Cancelled`||/^(share\s+)?cancel(?:ed|led)$/i.test(t.trim())||/^user\s+cancel(?:ed|led)$/i.test(t.trim())))throw e}return}if(t===`download`){if(l){let{registerPlugin:t}=await s(async()=>{let{registerPlugin:e}=await import(`./dist-HxONCgc5.js`).then(e=>e.a);return{registerPlugin:e}},__vite__mapDeps([2,1]),import.meta.url),n=t(`FinoraControl`);if(!b.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection receipt PNG data is invalid.`);let r=(e,t)=>String(e??``).trim().replace(/[^A-Za-z0-9_-]+/g,`_`).replace(/^_+|_+$/g,``).slice(0,46)||t,i=`${r(e.customerName,`Customer`)}_${r(e.collectionNumber??e.receiptNumber,`Collection`)}.png`,o=await n.saveReceiptPngToGallery({...Me(a,{receiptType:`collection`,filename:i,pngBase64:b.dataUrl.split(`,`)[1]})});if(!o.success||!o.saved)throw Error(`Android Gallery did not confirm collection receipt save.`);Te({kind:`success`,heading:`Receipt Saved Successfully`,message:`Gallery Folder: ${o.album??`Paisarule Collection Receipts`}\nImage: ${o.filename??i}`,confirmLabel:`Done`});return}let t=window.finoraReceiptPictures;if(!t?.savePng){I(a),un(b.blob,b.filename);return}if(!b.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection Receipt PNG data is invalid.`);let n=(e,t)=>String(e??``).trim().replace(/[^A-Za-z0-9_-]+/g,`_`).replace(/^_+|_+$/g,``).slice(0,46)||t,r=`${n(e.customerName,`Customer`)}_${n(e.collectionNumber??e.receiptNumber,`Collection`)}.png`,i=await t.savePng({receiptType:`collection`,fileName:r,dataBase64:b.dataUrl.split(`,`)[1]});if(!i.success)throw Error(`Windows Pictures save failed: ${i.errorCode}`);if(!i.saved)throw Error(`Windows did not confirm Collection PNG save.`);Te({kind:`success`,heading:`Receipt Saved Successfully`,message:`Pictures Folder: ${i.album}\nImage: ${i.fileName}`,confirmLabel:`Done`});return}let ee=new File([b.blob],b.filename,{type:`image/png`});if(typeof navigator.share==`function`&&typeof navigator.canShare==`function`&&navigator.canShare({files:[ee]}))try{f!==null&&u(f),await navigator.share({files:[ee],title:`PAISARULE Payment Receipt`,text:`Receipt ${Y(e.receiptNumber)}`});return}catch(e){if(e instanceof Error&&e.name===`AbortError`)return}un(b.blob,b.filename),t===`whatsapp`?window.alert(`Receipt PNG downloaded. Attach this image in WhatsApp. Automatic WhatsApp Web file attachment is unavailable.`):window.alert(`Native file sharing is unavailable. Receipt PNG downloaded instead.`)}catch(e){o?.(e),console.error(`PAISARULE RECEIPT IMAGE ERROR:`,e),Te(t===`download`?{kind:`error`,heading:`Receipt Download Failed`,message:`Collection Receipt PNG could not be saved.
Reason: ${(e instanceof Error?e.message:String(e))||`Unknown save error`}`,confirmLabel:`Close`}:{kind:`error`,heading:t===`preview`?`Receipt Preview Unavailable`:`Receipt Output Unavailable`,message:`Receipt output could not be completed. Please refresh and try again.`,confirmLabel:`Close`})}finally{f!==null&&u(f),Ke(!1)}};return(0,R.jsxs)(`article`,{className:`finora-receipts-item`,children:[(0,R.jsxs)(`div`,{className:`finora-receipts-info`,children:[(0,R.jsx)(`strong`,{style:{fontSize:`calc(1em + 2px)`},children:e.customerName||`Customer`}),(0,R.jsx)(`span`,{children:Y(e.receiptNumber||`--`)}),(0,R.jsxs)(`small`,{style:{fontSize:`1em`,fontWeight:500},children:[String(e.receiptDate||`--`).slice(0,10).split(`-`).reverse().join(`-`),` · `,e.paymentMethod?.toUpperCase()||`--`]})]}),(0,R.jsx)(`div`,{className:`finora-receipts-money`,children:Z(Number(e.paymentAmount||0))}),(0,R.jsxs)(`div`,{className:`finora-r161-actions`,children:[(0,R.jsxs)(`button`,{type:`button`,disabled:Ge,onClick:()=>void i(`preview`),children:[(0,R.jsx)(ve,{size:16}),`Preview`]}),(0,R.jsxs)(`button`,{type:`button`,disabled:Ge,onClick:()=>void i(`download`),children:[(0,R.jsx)(_e,{size:16}),`Download Image`]}),(0,R.jsxs)(`button`,{type:`button`,className:`finora-r161-whatsapp`,disabled:Ge,onClick:()=>void i(`whatsapp`),children:[!a.isNativePlatform()&&/Windows/i.test(navigator.userAgent)?(0,R.jsx)(w,{size:17}):(0,R.jsx)(be,{size:17}),`WhatsApp`]})]}),r&&U&&(0,Pe.createPortal)((0,R.jsx)(`div`,{role:`presentation`,onClick:()=>{Ue(``),We(``)},style:{position:`fixed`,inset:0,zIndex:1e5,display:`flex`,alignItems:`center`,justifyContent:`center`,padding:16,boxSizing:`border-box`,background:`rgba(12, 20, 35, 0.76)`,backdropFilter:`blur(6px)`},children:(0,R.jsxs)(`div`,{role:`dialog`,"aria-modal":`true`,"aria-label":`Preview Receipt ${Y(e.receiptNumber)}`,tabIndex:-1,onKeyDown:e=>{e.key===`Escape`&&(Ue(``),We(``))},onClick:e=>e.stopPropagation(),style:{width:`min(520px, 100%)`,maxHeight:`calc(100dvh - 32px)`,display:`flex`,flexDirection:`column`,overflow:`hidden`,borderRadius:18,background:`#FFFFFF`,border:`1px solid rgba(184, 134, 11, 0.3)`,boxShadow:`0 24px 80px rgba(0, 0, 0, 0.32)`},children:[(0,R.jsxs)(`div`,{style:{display:`flex`,justifyContent:`space-between`,alignItems:`center`,gap:12,padding:`14px 18px`,borderBottom:`1px solid #E2E8F0`},children:[(0,R.jsxs)(`div`,{style:{minWidth:0},children:[(0,R.jsx)(`strong`,{style:{display:`block`,color:`#122540`,fontSize:17,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`},children:`PAISARULE Receipt Preview`}),(0,R.jsx)(`span`,{style:{display:`block`,marginTop:4,fontSize:11,fontFamily:`Segoe UI, Arial, sans-serif`,color:`#64748B`,overflowWrap:`anywhere`},children:Y(e.receiptNumber)})]}),(0,R.jsx)(`button`,{type:`button`,"aria-label":`Close Receipt Preview`,onClick:()=>{Ue(``),We(``)},style:{flexShrink:0,padding:`8px 14px`,borderRadius:9,border:`1px solid #CBD5E1`,background:`#F1F5F9`,color:`#122540`,fontSize:12,fontWeight:700,cursor:`pointer`},children:`Close`})]}),(0,R.jsx)(`div`,{style:{minHeight:0,overflow:`auto`,background:`#E9EDF3`,padding:12,textAlign:`center`},children:(0,R.jsx)(`img`,{src:U,alt:`PAISARULE receipt ${Y(e.receiptNumber)}`,style:{display:`block`,width:`100%`,maxWidth:460,height:`auto`,margin:`0 auto`,borderRadius:10,boxShadow:`0 6px 22px rgba(0, 0, 0, 0.12)`}})})]})}),document.body)]},n)})})]}),(0,R.jsx)(`style`,{children:`
            .finora-receipts-page,
            .finora-receipts-page * {
              box-sizing: border-box;
            }

            .finora-receipts-heading,
            .finora-receipts-toolbar {
              display: flex;
              justify-content: space-between;
              align-items: center;
              flex-wrap: wrap;
              gap: 15px;
            }

            .finora-receipts-back,
            .finora-receipts-clear {
              min-height: 44px;
              padding: 10px 16px;
              border-radius: 11px;
              font: inherit;
              font-size: 13px;
              font-weight: 700;
              cursor: pointer;
              transition:
                transform 160ms ease,
                box-shadow 160ms ease,
                background 160ms ease;
            }

            .finora-receipts-clear {
              color: inherit;
              background: rgba(125,135,155,0.08);
              border: 1px solid rgba(135,145,160,0.40);
            }

            .finora-receipts-back:hover,
            .finora-receipts-clear:hover {
              transform: translateY(-1px);
              background: rgba(125,135,155,0.13);
              box-shadow: 0 4px 14px rgba(0,0,0,0.09);
            }

            .finora-receipts-back:focus-visible,
            .finora-receipts-clear:focus-visible {
              outline: 2px solid ${r};
              outline-offset: 3px;
            }

            .finora-receipts-panel {
              min-width: 0;
              padding: 18px;
              border-radius: 17px;
              background: rgba(125,135,155,0.045);
              border: 1px solid rgba(135,145,160,0.32);
            }

            .finora-receipts-count {
              font-size: 12px;
              font-weight: 700;
              border: 1px solid rgba(135,145,160,0.38);
              padding: 7px 12px;
              border-radius: 100px;
            }

            .finora-receipts-filters {
              display: grid;
              grid-template-columns: repeat(3, minmax(0, 1fr));
              gap: 12px;
              margin: 18px 0 15px;
            }

            .finora-receipts-filters label {
              display: grid;
              gap: 7px;
              min-width: 0;
              font-size: 12px;
              font-weight: 650;
            }

            .finora-receipts-filters input {
              width: 100%;
              min-width: 0;
              min-height: 44px;
              padding: 10px 12px;
              border-radius: 10px;
              border: 1px solid rgba(135,145,160,0.4);
              background: rgba(125,135,155,0.08);
              color: inherit;
              font: inherit;
              outline: none;
              transition:
                border-color 160ms ease,
                background 160ms ease,
                box-shadow 160ms ease;
            }

            .finora-receipts-filters input:hover,
            .finora-receipts-filters input:focus-visible {
              border-color: ${r};
              background: rgba(125,135,155,0.14);
            }

            .finora-receipts-filters input:focus-visible {
              box-shadow: 0 0 0 3px rgba(135,145,160,0.18);
            }

            .finora-receipts-list {
              display: grid;
              gap: 10px;
              margin-top: 18px;
              max-height: 60vh;
              overflow-y: auto;
            }

            .finora-receipts-item {
              min-width: 0;
              padding: 14px;
              border-radius: 12px;
              border: 1px solid rgba(135,145,160,0.3);
              display: flex;
              justify-content: space-between;
              align-items: center;
              gap: 13px;
              flex-wrap: wrap;
              transition:
                border-color 160ms ease,
                background 160ms ease;
            }

            .finora-receipts-item:hover {
              border-color: ${r};
              background: rgba(125,135,155,0.08);
            }

            .finora-receipts-info {
              display: grid;
              gap: 5px;
              min-width: 0;
              overflow-wrap: anywhere;
              font-size: 13px;
            }

            .finora-receipts-info span,
            .finora-receipts-info small {
              /* FINORA_R202_B_RECEIPT_TEXT */
              color: var(--finora-theme-text-secondary);
              opacity: 1;
            }

            .finora-receipts-money {
              font-size: 17px;
              font-weight: 750;
              color: #16A34A;
            }

            .finora-receipts-empty {
              min-height: 190px;
              display: flex;
              flex-direction: column;
              justify-content: center;
              align-items: center;
              gap: 9px;
              text-align: center;
              font-size: 13px;
              opacity: 0.75;
            }

            .finora-r161-actions {
              display: flex;
              flex-wrap: wrap;
              width: 100%;
              gap: 9px;
              padding-top: 12px;
              border-top: 1px solid rgba(135,145,160,.2);
            }

            .finora-r161-actions button {
              display: inline-flex;
              align-items: center;
              justify-content: center;
              gap: 7px;
              border: 1px solid rgba(135,145,160,.4);
              background: rgba(125,135,155,.06);
              color: inherit;
              padding: 10px 13px;
              min-height: 43px;
              border-radius: 10px;
              font-size: 12px;
              font-weight: 700;
              cursor: pointer;
              transition: transform .15s ease, border-color .15s ease;
            }

            .finora-r161-actions button:hover:not(:disabled) {
              transform: translateY(-1px);
              border-color: ${r};
            }

            .finora-r161-actions button:disabled {
              opacity: .5;
              cursor: wait;
            }


            .finora-r161-preview {
              width: 100%;
              display: flex;
              justify-content: center;
              padding-top: 12px;
            }

            .finora-r161-preview img {
              display: block;
              width: 100%;
              max-width: 430px;
              height: auto;
              border-radius: 12px;
              box-shadow: 0 8px 26px rgba(0,0,0,.12);
            }

            @media (max-width: 650px) {
              .finora-r161-actions button {
                flex: 1 1 calc(50% - 9px);
              }
            }
            @media (max-width: 1000px) {
              .finora-receipts-filters {
                grid-template-columns: repeat(2, minmax(0, 1fr));
              }
            }

            @media (max-width: 650px) {
              .finora-receipts-panel {
                padding: 13px;
              }

              .finora-receipts-filters {
                grid-template-columns: minmax(0, 1fr);
              }

              .finora-receipts-back {
                width: 100%;
              }

              .finora-receipts-money {
                width: 100%;
              }
            }

                        /* FINORA_R201_B_CENTRAL_RECEIPT_THEME
               Presentation only. All colors resolve through
               the authoritative FINORA Theme Engine. */

            .finora-receipts-page {
              color: var(--finora-theme-text-primary, inherit);
            }

            .finora-receipts-panel {
              border-color: var(--finora-theme-border-default, currentColor);
              color: var(--finora-theme-text-primary, inherit);
            }

            .finora-receipts-panel article {
              border-color: var(--finora-theme-border-default, currentColor);
              color: var(--finora-theme-text-primary, inherit);
            }

            .finora-receipts-page .finora-receipts-back {
              color: var(--finora-theme-text-primary, inherit);
              border-color: var(--finora-theme-border-default, currentColor);
            }

            .finora-receipts-page .finora-receipts-count {
              color: var(--finora-theme-text-primary, inherit);
              border-color: var(--finora-theme-border-default, currentColor);
            }

            .finora-receipts-panel input {
              color: var(--finora-theme-text-primary, inherit);
              border-color: var(--finora-theme-border-default, currentColor);
              caret-color: var(--finora-theme-text-primary, currentColor);
            }

            .finora-receipts-panel input::placeholder {
              color: var(--finora-theme-text-secondary, inherit);
              opacity: 1;
            }

            .finora-receipts-panel label {
              color: var(--finora-theme-text-primary, inherit);
            }

            .finora-receipts-page button:not(:disabled) {
              border-color: var(--finora-theme-border-default, currentColor);
            }
@media (prefers-reduced-motion: reduce) {
              .finora-receipts-page * {
                transition: none !important;
              }
            }

            /* FINORA_R192_R1_THEME_BUTTONS */

            .finora-receipts-panel {
              background: var(--finora-theme-background-surface);
              background-color: var(--finora-theme-background-surface);
              background-image: none;
              border-radius: 17px;
            }

            .finora-receipts-panel article {
              background: var(--finora-theme-background-surface);
              background-color: var(--finora-theme-background-surface);
              background-image: none;
            }

            .finora-receipts-back,
            .finora-r192-share-button {
              background: var(--finora-theme-background-surface) !important;
              background-color: var(--finora-theme-background-surface) !important;
              background-image: none !important;
              min-height: 44px;
              border-radius: 11px !important;
              font-size: max(12px, 0.85rem);
              font-weight: 600;
              transition: filter 160ms ease;
            }

            .finora-receipts-back:hover:not(:disabled),
            .finora-r192-share-button:hover:not(:disabled) {
              filter: brightness(1.05);
            }

            .finora-receipts-back:focus-visible,
            .finora-r192-share-button:focus-visible {
              outline: 2px solid currentColor;
              outline-offset: 3px;
            }
`})]})})}return(0,R.jsx)(De,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,R.jsxs)(`main`,{ref:ln,style:{...h,marginTop:0,paddingTop:`16px`},children:[(0,R.jsxs)(`section`,{style:g,children:[(0,R.jsxs)(`div`,{style:Ze,children:[(0,R.jsx)(`h1`,{style:Qe,children:`Collections Office`}),(0,R.jsx)(`p`,{style:$e,children:`Manage, review and record customer collections.`})]}),(0,R.jsxs)(`div`,{className:`finora-collection-header-actions`,style:{display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:10,marginLeft:`auto`,flexWrap:`wrap`,width:f.viewport===`mobile`?`100%`:void 0},children:[(0,R.jsxs)(`button`,{className:`finora-r192-share-button`,type:`button`,onClick:()=>(window.sessionStorage.setItem(`finora:receipt-page:collections`,`1`),Fe(!0)),style:{...q,background:`var(--finora-theme-background-surface)`,color:V?`var(--finora-theme-text-primary)`:typeof q.backgroundColor==`string`?q.backgroundColor:typeof q.background==`string`?q.background:`currentColor`,border:`1px solid ${V?`var(--finora-theme-border-strong)`:typeof q.backgroundColor==`string`?q.backgroundColor:typeof q.background==`string`?q.background:`currentColor`}`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,gap:8,marginRight:0,width:f.viewport===`mobile`?`100%`:void 0},children:[(0,R.jsx)(xe,{size:17}),`Share Receipts`]}),(0,R.jsxs)(`button`,{type:`button`,onClick:wn,disabled:e,title:t??`New Collection`,style:{...q,...e?{opacity:.55,cursor:`not-allowed`}:{},width:f.viewport===`mobile`?`100%`:void 0},children:[(0,R.jsx)(cn,{}),`New Collection`]})]})]}),(0,R.jsxs)(`section`,{style:_,children:[(0,R.jsxs)(`article`,{style:v,children:[(0,R.jsx)(`span`,{style:nt,children:`Total Collections`}),(0,R.jsx)(`strong`,{style:rt,children:G.total})]}),(0,R.jsxs)(`article`,{style:v,children:[(0,R.jsx)(`span`,{style:nt,children:`Today Collections`}),(0,R.jsx)(`strong`,{style:rt,children:G.today})]}),(0,R.jsxs)(`article`,{style:v,children:[(0,R.jsx)(`span`,{style:nt,children:`Total Collected`}),(0,R.jsx)(`strong`,{style:rt,children:Z(G.collected)})]}),(0,R.jsxs)(`article`,{style:v,children:[(0,R.jsx)(`span`,{style:nt,children:`Total Discount`}),(0,R.jsx)(`strong`,{style:rt,children:Z(G.discount)})]}),(0,R.jsxs)(`article`,{style:v,children:[(0,R.jsx)(`span`,{style:nt,children:`Total Outstanding`}),(0,R.jsx)(`strong`,{style:rt,children:Z(G.outstanding)})]})]}),(0,R.jsxs)(`section`,{style:{...it,...f.viewport===`mobile`?{paddingBottom:`18px`}:{}},children:[(0,R.jsxs)(`header`,{style:{...ee,...f.viewport===`mobile`?{width:`100%`,minHeight:0,height:`auto`,maxHeight:`none`,display:`flex`,flexDirection:`column`,alignItems:`stretch`,gap:`12px`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,R.jsxs)(`div`,{style:ot,children:[(0,R.jsx)(`span`,{style:{width:`3px`,height:`16px`,borderRadius:`3px`,flexShrink:0,background:r.colors.brand.primary,boxShadow:`0 0 10px ${r.colors.overlay.shadow}`}}),`Collection Portfolio`]}),(0,R.jsxs)(`div`,{style:{...x,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gap:`8px`,alignItems:`stretch`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,R.jsx)(`div`,{style:{...ct,...f.viewport===`mobile`?{width:`100%`,minWidth:0,margin:0,display:`block`,overflow:`visible`,boxSizing:`border-box`}:{}},children:(0,R.jsxs)(`div`,{style:{...b,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gap:`8px`,alignItems:`stretch`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,R.jsxs)(`div`,{style:{...ut,...f.viewport===`mobile`?{width:`100%`,minWidth:0,gridColumn:`1 / -1`,boxSizing:`border-box`}:{}},children:[(0,R.jsx)(`label`,{style:dt,children:`Type`}),(0,R.jsxs)(`select`,{value:le,onChange:e=>de(e.target.value),style:{...ft,...f.viewport===`mobile`?{width:`100%`,minWidth:0,boxSizing:`border-box`}:{}},children:[(0,R.jsx)(`option`,{value:`ALL`,children:`All`}),(0,R.jsx)(`option`,{value:`EMI`,children:`EMI`}),(0,R.jsx)(`option`,{value:`MANUAL`,children:`Manual`})]})]}),(0,R.jsx)(`div`,{style:{gridColumn:f.viewport===`mobile`?`auto`:`span 2`,minWidth:0,width:`100%`},children:(0,R.jsx)(y,{mode:`range`,value:{from:N,to:P},onChange:e=>{he(e.from),ge(e.to)},fromLabel:`From`,toLabel:`To`,placeholder:`DD/MM/YYYY`,ariaLabel:`Collection Portfolio Date Range`,showDuration:!0})}),(0,R.jsxs)(`div`,{style:{...pt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,height:`auto`,minHeight:`32px`,maxHeight:`none`,margin:0,marginLeft:0,marginRight:0,paddingTop:`48px`,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gridAutoRows:`minmax(32px, auto)`,gap:`8px`,gridColumn:`1 / -1`,alignItems:`stretch`,alignSelf:`stretch`,position:`static`,visibility:`visible`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,R.jsx)(`button`,{type:`button`,onClick:Cn,style:{...mt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:`Clear`}),(0,R.jsx)(`button`,{type:`button`,onClick:Sn,style:{...ht,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:`Apply`})]})]})}),(0,R.jsx)(`button`,{type:`button`,disabled:ae,onClick:()=>void B(!0),style:{...gt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:ae?`Refreshing...`:`Refresh`}),(0,R.jsxs)(`span`,{style:{..._t,marginBottom:f.viewport===`mobile`?`10px`:void 0,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`flex`,alignItems:`center`,justifyContent:`center`,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:[K.length,` `,K.length===1?`Collection`:`Collections`]})]})]}),re?(0,R.jsx)(o,{message:`Loading Collections...`}):K.length===0?(0,R.jsxs)(`div`,{style:Bt,children:[(0,R.jsx)(`div`,{style:Vt,children:S.length===0?`No Collections Found`:`No Collections Match Filters`}),(0,R.jsx)(`div`,{style:Ht,children:S.length===0?`Create a new customer collection to begin the portfolio.`:`Change the collection type or date filters.`}),S.length===0?(0,R.jsx)(`button`,{type:`button`,onClick:wn,disabled:e,title:t??`New Collection`,style:Ut,children:`New Collection`}):null]}):(0,R.jsx)(R.Fragment,{children:f.layout.tableVisible?(0,R.jsxs)(R.Fragment,{children:[(0,R.jsxs)(`div`,{style:vt,children:[(0,R.jsxs)(`div`,{style:yt,children:[(0,R.jsx)(`div`,{style:St,children:`S.No`}),(0,R.jsx)(`div`,{style:bt,children:`Receipt`}),(0,R.jsx)(`div`,{style:bt,children:`Customer`}),(0,R.jsx)(`div`,{style:bt,children:`Loan`}),(0,R.jsx)(`div`,{style:St,children:`Type`}),(0,R.jsx)(`div`,{style:xt,children:`Collected`}),(0,R.jsx)(`div`,{style:xt,children:`Outstanding`}),(0,R.jsx)(`div`,{style:St,children:`Date`}),(0,R.jsx)(`div`,{style:St,children:`Status`}),(0,R.jsx)(`div`,{style:St})]}),(0,R.jsx)(`div`,{style:Ct,children:dn.map((e,t)=>{let n=e,i=on(e);return(0,R.jsxs)(`div`,{style:{...wt,...X(e.outstandingBalance)<=0?{borderBottom:`1px solid ${r.colors.status.danger}`,background:r.colors.status.dangerSoft,boxShadow:`inset 3px 0 0 ${r.colors.status.danger}`}:{}},children:[(0,R.jsx)(`div`,{style:Ot,children:t+1}),(0,R.jsx)(`div`,{style:kt,children:(0,R.jsx)(`div`,{style:At,children:$t(e.receiptNumber||`--`)})}),(0,R.jsxs)(`div`,{style:Tt,children:[(0,R.jsx)(`div`,{style:jt,children:e.customerName||`--`}),(0,R.jsx)(`div`,{style:Mt,children:e.customerPhone||`--`})]}),(0,R.jsx)(`div`,{style:Nt,children:(0,R.jsx)(`div`,{style:Pt,children:$t(e.loanNumber||`--`)})}),(0,R.jsx)(`div`,{style:Dt,children:(0,R.jsx)(`span`,{style:Lt(i),children:i===`EMI`?`EMI`:`Manual`})}),(0,R.jsx)(`div`,{style:Et,children:(0,R.jsx)(`span`,{style:Ft,children:Z(e.paymentAmount)})}),(0,R.jsx)(`div`,{style:Et,children:(0,R.jsx)(`span`,{style:It,children:Z(e.outstandingBalance)})}),(0,R.jsx)(`div`,{style:Dt,children:nn(an(e))}),(0,R.jsx)(`div`,{style:Dt,children:(0,R.jsx)(`span`,{style:{...Rt(e.status),...X(e.outstandingBalance)<=0?{border:`1px solid ${r.colors.status.danger}`,background:r.colors.status.dangerSoft,color:r.colors.status.danger}:{}},children:X(e.outstandingBalance)<=0?`Closed`:e.status})}),(0,R.jsx)(`div`,{style:Dt,children:(0,R.jsx)(`button`,{type:`button`,onClick:()=>D(e),style:zt,children:`View`})})]},n.id||`${e.receiptNumber}-${e.loanId}-${t}`)})})]}),(0,R.jsxs)(`div`,{style:Kt,children:[(0,R.jsxs)(`span`,{style:qt,children:[`Showing `,$,` to `,pn,` of`,` `,K.length,` collections`]}),(0,R.jsxs)(`div`,{style:Jt,children:[(0,R.jsx)(`button`,{type:`button`,disabled:!_n,onClick:()=>{bn()},style:{...Yt,opacity:_n?1:.45,cursor:_n?`pointer`:`default`},children:`? Previous`}),yn.map(e=>e===`ellipsis-start`||e===`ellipsis-end`?(0,R.jsx)(`span`,{style:Zt,children:`…`},e):(0,R.jsx)(`button`,{type:`button`,onClick:()=>{ce(e)},style:Xt(e===A),children:e},e)),(0,R.jsx)(`button`,{type:`button`,disabled:!vn,onClick:()=>{xn()},style:{...Yt,opacity:vn?1:.45,cursor:vn?`pointer`:`default`},children:`Next ?`})]})]})]}):(0,R.jsxs)(`div`,{style:{width:`100%`,minWidth:0,display:`flex`,flexDirection:`column`,gap:`${f.layout.mobileRecordGap}px`},children:[dn.map((e,t)=>{let n=e;return(0,R.jsx)(Qt,{collection:e,index:Q+t,tokens:f,formatCurrency:Z,formatDate:nn,getCollectionType:on,closedHighlight:X(e.outstandingBalance)<=0,onView:D},n.id||`${e.receiptNumber}-${e.loanId}-${t}`)}),(0,R.jsx)(`div`,{style:Wt,children:(0,R.jsxs)(`span`,{style:Gt,children:[`Showing 1 to `,K.length,` of`,` `,K.length,` collections`]})})]})})]})]})})}function un(e,t){let n=URL.createObjectURL(e),r=document.createElement(`a`);r.href=n,r.download=t,document.body.appendChild(r),r.click(),r.remove(),window.setTimeout(()=>URL.revokeObjectURL(n),6e4)}async function dn(e){let t=window.Capacitor,n=!!(t?.isNativePlatform?.()&&t?.getPlatform?.()===`android`);n&&await new Promise(e=>{let t=!1,n=0,r=0,i=()=>{t||(t=!0,window.clearTimeout(a),n&&window.cancelAnimationFrame(n),r&&window.cancelAnimationFrame(r),e())},a=window.setTimeout(i,150);n=window.requestAnimationFrame(()=>{t||(r=window.requestAnimationFrame(i))})});let r=document.createElement(`canvas`);r.width=1800,r.height=2800;let i=r.getContext(`2d`);if(!i)throw Error(`Receipt canvas unavailable.`);i.scale(2,2);let a=e=>`₹`+(Number.isFinite(e)?e:0).toLocaleString(`en-IN`,{maximumFractionDigits:2}),o=e=>String(e??``).trim()||`--`,s=e=>{let t=o(e),n=t.slice(0,10),r=/^(\d{4})-(\d{2})-(\d{2})$/.exec(n);return r?`${r[3]}-${r[2]}-${r[1]}`:t},c=Se(),l=e,u=typeof l.businessId==`string`?l.businessId.trim():``,d=typeof l.branchId==`string`?l.branchId.trim():``,f=c?.ownerId?.trim()&&c.businessId?.trim()&&c.branchId?.trim()?{ownerId:c.ownerId.trim(),businessId:c.businessId.trim(),branchId:c.branchId.trim()}:null,p=!!(f&&(!u||u===f.businessId)&&(!d||d===f.branchId)),m=`Not recorded`,h=`Not recorded`;if(f&&p){let e=await(n?fn(()=>Ee(f),!0):Ee(f));if(e.success)m=e.data.businessName.trim(),h=e.data.branchName.trim();else{let e=c?.businessProfile;e&&e.ownerId===f.ownerId&&e.businessId===f.businessId&&e.branchId===f.branchId&&e.businessName.trim()&&e.branchName.trim()&&(m=e.businessName.trim(),h=e.branchName.trim())}}let g=e.receiptSnapshot,_=Number(g?.amountReceived??e.paymentAmount??0),v=Number(g?.remainingOutstanding??e.outstandingBalance??0),y=Number(g?.penaltyReceived??e.penaltyAmount??0),b=g?a(g.previousOutstanding):`Unavailable`,ee=g?.scheduleAvailable&&Array.isArray(g.installments)?[...g.installments].sort((e,t)=>e.number-t.number):[],x=new Set([`paid`,`overdue paid`,`preclosed`]),S=g?.selectedEmiNumbers?.filter(e=>Number.isSafeInteger(e)&&e>0)??[],C=S.map(e=>ee.find(t=>t.number===e)).filter(e=>e!==void 0),w=ee.filter(t=>{let n=Math.max(0,t.amount-t.paidAmount-t.waivedAmount),r=Number(t.penaltyAmount),i=t.penaltyPaidAmount,a=t.penaltyWaivedAmount,o=Number.isFinite(r)&&r>=0&&typeof i==`number`&&typeof a==`number`&&Number.isFinite(i)&&Number.isFinite(a)&&i>=0&&a>=0&&i+a<=r+.005,s=o?Math.max(0,r-i-a):0,c=r>0&&!o,l=String(e.receiptDate??``).slice(0,10),u=l.length===10&&t.dueDate.slice(0,10)<l,d=!x.has(t.status.toLowerCase())&&n>.005,f=!x.has(t.status.toLowerCase())&&u&&(s>.005||c);return d||f})[0];function T(e){return typeof e==`number`&&Number.isFinite(e)&&e>=0&&Number.isSafeInteger(Math.round(e*100))&&Math.abs(e*100-Math.round(e*100))<1e-6}let te=T(e.emiWaiverAmount)&&T(e.penaltyWaiverAmount)&&T(e.discountAmount)&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100);function E(e,t,n,r,i,a){let o=[{label:`Previous Outstanding`,value:e}],s=e=>new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,minimumFractionDigits:0,maximumFractionDigits:2}).format(e);function c(e,t){T(t)&&t>0&&o.push({label:e,value:s(t)})}return c(`Late Fee Received`,t),c(`Discount Applied`,n),a&&(c(`EMI Waiver`,r),c(`Penalty Waiver`,i)),o}let D=E(b,y,e.discountAmount,e.emiWaiverAmount,e.penaltyWaiverAmount,te),ne=22+D.length*46,re=ne-160,O=Ae(e),ie=O?`Allocated EMI `+O.allocatedEmiNumbers.map(e=>String(e).padStart(2,`0`)).join(`, `):S.length===1?`EMI ${String(S[0]).padStart(2,`0`)}`:S.length>1?`EMIs `+S.join(`, `):`No explicit EMI selection`,k=String(e.receiptDate??``).slice(0,10),ae=C.some(e=>{let t=e.status.trim().toLowerCase(),n=e.dueDate.slice(0,10);return t.includes(`overdue`)||n.length===10&&k.length===10&&n<k}),oe=(O?(()=>{let e=O.allocations,t=e.some(e=>Math.round(e.emiRemaining*100)+Math.round(e.penaltyRemaining*100)>0),n=e.some(e=>e.dueDate<O.receiptDate);return t?n?`OVERDUE - PARTIAL`:`PARTIAL`:n?`OVERDUE PAID`:`PAID`})():null)??(g?.scheduleAvailable?C.length===0?`Manual Payment`:C.length===1?(()=>{let e=C[0].status.trim().toLowerCase();return e===`overdue paid`?`OVERDUE PAID`:e===`partial`&&ae?`OVERDUE · PARTIAL`:e===`paid`&&ae?`OVERDUE PAID`:e.toUpperCase()})():ae?`MULTIPLE EMIs · OVERDUE INCLUDED`:`MULTIPLE EMI PAYMENTS`:`Snapshot Unavailable`),se=w?`Next EMI ${String(w.number).padStart(2,`0`)}`:g?.scheduleAvailable?`Next EMI`:`Next EMI Unavailable`,A=!!w&&!!k&&String(w?.dueDate??``).slice(0,10)<k,ce=w?Math.max(0,w.amount-w.paidAmount-w.waivedAmount):0,j=!!w&&typeof w?.penaltyPaidAmount==`number`&&typeof w?.penaltyWaivedAmount==`number`&&Number.isFinite(w.penaltyPaidAmount)&&Number.isFinite(w.penaltyWaivedAmount)&&w.penaltyPaidAmount>=0&&w.penaltyWaivedAmount>=0&&w.penaltyPaidAmount+w.penaltyWaivedAmount<=w.penaltyAmount+.005,M=A&&w&&j?Math.max(0,w.penaltyAmount-(w.penaltyPaidAmount??0)-(w.penaltyWaivedAmount??0)):0,le=w?a(ce)+(M>0?` + Fee `+a(M):A&&w&&w.penaltyAmount>0&&!j?` · Fee balance unverified`:``)+(w.dueDate?` · `+s(w.dueDate):``):g?.scheduleAvailable?`No Unpaid EMI`:`Unavailable`,ue=g?.scheduleAvailable&&g.remainingEmis!==null&&g.totalEmis!==null?`${g.remainingEmis} / ${g.totalEmis}`:`Unavailable`,de=[{label:ie,value:oe,color:oe===`PAID`||oe===`OVERDUE PAID`?`#15803d`:`#B77908`},{label:se,value:le,color:`#B77908`},{label:`Remaining EMIs`,value:ue,color:`#11243d`},{label:`Outstanding Balance`,value:a(v),color:`#11243d`}],N=(e,t,n,r,a=`left`)=>{i.textAlign=a,i.fillText(e,t,n,r)};r.height=2*(1400+re),i.setTransform(2,0,0,2,0,0),i.fillStyle=`#ffffff`,i.fillRect(0,0,900,r.height),i.fillStyle=`#11243d`,i.fillRect(0,0,900,150),i.fillStyle=`#E9BF69`,i.font=`bold 44px Arial, sans-serif`,N(`P A I S A R U L E`,450,72,820,`center`),i.fillStyle=`#ffffff`,i.font=`500 23px "Segoe UI", Arial, sans-serif`,N(`OFFICIAL PAYMENT RECEIPT`,450,115,820,`center`),i.fillStyle=`#667085`,i.font=`500 23px Arial, sans-serif`,N(`BUSINESS NAME`,42,184,390),N(`BRANCH NAME`,858,184,390,`right`),i.fillStyle=`#11243d`,i.font=`650 29px Arial, sans-serif`,N(m,42,220,390),N(h,858,220,390,`right`),i.strokeStyle=`#E4E7EC`,i.lineWidth=2,i.beginPath(),i.moveTo(42,248),i.lineTo(858,248),i.stroke(),i.save(),i.translate(0,95),i.fillStyle=`#15803d`,i.font=`bold 54px Arial, sans-serif`,N(a(_),450,222,815,`center`),i.fillStyle=`#667085`,i.font=`22px Arial, sans-serif`,N(`PAYMENT RECEIVED`,450,266,815,`center`);let fe=[[`Customer`,o(e.customerName)],[`Receipt Number`,Y(o(e.receiptNumber))],[`Collection Number`,Y(o(e.collectionNumber))],[`Collection Date`,s(e.receiptDate)],[`Payment Mode`,o(e.paymentMethod).toUpperCase()]];fe.forEach(([e,t],n)=>{let r=329+n*58;i.fillStyle=`#667085`,i.font=`27px Arial, sans-serif`,N(e,42,r,220),i.fillStyle=`#11243d`,i.font=`bold 27px Arial, sans-serif`,N(t,285,r,568)});let pe=329+fe.length*58+-12;i.fillStyle=`#f3f6fa`,i.fillRect(34,pe,832,ne),D.forEach((e,t)=>{let n=pe+43+t*46;i.fillStyle=`#667085`,i.font=`26px Arial, sans-serif`,N(e.label,52,n,315),i.fillStyle=`#11243d`,i.font=`bold 27px Arial, sans-serif`,N(e.value,850,n,290,`right`)});let me=pe+ne+52;i.fillStyle=`#11243d`,i.font=`bold 31px Arial, sans-serif`,N(`EMI PAYMENT SUMMARY`,42,me,810);let he=me+24;de.forEach((e,t)=>{let n=he+t*72;i.fillStyle=t===3?`#EDF2F8`:t%2==0?`#F8FAFC`:`#ffffff`,i.fillRect(34,n,832,72),i.fillStyle=`#475467`,i.font=t===3?`bold 26px Arial, sans-serif`:`25px Arial, sans-serif`,N(e.label,49,n+45,380),i.fillStyle=e.color,i.font=`bold 27px Arial, sans-serif`,N(e.value,851,n+45,440,`right`)});let P=he+de.length*72+48,ge=P-36;i.fillStyle=`#11243d`,i.fillRect(0,ge,900,r.height/2-95-ge),i.fillStyle=`#ffffff`,i.font=`26px Arial, sans-serif`,N(O?`EMI allocation verified from saved receipt evidence`:g?.scheduleAvailable?`EMI details captured at payment time`:`EMI details unavailable for this receipt`,450,P+20,810,`center`),i.fillStyle=`#E9BF69`,i.font=`bold 28px Arial, sans-serif`,N(`Thank you for your payment`,450,P+76,810,`center`),i.restore();let F=await(n?new Promise((e,t)=>{let n=!1,i=(r,i)=>{if(!n){if(n=!0,window.clearTimeout(a),r){t(r);return}e(i)}},a=window.setTimeout(()=>{i(Error(`ANDROID_RECEIPT_ENCODING_TIMEOUT`))},2e4);try{r.toBlob(e=>{if(!n){if(!e||e.size===0||e.type!==`image/png`){i(Error(`ANDROID_RECEIPT_ENCODING_INVALID`));return}i(void 0,e)}},`image/png`)}catch{i(Error(`ANDROID_RECEIPT_ENCODING_FAILED`))}}):new Promise((e,t)=>{r.toBlob(n=>{n?e(n):t(Error(`PNG encoding failed.`))},`image/png`)})),_e=`PAISARULE_`+String(e.receiptNumber||`RECEIPT`).replace(/[^A-Za-z0-9_-]/g,`_`)+`.png`;return{blob:F,dataUrl:await(async()=>{let e=window.Capacitor;if(!(e?.isNativePlatform?.()&&e?.getPlatform?.()===`android`))return r.toDataURL(`image/png`);if(F.type!==`image/png`||F.size===0)throw Error(`ANDROID_RECEIPT_PNG_INVALID`);return await new Promise((e,t)=>{let n=new FileReader,r=!1,i=(i,o)=>{r||(r=!0,window.clearTimeout(a),n.onload=null,n.onerror=null,n.onabort=null,i?t(i):e(o))},a=window.setTimeout(()=>{if(i(Error(`ANDROID_RECEIPT_PNG_TIMEOUT`)),n.readyState===1)try{n.abort()}catch{}},15e3);n.onload=()=>{let e=n.result;if(typeof e!=`string`||!e.startsWith(`data:image/png;base64,`)||e.length<=22){i(Error(`ANDROID_RECEIPT_PNG_INVALID`));return}i(void 0,e)},n.onerror=()=>{i(Error(`ANDROID_RECEIPT_PNG_READ_FAILED`))},n.onabort=()=>{i(Error(`ANDROID_RECEIPT_PNG_READ_ABORTED`))};try{n.readAsDataURL(F)}catch{i(Error(`ANDROID_RECEIPT_PNG_READ_FAILED`))}})})(),filename:_e}}async function fn(e,t){return t?await new Promise((t,n)=>{let r=!1,i=(e,i)=>{r||(r=!0,window.clearTimeout(a),e?t(i):n(i))},a=window.setTimeout(()=>{i(!1,Error(`ANDROID_RECEIPT_IDENTITY_READ_TIMEOUT`))},15e3);try{Promise.resolve(e()).then(e=>i(!0,e),e=>i(!1,e))}catch(e){i(!1,e)}}):await e()}var $,pn;function mn(){$=void 0,pn!==void 0&&(clearTimeout(pn),pn=void 0)}async function hn(e,t){I(t);let n=JSON.stringify([t,e]);if($&&$.key===n&&$.expiresAt>Date.now())return I(t),$.result;mn();let r=await dn(e);if(I(t),r.blob.type!==`image/png`||!r.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`NATIVE_RECEIPT_IMAGE_INVALID`);return $={key:n,result:r,expiresAt:Date.now()+3e4},pn=setTimeout(mn,3e4),r}export{Q as default};