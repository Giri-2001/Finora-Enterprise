const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./esm-BCLiJA7P.js","./rolldown-runtime-QTnfLwEv.js","./main-CNZbfiwn.js","./jsx-runtime-DRF4vMFQ.js","./react-dom-CEVbmmCH.js","./provider-CgY592e9.js","./main-CUlZ3urE.css","./dist-HxONCgc5.js","./definitions-DlpntO5o.js","./esm-BvLWjkqi.js"])))=>i.map(i=>d[i]);
import{r as e}from"./rolldown-runtime-QTnfLwEv.js";import{n as t,t as n}from"./jsx-runtime-DRF4vMFQ.js";import{t as r}from"./react-dom-CEVbmmCH.js";import{n as i}from"./provider-CgY592e9.js";import{l as a,t as o}from"./main-CNZbfiwn.js";import{t as s}from"./dist-HxONCgc5.js";import{d as c,i as l}from"./authStore-wdh4u9Rp.js";import{l as u,u as d}from"./customerRepository-DGIlb0Nr.js";import{t as f}from"./finoraDateTimeDisplay-Cr-PYwfH.js";import{t as p}from"./arrow-left-CE2yl1Pi.js";import{a as m,i as h,n as g,r as _,t as v}from"./CollectionHistory-MZ26qKzl.js";import{t as y}from"./calendar-j9ENTuFc.js";import{A as ee,C as b,D as x,E as S,M as C,N as te,O as w,S as T,T as E,_ as ne,a as D,b as re,c as ie,d as ae,f as oe,g as se,h as ce,i as le,j as O,k,l as A,m as j,n as ue,o as M,p as N,r as P,s as de,t as fe,u as pe,v as me,w as F,x as he,y as I}from"./loansOffice.layout-3fRtjJ9M.js";import{t as ge}from"./download-DZ6aId0c.js";import{t as _e}from"./eye-B3sqgQ8c.js";import{n as ve,o as ye}from"./loanService-zv8PWq-7.js";import{t as be}from"./share-2-CFLR7PVQ.js";import{i as xe}from"./businessContextService-C9bPW4eg.js";import{a as Se,o as Ce}from"./finoraDialog.service-C7OMXbNv.js";import{n as we}from"./finoraServerSettingsIdentity-Dq0d_bIy.js";import{t as Te}from"./StudioLayout-qzBVqZaM.js";import{a as Ee,n as De,r as L}from"./collectionService-BywR_LzE.js";import{t as Oe}from"./paisaruleBusinessFocusRefresh-Fzv_VTwn.js";import{t as ke}from"./accountsCloudLoanReader-CN7V8Jn3.js";import{n as Ae,t as je}from"./collectionReadMetadata.D521-DTaTZjN_.js";var Me=r(),R=e(t()),z=n();function B(e){let t=Number(e);return Number.isFinite(t)?Math.max(0,t):0}function V(e){return String(e??``).trim().toLowerCase()}function H(e){return`₹ ${B(e).toLocaleString(`en-IN`)}`}function U(e){if(!e)return`--`;let t=f(e);return t===`—`?e:t}function Ne(e){return V(e.status)===`preclosed`?0:Math.max(0,e.installmentAmount-e.paidAmount-e.waivedAmount)}function W(e){return typeof e==`number`&&Number.isFinite(e)&&e>=0?e:null}function Pe(e){let t=Math.round(e.penaltyAmount*100);if(t===0)return(e.penaltyPaidAmount??0)===0&&(e.penaltyWaivedAmount??0)===0?0:null;if(e.penaltyPaidAmount===null||e.penaltyWaivedAmount===null)return null;let n=Math.round(e.penaltyPaidAmount*100),r=Math.round(e.penaltyWaivedAmount*100);return n+r>t?null:(t-n-r)/100}function Fe(e){let t=V(e.status);if(t===`paid`||t===`overdue paid`||t===`preclosed`){let t=e.penaltyPaidAmount;return H(e.installmentAmount)+(t===null&&e.penaltyAmount>0?` (Penalty unverified)`:t!==null&&t>0?` + `+H(t):``)}let n=Ne(e),r=Pe(e);return r===null?H(n)+` + Penalty unverified`:H(n)+(r>0?` + `+H(r):``)}function Ie(e){let t=Pe(e),n=Ne(e);return(t===null?`Contract balance `+H(n)+`; penalty unverified`:`Remaining payable `+H(n+t))+`; penalty assessed `+H(e.penaltyAmount)+`; penalty paid `+(e.penaltyPaidAmount===null?`Not recorded`:H(e.penaltyPaidAmount))+`; penalty waived `+(e.penaltyWaivedAmount===null?`Not recorded`:H(e.penaltyWaivedAmount))}function Le(e){let t=V(e);return t===`overdue paid`?`OVERDUE PAID`:t===`preclosed`?`PRECLOSED`:t===`paid`?`PAID`:t===`overdue`?`OVERDUE`:t===`partial`?`PARTIAL`:String(e||`Pending`).toUpperCase()}function Re({loanId:e,receiptSnapshot:t,historical:n=!1}){let[r,i]=(0,R.useState)([]),[a,o]=(0,R.useState)(!0),[s,c]=(0,R.useState)(``);(0,R.useEffect)(()=>{if(n){if(i([]),o(!1),c(``),!e||!t?.scheduleAvailable||!Array.isArray(t.installments)||t.installments.length===0){c(`Historical EMI snapshot is not available.`);return}try{let e=new Set,n=t.installments.map(t=>{if(!Number.isSafeInteger(t.number)||t.number<=0||e.has(t.number)||typeof t.dueDate!=`string`||typeof t.status!=`string`||![t.amount,t.paidAmount,t.waivedAmount,t.penaltyAmount].every(e=>typeof e==`number`&&Number.isFinite(e)&&e>=0))throw Error(`HISTORICAL_EMI_SNAPSHOT_INVALID`);return e.add(t.number),{installmentNumber:t.number,dueDate:t.dueDate,installmentAmount:t.amount,paidAmount:t.paidAmount,waivedAmount:t.waivedAmount,penaltyAmount:t.penaltyAmount,penaltyPaidAmount:W(t.penaltyPaidAmount),penaltyWaivedAmount:W(t.penaltyWaivedAmount),status:t.status}});n.sort((e,t)=>e.installmentNumber-t.installmentNumber),i(n)}catch{i([]),c(`Unable to verify the saved EMI snapshot.`)}return}let r=!1;async function a(){let t=String(e??``).trim();if(!t){r||(i([]),c(``),o(!1));return}o(!0),c(``);try{let e=await ve(t);if(r)return;let n=(Array.isArray(e?.schedule)?e.schedule:[]).map(e=>({installmentNumber:B(e.installmentNumber),dueDate:String(e.dueDate??``),installmentAmount:B(e.installmentAmount),paidAmount:B(e.paidAmount),waivedAmount:B(e.waivedAmount),penaltyAmount:B(e.penaltyAmount),penaltyPaidAmount:W(e.penaltyPaidAmount),penaltyWaivedAmount:W(e.penaltyWaivedAmount),status:String(e.status??`Pending`),receiptNumber:String(e.receiptNumber??``),paidDate:String(e.paidDate??``)})).filter(e=>e.installmentNumber>0).sort((e,t)=>e.installmentNumber-t.installmentNumber);i(n)}catch(e){console.error(`PAISARULE VIEW EMI SCHEDULE LOAD ERROR:`,e),r||(i([]),c(`Unable to load the EMI schedule for this loan.`))}finally{r||o(!1)}}a();function s(){a()}return window.addEventListener(`FINORA_LOAN_UPDATED`,s),window.addEventListener(`FINORA_COLLECTION_UPDATED`,s),()=>{r=!0,window.removeEventListener(`FINORA_LOAN_UPDATED`,s),window.removeEventListener(`FINORA_COLLECTION_UPDATED`,s)}},[e,n,t]);let l=(0,R.useMemo)(()=>r.reduce((e,t)=>e+Ne(t),0),[r]);return(0,z.jsxs)(`section`,{"aria-label":`EMI Schedule`,style:g.section,children:[(0,z.jsx)(`div`,{style:g.header,children:(0,z.jsxs)(`div`,{style:g.headerTitle,children:[(0,z.jsx)(m,{"aria-hidden":`true`,style:g.headerIcon}),(0,z.jsxs)(`div`,{style:g.headerContent,children:[(0,z.jsx)(`h2`,{style:g.title,children:`EMI SCHEDULE`}),(0,z.jsx)(`p`,{style:g.subtitle,children:n?`Installment schedule captured at the time of this collection.`:`Authoritative persisted installment schedule for this loan.`})]})]})}),a?(0,z.jsx)(`div`,{style:h.loadingSchedule,children:`Loading EMI schedule...`}):s?(0,z.jsx)(`div`,{style:h.errorSchedule,children:s}):r.length===0?(0,z.jsx)(`div`,{style:h.emptySchedule,children:`No EMI schedule is stored for this loan.`}):(0,z.jsxs)(`div`,{style:{...h.schedule,overflow:`auto`},children:[(0,z.jsxs)(`div`,{style:{...h.scheduleTableHeader,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,z.jsx)(`span`,{children:`EMI`}),(0,z.jsx)(`span`,{children:`DUE DATE`}),(0,z.jsx)(`span`,{children:`AMOUNT`}),(0,z.jsx)(`span`,{children:`STATUS`})]}),(0,z.jsxs)(`div`,{style:h.scheduleTable,children:[r.map(e=>{let t=V(e.status),n={...h.status,...t===`paid`||t===`overdue paid`?h.statusPaid:t===`preclosed`?h.statusPreclosed:t===`overdue`?h.statusOverdue:h.statusPending},r=Fe(e);return(0,z.jsxs)(`div`,{style:{...h.scheduleTableRow,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,z.jsxs)(`span`,{style:{...h.emiName,fontSize:`12px`},children:[`EMI`,` `,e.installmentNumber]}),(0,z.jsx)(`span`,{style:{...h.scheduleTableCell,fontSize:`12px`},children:U(e.dueDate)}),(0,z.jsx)(`strong`,{style:{...h.emiAmount,fontSize:`14px`},title:Ie(e),children:r}),(0,z.jsx)(`span`,{style:{...n,fontSize:`9px`},children:Le(e.status)})]},e.installmentNumber)}),(0,z.jsxs)(`div`,{style:{...h.emiTotalRow,gridTemplateColumns:`minmax(90px, 0.8fr) minmax(130px, 1fr) minmax(150px, 1fr) minmax(130px, 0.9fr)`},children:[(0,z.jsx)(`strong`,{style:{...h.emiTotalLabel,fontSize:`12px`},children:`CONTRACT BALANCE`}),(0,z.jsx)(`span`,{}),(0,z.jsx)(`strong`,{style:{...h.emiTotalAmount,fontSize:`14px`},children:H(l)}),(0,z.jsx)(`span`,{})]})]})]})]})}function ze(e){return String(e??``).replace(/^FIN-(CUS|LOAN|RCP|COL)-/i,`PAISA-$1-`)}function Be(e){return typeof e==`number`&&Number.isFinite(e)?e:0}function G(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,maximumFractionDigits:0}).format(Be(e))}function Ve(e){return e==null||String(e).trim()===``?`--`:String(e)}function He(e){if(!e)return`--`;let t=f(e);return t===`—`?`--`:t}function Ue(e){if(typeof e!=`string`||!/(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(e))return`Not available`;let t=new Date(e);if(!Number.isFinite(t.getTime()))return`Not available`;let n=new Intl.DateTimeFormat(`en-GB`,{timeZone:`Asia/Kolkata`,calendar:`gregory`,numberingSystem:`latn`,year:`numeric`,month:`2-digit`,day:`2-digit`,weekday:`short`,hour:`2-digit`,minute:`2-digit`,hourCycle:`h12`}).formatToParts(t),r=e=>n.find(t=>t.type===e)?.value??``,i=r(`day`),a=r(`month`),o=r(`year`),s=r(`hour`).padStart(2,`0`),c=r(`minute`),l=r(`dayPeriod`).toUpperCase(),u=r(`weekday`).toUpperCase();return i+`-`+a+`-`+o+` : `+s+`:`+c+` `+l+` : `+u}function We(e){return e.collectionType===`emi`||e.selectedEmiNumbers?.length?`EMI Collection`:(e.collectionType,`Manual Collection`)}function Ge({collection:e,loanDocuments:t=[],onBack:n}){let{theme:r}=i(),a={"--finora-theme-background-page":r.colors.background.page,"--finora-theme-background-surface":r.colors.background.surface,"--finora-theme-background-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-text-primary":r.colors.text.primary,"--finora-theme-text-secondary":r.colors.text.secondary,"--finora-theme-text-muted":r.colors.text.muted,"--finora-theme-border-default":r.colors.border.default,"--finora-theme-border-strong":r.colors.border.strong,"--finora-theme-brand-primary":r.colors.brand.primary,"--finora-theme-brand-accent-soft":r.colors.brand.accentSoft,"--finora-theme-success":r.colors.status.success,"--finora-theme-success-soft":r.colors.status.successSoft},o=Ae(e),s=Array.isArray(e.selectedEmiNumbers)&&e.selectedEmiNumbers.length===0;function c(e){return(o?.allocations.reduce((t,n)=>t+Math.round(n[e]*100),0)??0)/100}function l(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,minimumFractionDigits:0,maximumFractionDigits:2}).format(e)}let u=e.selectedEmiNumbers?.length?e.selectedEmiNumbers.join(`, `):`No EMI selected`;return(0,z.jsxs)(`main`,{className:`finora-view-collection-page`,style:{...b,...a},children:[(0,z.jsxs)(`header`,{className:`finora-view-collection-header`,style:me,children:[(0,z.jsxs)(`div`,{style:ne,children:[(0,z.jsx)(`button`,{type:`button`,onClick:n,style:N,children:`← Back`}),(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`h1`,{style:O,children:`View Collection Details`}),(0,z.jsx)(`p`,{style:ee,children:`Read-only persisted collection transaction.`})]})]}),(0,z.jsx)(`span`,{style:F,children:ze(e.receiptNumber)||`No Receipt`})]}),(0,z.jsxs)(`div`,{className:`finora-view-collection-grid`,style:ce,children:[(0,z.jsxs)(`div`,{style:j,children:[(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Customer Information`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Customer Name`,value:e.customerName}),(0,z.jsx)(K,{label:`Customer ID`,value:ze(e.customerId)}),(0,z.jsx)(K,{label:`Phone Number`,value:e.customerPhone}),(0,z.jsx)(K,{label:`Collection Type`,value:We(e)})]})]}),(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Loan Information`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Loan Number`,value:ze(e.loanNumber)}),(0,z.jsx)(K,{label:`Loan Date`,value:He(e.loanDate)}),(0,z.jsx)(K,{label:`Original Principal`,value:typeof e.loanAmount==`number`&&e.loanAmount>0?G(e.loanAmount):`Not recorded`}),(0,z.jsx)(K,{label:`Interest Rate`,value:typeof e.loanInterestRate==`number`&&Number.isFinite(e.loanInterestRate)?`${e.loanInterestRate}%`:`Not recorded`})]})]}),(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Payment Details`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Collected Amount`,value:G(e.paymentAmount),amount:!0}),(0,z.jsx)(K,{label:`Payment Method`,value:e.paymentMethod?.toUpperCase()}),(0,z.jsx)(K,{label:`Reference Number`,value:e.paymentReference}),(0,z.jsx)(K,{label:`Receipt Date`,value:He(e.receiptDate)})]})]}),(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Remarks`}),(0,z.jsx)(`div`,{style:E,children:e.remarks?.trim()?e.remarks:`No remarks recorded for this collection.`})]})]}),(0,z.jsxs)(`div`,{style:j,children:[(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`EMI Information`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Selected EMI Numbers`,value:u}),o&&(0,z.jsxs)(z.Fragment,{children:[(0,z.jsx)(K,{label:`Allocated EMI Numbers`,value:o.allocatedEmiNumbers.map(e=>String(e).padStart(2,`0`)).join(`, `)}),(0,z.jsx)(K,{label:`Allocated EMI Scheduled Amount`,value:l(c(`scheduledAmount`))})]}),(0,z.jsx)(K,{label:`Selected EMI Scheduled Amount`,value:e.receiptSnapshot?.scheduleAvailable&&e.selectedEmiNumbers?.length&&e.selectedEmiNumbers.every(t=>e.receiptSnapshot?.installments.some(e=>e.number===t&&Number.isFinite(e.amount)))?G(e.receiptSnapshot.installments.filter(t=>e.selectedEmiNumbers?.includes(t.number)).reduce((e,t)=>e+t.amount,0)):s?`Not applicable`:`Not recorded`}),o&&(0,z.jsxs)(z.Fragment,{children:[(0,z.jsx)(K,{label:`Future Due (Allocated, Before Payment)`,value:l(o.futureDueBefore)}),(0,z.jsx)(K,{label:`Remaining Allocated Payable`,value:l(c(`emiRemaining`)+c(`penaltyRemaining`))})]})]})]}),(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Settlement Details`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Penalty Received`,value:G(e.penaltyAmount)}),o&&(0,z.jsx)(K,{label:`Remaining Allocated Penalty`,value:l(c(`penaltyRemaining`))}),(0,z.jsx)(K,{label:`Discount`,value:G(e.discountAmount)}),(0,z.jsx)(K,{label:`EMI Waiver`,value:typeof e.emiWaiverAmount==`number`&&typeof e.penaltyWaiverAmount==`number`&&Number.isFinite(e.emiWaiverAmount)&&Number.isFinite(e.penaltyWaiverAmount)&&e.emiWaiverAmount>=0&&e.penaltyWaiverAmount>=0&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100)?G(e.emiWaiverAmount):`Not recorded`}),(0,z.jsx)(K,{label:`Penalty Waiver`,value:typeof e.emiWaiverAmount==`number`&&typeof e.penaltyWaiverAmount==`number`&&Number.isFinite(e.emiWaiverAmount)&&Number.isFinite(e.penaltyWaiverAmount)&&e.emiWaiverAmount>=0&&e.penaltyWaiverAmount>=0&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100)?G(e.penaltyWaiverAmount):`Not recorded`}),(0,z.jsx)(K,{label:`Advance Adjustment`,value:G(e.advanceAdjustment)}),(0,z.jsx)(K,{label:`Outstanding`,value:G(e.outstandingBalance),amount:!0})]})]}),(0,z.jsxs)(`section`,{style:x,children:[(0,z.jsx)(`h2`,{style:w,children:`Receipt & Audit`}),(0,z.jsxs)(`div`,{className:`finora-view-collection-info-grid`,style:I,children:[(0,z.jsx)(K,{label:`Receipt Number`,value:ze(e.receiptNumber)}),(0,z.jsxs)(`div`,{style:re,children:[(0,z.jsx)(`span`,{style:he,children:`Status`}),(0,z.jsx)(`span`,{style:k,children:e.status})]}),(0,z.jsx)(K,{label:`Updated At`,value:Ue(e.updatedAt)}),(0,z.jsx)(K,{label:`Generated At`,value:Ue(e.createdAt)})]})]})]})]}),(0,z.jsx)(`div`,{style:T,children:(0,z.jsx)(_,{documents:t,loanId:e?.loanId??``,customerId:e?.customerId??``})}),(0,z.jsx)(`div`,{style:T,children:(0,z.jsx)(Re,{loanId:e.loanId,receiptSnapshot:e.receiptSnapshot,historical:!0},e.receiptNumber)}),(0,z.jsx)(`div`,{style:T,children:(0,z.jsx)(v,{loanId:e.loanId})}),(0,z.jsx)(`footer`,{style:se,children:(0,z.jsx)(`button`,{type:`button`,onClick:n,style:N,children:`← Back to Collections Office`})}),(0,z.jsx)(`style`,{children:S})]})}function K({label:e,value:t,amount:n=!1}){return(0,z.jsxs)(`div`,{style:re,children:[(0,z.jsx)(`span`,{style:he,children:e}),(0,z.jsx)(`span`,{style:n?oe:C,children:Ve(t)})]})}var q={background:`var(--finora-theme-background-page, var(--finora-theme-page, #0B1220))`,surface:`var(--finora-theme-background-surface, var(--finora-theme-surface, #111C2E))`,surfaceMuted:`var(--finora-theme-background-surface-muted, var(--finora-theme-surface-muted, #142238))`,textPrimary:`var(--finora-theme-text-primary, #FFFFFF)`,textSecondary:`var(--finora-theme-text-secondary, #CBD5E1)`,textMuted:`var(--finora-theme-text-muted, #94A3B8)`,textInverse:`var(--finora-theme-text-inverse, #FFFFFF)`,border:`var(--finora-theme-border-default, rgba(148,163,184,0.16))`,borderStrong:`var(--finora-theme-border-strong, rgba(148,163,184,0.30))`,primary:`var(--finora-theme-brand-primary, #C9A227)`,accentSoft:`var(--finora-theme-brand-accent-soft, rgba(201,162,39,0.12))`,success:`var(--finora-theme-success, #34D399)`,successSoft:`var(--finora-theme-success-soft, rgba(16,185,129,0.10))`,info:`var(--finora-theme-info, #60A5FA)`,infoSoft:`var(--finora-theme-info-soft, rgba(96,165,250,0.10))`,warning:`var(--finora-theme-warning, #F59E0B)`,warningSoft:`var(--finora-theme-warning-soft, rgba(245,158,11,0.10))`,shadow:`var(--finora-theme-overlay-shadow, rgba(0,0,0,0.18))`},J=`4% 18% 12% 18% 5% 11% 11% 8% 8% 5%`,Ke={fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,width:`100%`,minWidth:0,minHeight:`100%`,boxSizing:`border-box`,padding:`28px 24px 40px`,background:q.background,color:q.textPrimary},qe={display:`flex`,alignItems:`flex-start`,justifyContent:`space-between`,gap:`20px`,marginBottom:`18px`},Je={minWidth:0},Ye={margin:0,color:q.textPrimary,fontSize:`24px`,fontWeight:750,lineHeight:1.15,letterSpacing:`-0.02em`},Xe={margin:`7px 0 0`,color:q.textMuted,fontSize:`14px`,fontWeight:450,lineHeight:1.4},Y={flexShrink:0,minHeight:`38px`,padding:`0 18px`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,gap:`7px`,border:`1px solid ${q.borderStrong}`,borderRadius:`9px`,background:q.primary,color:q.textInverse,fontSize:`13px`,fontWeight:750,cursor:`pointer`,boxShadow:`0 7px 18px ${q.shadow}`,whiteSpace:`nowrap`},Ze={display:`grid`,gridTemplateColumns:`repeat(5, minmax(0, 1fr))`,gap:`14px`,width:`100%`,marginBottom:`20px`},Qe={minWidth:0,minHeight:`80px`,boxSizing:`border-box`,padding:`16px`,border:`1px solid ${q.border}`,borderRadius:`10px`,background:q.surface,boxShadow:`0 6px 18px ${q.shadow}`},$e={display:`block`,marginBottom:`8px`,color:q.textMuted,fontSize:`14px`,fontWeight:550,lineHeight:1.2},et={display:`block`,color:q.textPrimary,fontSize:`20px`,fontWeight:750,lineHeight:1.1},tt={width:`100%`,minWidth:0,boxSizing:`border-box`,overflow:`hidden`,border:`1px solid ${q.border}`,borderRadius:`12px`,background:q.surface,boxShadow:`0 10px 28px ${q.shadow}`},nt={display:`flex`,alignItems:`center`,justifyContent:`space-between`,gap:`14px`,minHeight:`58px`,boxSizing:`border-box`,padding:`0 14px`,borderBottom:`1px solid ${q.border}`,background:`
    linear-gradient(
      90deg,
      ${q.surfaceMuted},
      ${q.surface}
    )
  `},rt={display:`flex`,alignItems:`center`,gap:`8px`,color:q.textPrimary,fontSize:`15px`,fontWeight:750,lineHeight:1.2},it={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`7px`,minWidth:0,flexWrap:`nowrap`},at={width:`auto`,margin:0,padding:0,border:`none`,background:`transparent`},ot={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`7px`,padding:0,flexWrap:`nowrap`},st={display:`flex`,flexDirection:`row`,alignItems:`center`,gap:`5px`,minWidth:0},ct={color:q.textMuted,fontSize:`12px`,fontWeight:650,whiteSpace:`nowrap`},X={height:`31px`,boxSizing:`border-box`,padding:`0 8px`,border:`1px solid ${q.border}`,borderRadius:`7px`,outline:`none`,background:q.background,color:q.textPrimary,fontSize:`13px`,fontWeight:550},lt={...X,width:`90px`,cursor:`pointer`};({...X});var ut={display:`flex`,alignItems:`center`,gap:`6px`,marginLeft:`1px`},dt={minHeight:`31px`,padding:`0 9px`,border:`1px solid ${q.border}`,borderRadius:`7px`,background:q.surfaceMuted,color:q.textSecondary,fontSize:`12px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`},ft={minHeight:`31px`,padding:`0 11px`,border:`1px solid ${q.primary}`,borderRadius:`7px`,background:q.primary,color:q.textInverse,fontSize:`12px`,fontWeight:700,cursor:`pointer`,whiteSpace:`nowrap`},pt={minHeight:`31px`,padding:`0 10px`,border:`1px solid ${q.border}`,borderRadius:`7px`,background:q.surfaceMuted,color:q.textSecondary,fontSize:`12px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`},mt={display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minHeight:`31px`,padding:`0 9px`,border:`1px solid ${q.borderStrong}`,borderRadius:`999px`,background:q.successSoft,color:q.success,fontSize:`12px`,fontWeight:700,whiteSpace:`nowrap`},ht={width:`100%`,minWidth:`1080px`,overflowX:`auto`},gt={display:`grid`,gridTemplateColumns:J,alignItems:`center`,width:`100%`,minHeight:`34px`,boxSizing:`border-box`,padding:`0 12px`,borderBottom:`1px solid ${q.border}`,background:q.surfaceMuted},_t={minWidth:0,padding:`0 7px`,boxSizing:`border-box`,color:q.textMuted,fontSize:`12px`,fontWeight:650,lineHeight:1.2,textAlign:`left`,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`},vt={..._t,textAlign:`right`},yt={..._t,textAlign:`center`},bt={width:`100%`},xt={display:`grid`,gridTemplateColumns:J,alignItems:`center`,width:`100%`,minHeight:`64px`,boxSizing:`border-box`,padding:`0 12px`,borderBottom:`1px solid ${q.border}`,background:q.surface},St={minWidth:0,padding:`7px`,boxSizing:`border-box`,color:q.textSecondary,fontSize:`14px`,fontWeight:550,lineHeight:1.25,overflow:`hidden`,textOverflow:`ellipsis`},Ct={...St,textAlign:`right`},wt={...St,display:`flex`,alignItems:`center`,justifyContent:`center`,textAlign:`center`},Tt={...wt,fontSize:`14px`,fontWeight:700},Et={display:`flex`,flexDirection:`column`,minWidth:0,gap:`3px`},Dt={color:q.textPrimary,fontSize:`14px`,fontWeight:750,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`};q.textMuted;var Ot={color:q.textPrimary,fontSize:`14px`,fontWeight:700,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`},kt={marginTop:`4px`,color:q.textMuted,fontSize:`13px`,fontWeight:500,whiteSpace:`nowrap`},At={display:`flex`,flexDirection:`column`,minWidth:0,gap:`3px`},jt={color:q.textPrimary,fontSize:`13px`,fontWeight:750,lineHeight:1.2,whiteSpace:`nowrap`,overflow:`hidden`,textOverflow:`ellipsis`};q.textMuted;var Mt={color:q.textPrimary,fontSize:`14px`,fontWeight:700,whiteSpace:`nowrap`},Nt={display:`inline-block`,padding:`3px 7px`,borderRadius:`6px`,background:q.successSoft,color:q.success,fontSize:`14px`,fontWeight:750,whiteSpace:`nowrap`};function Pt(e){let t=e===`EMI`;return{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minWidth:`58px`,minHeight:`24px`,padding:`0 9px`,border:`1px solid ${t?q.primary:q.borderStrong}`,borderRadius:`999px`,background:t?q.accentSoft:q.surfaceMuted,color:t?q.primary:q.textSecondary,fontSize:`11px`,fontWeight:700,whiteSpace:`nowrap`}}function Ft(e){let t=String(e??``).trim().toUpperCase()===`APPROVED`;return{display:`inline-flex`,alignItems:`center`,justifyContent:`center`,minWidth:`62px`,minHeight:`24px`,padding:`0 9px`,border:`1px solid ${t?q.success:q.borderStrong}`,borderRadius:`999px`,background:t?q.successSoft:q.surfaceMuted,color:t?q.success:q.textMuted,fontSize:`11px`,fontWeight:700,whiteSpace:`nowrap`}}var It={minHeight:`28px`,padding:`0 9px`,border:`1px solid ${q.borderStrong}`,borderRadius:`6px`,background:q.accentSoft,color:q.primary,fontSize:`11px`,fontWeight:750,cursor:`pointer`,whiteSpace:`nowrap`},Lt={minHeight:`250px`,display:`flex`,flexDirection:`column`,alignItems:`center`,justifyContent:`center`,padding:`36px 24px`,boxSizing:`border-box`,textAlign:`center`,background:q.surface},Rt={color:q.textPrimary,fontSize:`15px`,fontWeight:750},zt={maxWidth:`560px`,marginTop:`8px`,color:q.textMuted,fontSize:`12px`,lineHeight:1.45},Bt={marginTop:`16px`,minHeight:`38px`,padding:`0 17px`,border:`1px solid ${q.borderStrong}`,borderRadius:`8px`,background:q.primary,color:q.textInverse,fontSize:`12px`,fontWeight:750,cursor:`pointer`},Vt={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,minHeight:`36px`,padding:`0 14px`,borderTop:`1px solid ${q.border}`,background:q.surface,boxSizing:`border-box`},Ht={color:q.textMuted,fontSize:`11px`,fontWeight:550},Ut={width:`100%`,minWidth:0,minHeight:`46px`,boxSizing:`border-box`,padding:`7px 14px`,display:`flex`,alignItems:`center`,justifyContent:`space-between`,gap:`12px`,borderTop:`1px solid ${q.border}`,background:q.surface},Wt={color:q.textMuted,fontSize:`11px`,fontWeight:550,whiteSpace:`nowrap`},Gt={display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:`5px`,flexWrap:`wrap`},Kt={minWidth:`58px`,minHeight:`30px`,padding:`0 9px`,border:`1px solid ${q.border}`,borderRadius:`7px`,background:q.surfaceMuted,color:q.textSecondary,fontSize:`10px`,fontWeight:650,cursor:`pointer`,whiteSpace:`nowrap`};function qt(e){return{minWidth:`30px`,minHeight:`30px`,padding:`0 7px`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,border:`1px solid ${e?q.primary:q.border}`,borderRadius:`7px`,background:e?q.primary:q.surfaceMuted,color:e?q.textInverse:q.textSecondary,fontSize:`10px`,fontWeight:e?750:650,cursor:`pointer`}}var Jt={minWidth:`22px`,color:q.textMuted,fontSize:`11px`,fontWeight:700,textAlign:`center`};function Yt({collection:e,index:t,tokens:n,formatCurrency:r,formatDate:a,getCollectionType:o,onView:s,closedHighlight:c}){let{theme:l}=i(),u=o(e),d={color:l.colors.text.muted,fontSize:`${n.typography.mobileLabel+ +(n.viewport===`mobile`)}px`,fontWeight:650,lineHeight:1.2,textTransform:`uppercase`,letterSpacing:`0.02em`},f={color:l.colors.text.primary,fontSize:`${n.typography.mobileValue+ +(n.viewport===`mobile`)}px`,fontWeight:650,lineHeight:1.35,minWidth:0,overflowWrap:`anywhere`},p={...f,color:l.colors.text.secondary},m=e=>{if(n.viewport!==`mobile`)return e;let t=e.fontSize;if(typeof t==`number`)return{...e,fontSize:t+1};if(typeof t==`string`){let n=/^(\d+(?:\.\d+)?)px$/.exec(t);if(n)return{...e,fontSize:`${Number(n[1])+1}px`}}return e},h={...P(n),borderTop:`1px solid ${l.colors.border.subtle}`,background:c?l.colors.status.dangerSoft:l.colors.background.surface,...c?{borderBottom:`1px solid ${l.colors.status.danger}`,boxShadow:`inset 3px 0 0 ${l.colors.status.danger}`}:{}},g=()=>({...ue(n),borderBottom:n.layout.mobileFieldSeparator?`1px solid ${l.colors.border.subtle}`:void 0}),_=(e,t,n,r=!1)=>(0,z.jsxs)(`div`,{style:g(),children:[(0,z.jsx)(`div`,{style:d,children:e}),(0,z.jsx)(`div`,{style:r?p:f,children:t})]},n),v=[_(`S.No.`,t+1,`serial`,!0),_(`Receipt`,(0,z.jsx)(`div`,{style:Et,children:(0,z.jsx)(`div`,{style:{...m(Dt),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:String(e.receiptNumber||`--`).replace(/^FIN-RCP-/i,`PAISA-RCP-`)})}),`receipt`),_(`Customer`,(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`div`,{style:{...m(Ot),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:e.customerName||`--`}),(0,z.jsx)(`div`,{style:{...m(kt),whiteSpace:`normal`},children:e.customerPhone||`--`})]}),`customer`),_(`Loan`,(0,z.jsx)(`div`,{style:At,children:(0,z.jsx)(`div`,{style:{...m(jt),whiteSpace:`normal`,overflow:`visible`,textOverflow:`clip`},children:String(e.loanNumber||`--`).replace(/^FIN-LOAN-/i,`PAISA-LOAN-`)})}),`loan`),_(`Type`,(0,z.jsx)(`span`,{style:m(Pt(u)),children:u===`EMI`?`EMI`:`Manual`}),`type`),_(`Collected`,(0,z.jsx)(`span`,{style:m(Mt),children:r(e.paymentAmount)}),`amount`),_(`Outstanding`,(0,z.jsx)(`span`,{style:m(Nt),children:r(e.outstandingBalance)}),`outstanding`),_(`Collection Date`,a(e.receiptDate||e.createdAt),`date`,!0),_(`Status`,(0,z.jsx)(`span`,{style:m(Ft(e.status)),children:e.status}),`status`),_(`View`,(0,z.jsx)(`button`,{type:`button`,onClick:()=>s(e),style:{...m(It),minHeight:`32px`,padding:`0 12px`},children:`View Collection`}),`view`)];if(n.viewport===`mobile`)return(0,z.jsx)(`article`,{style:h,children:v});let y=[];for(let e=0;e<v.length;e+=2)y.push((0,z.jsxs)(`div`,{style:A(n),children:[v[e],v[e+1]??null]},`row-${e}`));return(0,z.jsx)(`article`,{style:h,children:y})}function Z(e){return String(e??``).replace(/^FIN-(CUS|LOAN|RCP|COL)-/i,`PAISA-$1-`)}function Xt(e){return String(e??``).replace(/^FIN-(RCP|LOAN)-/i,`PAISA-$1-`)}var Zt=`FINORA_V2_OPEN_COLLECTION_STUDIO`,Qt=10;function Q(e){return typeof e==`number`&&Number.isFinite(e)?e:0}function $(e){return new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,maximumFractionDigits:0}).format(Q(e)).replace(/^\u20B9\s*/,`₹ `)}function $t(e){if(!e)return`--`;let t=new Date(e);return Number.isNaN(t.getTime())?`--`:`${String(t.getDate()).padStart(2,`0`)}/${String(t.getMonth()+1).padStart(2,`0`)}/${t.getFullYear()}`}function en(e){if(!e)return``;if(/^\d{4}-\d{2}-\d{2}$/.test(e))return e;let t=new Date(e);return Number.isNaN(t.getTime())?``:`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,`0`)}-${String(t.getDate()).padStart(2,`0`)}`}function tn(e){return e.receiptDate||e.createdAt||e.updatedAt||``}function nn(e){return Array.isArray(e.selectedEmiNumbers)&&e.selectedEmiNumbers.length>0||e.collectionType===`emi`?`EMI`:`MANUAL`}function rn(e){let t=[e.updatedAt,e.createdAt,e.receiptDate];for(let e of t){if(!e)continue;let t=new Date(e).getTime();if(Number.isFinite(t))return t}return 0}function an(){return(0,z.jsx)(`svg`,{width:`15`,height:`15`,viewBox:`0 0 24 24`,fill:`none`,"aria-hidden":`true`,children:(0,z.jsx)(`path`,{d:`M12 5v14M5 12h14`,stroke:`currentColor`,strokeWidth:`2`,strokeLinecap:`round`})})}function on(e){if(!e)return;let t=e.parentElement;for(;t;){let e=window.getComputedStyle(t).overflowY;/^(auto|scroll|overlay|hidden)$/.test(e)&&t.scrollTop!==0&&(t.scrollTop=0),t=t.parentElement}let n=document.scrollingElement;n&&n.scrollTop!==0&&(n.scrollTop=0)}function sn({collectionCreateDisabled:e,collectionCreateTitle:t}){let n=c(l()?.businessDate)??``,{theme:r}=i(),{tokens:f}=ae(),m={"--finora-theme-background-page":r.colors.background.page,"--finora-theme-page":r.colors.background.page,"--finora-theme-background-surface":r.colors.background.surface,"--finora-theme-surface":r.colors.background.surface,"--finora-theme-background-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-surface-muted":r.colors.background.surfaceMuted,"--finora-theme-text-primary":r.colors.text.primary,"--finora-theme-text-secondary":r.colors.text.secondary,"--finora-theme-text-muted":r.colors.text.muted,"--finora-theme-text-inverse":r.colors.text.inverse,"--finora-theme-border-default":r.colors.border.default,"--finora-theme-border-strong":r.colors.border.strong,"--finora-theme-brand-primary":r.colors.brand.primary,"--finora-theme-brand-accent-soft":r.colors.brand.accentSoft,"--finora-theme-success":r.colors.status.success,"--finora-theme-success-soft":r.colors.status.successSoft,"--finora-theme-info":r.colors.status.info,"--finora-theme-info-soft":r.colors.status.infoSoft,"--finora-theme-warning":r.colors.status.warning,"--finora-theme-warning-soft":r.colors.status.warningSoft,"--finora-theme-overlay-shadow":r.colors.overlay.shadow},h={...Ke,...le(f),...m},g={...qe,...pe(f)},_={...Ze,...ie(f),...f.viewport!==`mobile`&&f.viewport!==`tablet`?{gridTemplateColumns:`repeat(5, minmax(0, 1fr))`}:{}},v={...Qe,...de(f)},ee={...ot,...fe(f)},b={...nt,...M(f),paddingTop:f.viewport===`mobile`?`18px`:f.viewport===`tablet`?`8px`:void 0,paddingBottom:f.viewport===`mobile`?`12px`:f.viewport===`tablet`?`8px`:void 0},x={...it,...D(f),width:f.viewport===`mobile`||f.viewport===`tablet`?`100%`:void 0},[S,C]=(0,R.useState)([]),[w,T]=(0,R.useState)([]),[E,ne]=(0,R.useState)(null),[re,oe]=(0,R.useState)(!0),[se,ce]=(0,R.useState)(!1),[O,k]=(0,R.useState)(1),[A,j]=(0,R.useState)(1),[ue,N]=(0,R.useState)(`ALL`),[P,me]=(0,R.useState)(``),[F,he]=(0,R.useState)(``),[I,ve]=(0,R.useState)(`ALL`),[xe,we]=(0,R.useState)(``),[Ae,B]=(0,R.useState)(``),V=(0,R.useCallback)(async(e=!1)=>{e?ce(!0):oe(!0);try{let e=Ee(),[t,n]=await Promise.all([De(),ke()]);L(e),T(n);let r=await je(t,n);L(e);let i=[...r].sort((e,t)=>rn(t)-rn(e));C(i),ne(e=>{if(!e)return null;let t=e;return i.find(n=>{let r=n;return t.id&&r.id?t.id===r.id:n.receiptNumber===e.receiptNumber&&n.loanId===e.loanId})??e})}catch(e){console.error(`FINORA COLLECTIONS OFFICE LOAD ERROR:`,e),C([]),T([])}finally{oe(!1),ce(!1)}},[]);(0,R.useEffect)(()=>{V()},[V]),(0,R.useEffect)(()=>{let e=!1,t=!1,n=()=>{t||e||(e=!0,queueMicrotask(()=>{e=!1,t||V(!0)}))};window.addEventListener(`FINORA_COLLECTION_UPDATED`,n),window.addEventListener(`FINORA_LOAN_UPDATED`,n),window.addEventListener(`online`,n);let r=Oe(n);return()=>{t=!0,window.removeEventListener(`FINORA_COLLECTION_UPDATED`,n),window.removeEventListener(`FINORA_LOAN_UPDATED`,n),window.removeEventListener(`online`,n),r()}},[V]);let H=r.id===`royal-navy`||r.id===`amethyst`||r.id===`emerald`,[U,Ne]=(0,R.useState)(()=>window.sessionStorage.getItem(`finora:receipt-page:collections`)===`1`),[W,Pe]=(0,R.useState)(``),[Fe,Ie]=(0,R.useState)(``),[Le,Re]=(0,R.useState)(``),[ze,Be]=(0,R.useState)(``),[G,Ve]=(0,R.useState)(``),[He,Ue]=(0,R.useState)(!1),[We,K]=(0,R.useState)(U);(0,R.useEffect)(()=>{We!==U&&(K(U),U&&V(!0))},[U,We,V]);let q=(0,R.useMemo)(()=>{let e=n,t=S.filter(t=>en(tn(t))===e),r=S.reduce((e,t)=>e+Q(t.paymentAmount),0),i=S.reduce((e,t)=>e+Q(t.discountAmount),0),a=w.reduce((e,t)=>{let n=String(t.status??``).trim().toUpperCase(),r=Q(t.outstanding);return(n===`ACTIVE`||n===`RUNNING`)&&r>0?e+r:e},0);return{total:S.length,today:t.length,collected:r,discount:i,outstanding:a}},[n,S,w]),J=(0,R.useMemo)(()=>S.filter(e=>{let t=nn(e);if(I!==`ALL`&&I!==t)return!1;let n=en(tn(e));return!(xe&&(!n||n<xe)||Ae&&(!n||n>Ae))}),[S,I,xe,Ae]),X=Math.max(1,Math.ceil(J.length/Qt)),sn=(O-1)*Qt,un=J.slice(sn,sn+Qt),dn=J.length===0?0:sn+1,fn=Math.min(sn+Qt,J.length);(0,R.useEffect)(()=>{O>X&&k(X);let e=Math.floor((X-1)/5)*5+1;j(t=>Math.min(t,e))},[O,X]);let pn=Math.min(X,A+4),mn=A>1,hn=pn<X,gn=(0,R.useMemo)(()=>{let e=pn-A+1;return Array.from({length:e},(e,t)=>A+t)},[pn,A]);function _n(){j(e=>Math.max(1,e-5))}function vn(){let e=Math.floor((X-1)/5)*5+1;j(t=>Math.min(e,t+5))}async function yn(){if(P&&F&&P>F){await Se(`From Date cannot be later than To Date.`);return}ve(ue),we(P),B(F),k(1)}function bn(){N(`ALL`),me(``),he(``),ve(`ALL`),we(``),B(``),k(1)}function xn(){window.dispatchEvent(new CustomEvent(Zt))}let Sn=E?w.find(e=>e.id===E.loanId):void 0;if(E)return(0,z.jsx)(Te,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,z.jsx)(Ge,{collection:E,loanDocuments:Sn?.documents??[],onBack:()=>ne(null)})});if(U){let e=W.trim().toLowerCase(),t=S.filter(t=>{let n=[t.customerName,t.customerId,t.receiptNumber,t.collectionNumber,t.loanId].map(e=>String(e??``)).join(` `).toLowerCase(),r=String(t.receiptDate??``).slice(0,10);return(!e||n.includes(e))&&(!Fe||r>=Fe)&&(!Le||r<=Le)}),n=Y.backgroundColor??Y.background,r=typeof n==`string`?n:`currentColor`;return(0,z.jsx)(Te,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,z.jsxs)(`main`,{className:`finora-receipts-page`,style:{...h,display:`grid`,gap:14,alignContent:`start`,paddingTop:20},children:[(0,z.jsxs)(`header`,{className:`finora-receipts-heading`,children:[(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`h1`,{style:{...Ye,fontSize:24,margin:`0 0 4px`},children:`Share Receipts`}),(0,z.jsx)(`p`,{style:Xe,children:`Search and manage your saved collection receipts.`})]}),(0,z.jsx)(`button`,{type:`button`,className:`finora-receipts-back`,onClick:()=>(window.sessionStorage.removeItem(`finora:receipt-page:collections`),Ne(!1)),style:{color:H?`var(--finora-theme-text-primary)`:r,border:H?`1px solid var(--finora-theme-border-strong)`:`1px solid ${r}`,background:`transparent`},children:(0,z.jsxs)(`span`,{style:{display:`inline-flex`,alignItems:`center`,gap:8},children:[(0,z.jsx)(p,{size:18,strokeWidth:1.9,"aria-hidden":`true`}),`Back to Collections`]})})]}),(0,z.jsxs)(`section`,{className:`finora-receipts-panel`,children:[(0,z.jsxs)(`div`,{className:`finora-receipts-toolbar`,children:[(0,z.jsxs)(`div`,{children:[(0,z.jsx)(`h2`,{style:{margin:0,fontSize:19,fontWeight:700},children:`Receipt Library`}),(0,z.jsx)(`p`,{style:{fontSize:12,color:`var(--finora-theme-text-secondary)`},children:`Find a receipt by customer, number or date.`})]}),(0,z.jsxs)(`span`,{className:`finora-receipts-count`,children:[t.length,` Receipts`]})]}),(0,z.jsx)(`style`,{children:`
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
            `}),(0,z.jsxs)(`div`,{className:`finora-receipts-filters`,children:[(0,z.jsxs)(`label`,{children:[(0,z.jsx)(`span`,{children:`Customer / Receipt Search`}),(0,z.jsx)(`input`,{type:`search`,value:W,placeholder:`Search saved receipts...`,onChange:e=>Pe(e.target.value)})]}),(0,z.jsxs)(`div`,{className:`finora-r206-date-controls`,children:[(0,z.jsxs)(`div`,{className:`finora-r206-date-field`,children:[(0,z.jsx)(`span`,{className:`finora-r206-date-label`,children:`FROM`}),(0,z.jsx)(y,{value:Fe,onChange:Ie,max:Le||void 0,ariaLabel:`From Date`,placeholder:`DD/MM/YYYY`,allowClear:!1})]}),(0,z.jsxs)(`div`,{className:`finora-r206-date-field`,children:[(0,z.jsx)(`span`,{className:`finora-r206-date-label`,children:`TO`}),(0,z.jsx)(y,{value:Le,onChange:Re,min:Fe||void 0,ariaLabel:`To Date`,placeholder:`DD/MM/YYYY`,allowClear:!1})]})]}),(0,z.jsx)(`button`,{type:`button`,className:`finora-receipts-clear`,onClick:()=>{Pe(``),Ie(``),Re(``)},children:`Clear Filters`})]}),(0,z.jsx)(`div`,{className:`finora-receipts-toolbar`,children:(0,z.jsx)(`span`,{style:{fontSize:12,color:`var(--finora-theme-text-secondary)`},children:`Newest first`})}),(0,z.jsx)(`style`,{children:`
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
            `}),(0,z.jsx)(`div`,{className:`finora-receipts-list`,children:t.length===0?(0,z.jsxs)(`div`,{className:`finora-receipts-empty`,children:[(0,z.jsx)(`strong`,{children:`No Receipts Found`}),(0,z.jsx)(`span`,{children:`Saved collections matching your filters will appear here.`})]}):t.map((e,t)=>{let n=[e.loanId,e.receiptNumber,t].join(`:`),r=ze===n,i=async t=>{if(He)return;Ue(!0);let r=s.isNativePlatform()&&s.getPlatform()===`android`,i=r?u(t===`preview`?`Preparing Collection Receipt Preview...`:t===`download`?`Preparing Collection Receipt PNG...`:t===`whatsapp`?`Preparing Receipt for WhatsApp...`:`Preparing Collection Receipt to Share...`):null;try{let a=Ee(),s=await De();L(a);let c=s.filter(t=>t.receiptNumber===e.receiptNumber&&t.collectionNumber===e.collectionNumber&&t.loanId===e.loanId&&t.customerId===e.customerId);if(c.length!==1)throw Error(`COLLECTION_RECEIPT_IDENTITY_NOT_CONFIRMED`);let l=c[0],u=/^PAISA-RCP-(\d{6})-(\d{3})-(\d{3})$/.exec(l.receiptNumber),f=u&&Number(u[3])>1?`PAISA-RCP-`+u[1]+`-`+u[2]+`-`+String(Number(u[3])-1).padStart(3,`0`):null,p=f?s.filter(e=>e.loanId===l.loanId&&e.customerId===l.customerId&&e.receiptNumber===f):[],m=await je([...c,...p]);L(a);let h=m.filter(e=>e.receiptNumber===l.receiptNumber&&e.collectionNumber===l.collectionNumber&&e.loanId===l.loanId&&e.customerId===l.customerId);if(h.length!==1)throw Error(`ENRICHED_RECEIPT_IDENTITY_INVALID`);let g=h[0],_=await ln(g);if(L(a),t===`preview`){Be(n),Ve(_.dataUrl);return}if(t===`whatsapp`&&!r&&/Windows/i.test(navigator.userAgent)){if(_.blob.type!==`image/png`||!_.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Receipt is not a valid PNG image.`);let e=window.finoraReceiptClipboard;if(!e?.copyPng){L(a),cn(_.blob,_.filename),await Ce({kind:`success`,heading:`Receipt Image Ready`,message:`Attach the downloaded receipt image in WhatsApp.`,confirmLabel:`Close`});return}let t=await e.copyPng(_.dataUrl);if(!t.ok)throw Error(t.error??`Receipt photo clipboard failed.`);await Ce({kind:`success`,heading:`Receipt Photo Copied`,message:`Open WhatsApp and paste the photo using Ctrl+V.`,confirmLabel:`Open WhatsApp`,cancelLabel:`Close`,showCancel:!0})&&window.open(`https://web.whatsapp.com/`,`_blank`,`noopener,noreferrer`);return}if(r&&(t===`share`||t===`whatsapp`)){let{Filesystem:e,Directory:t}=await o(async()=>{let{Filesystem:e,Directory:t}=await import(`./esm-BCLiJA7P.js`).then(e=>e.n);return{Filesystem:e,Directory:t}},__vite__mapDeps([0,1,2,3,4,5,6,7,8]),import.meta.url),{Share:n}=await o(async()=>{let{Share:e}=await import(`./esm-BvLWjkqi.js`).then(e=>e.n);return{Share:e}},__vite__mapDeps([9,1,2,3,4,5,6,7]),import.meta.url);if(!_.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection receipt PNG data is invalid.`);let r=_.filename.replace(/[^a-zA-Z0-9_.-]/g,`_`).slice(0,120);await e.writeFile({path:`finora_receipt_share/.nomedia`,data:``,directory:t.Cache,recursive:!0});let a=await e.writeFile({path:`finora_receipt_share/${Date.now()}_${r}`,data:_.dataUrl.split(`,`)[1],directory:t.Cache,recursive:!0});if(!a.uri)throw Error(`Collection receipt cache URI missing.`);i!==null&&d(i);try{await n.share({title:`PAISARULE Collection Receipt`,files:[a.uri],dialogTitle:`Share collection receipt photo`})}catch(e){let t=e instanceof Error?e.message:String(e),n=e instanceof Error?e.name:``;if(!(n===`AbortError`||n===`Canceled`||n===`Cancelled`||/^(share\s+)?cancel(?:ed|led)$/i.test(t.trim())||/^user\s+cancel(?:ed|led)$/i.test(t.trim())))throw e}return}if(t===`download`){if(r){let{registerPlugin:t}=await o(async()=>{let{registerPlugin:e}=await import(`./dist-HxONCgc5.js`).then(e=>e.a);return{registerPlugin:e}},__vite__mapDeps([7,1]),import.meta.url),n=t(`FinoraControl`);if(!_.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection receipt PNG data is invalid.`);let r=(e,t)=>String(e??``).trim().replace(/[^A-Za-z0-9_-]+/g,`_`).replace(/^_+|_+$/g,``).slice(0,46)||t,i=`${r(e.customerName,`Customer`)}_${r(e.collectionNumber??e.receiptNumber,`Collection`)}.png`,a=await n.saveReceiptPngToGallery({receiptType:`collection`,filename:i,pngBase64:_.dataUrl.split(`,`)[1]});if(!a.success||!a.saved)throw Error(`Android Gallery did not confirm collection receipt save.`);Ce({kind:`success`,heading:`Receipt Saved Successfully`,message:`Gallery Folder: ${a.album??`Paisarule Collection Receipts`}\nImage: ${a.filename??i}`,confirmLabel:`Done`});return}let t=window.finoraReceiptPictures;if(!t?.savePng){L(a),cn(_.blob,_.filename);return}if(!_.dataUrl.startsWith(`data:image/png;base64,`))throw Error(`Collection Receipt PNG data is invalid.`);let n=(e,t)=>String(e??``).trim().replace(/[^A-Za-z0-9_-]+/g,`_`).replace(/^_+|_+$/g,``).slice(0,46)||t,i=`${n(e.customerName,`Customer`)}_${n(e.collectionNumber??e.receiptNumber,`Collection`)}.png`,s=await t.savePng({receiptType:`collection`,fileName:i,dataBase64:_.dataUrl.split(`,`)[1]});if(!s.success)throw Error(`Windows Pictures save failed: ${s.errorCode}`);if(!s.saved)throw Error(`Windows did not confirm Collection PNG save.`);Ce({kind:`success`,heading:`Receipt Saved Successfully`,message:`Pictures Folder: ${s.album}\nImage: ${s.fileName}`,confirmLabel:`Done`});return}let v=new File([_.blob],_.filename,{type:`image/png`});if(typeof navigator.share==`function`&&typeof navigator.canShare==`function`&&navigator.canShare({files:[v]}))try{i!==null&&d(i),await navigator.share({files:[v],title:`PAISARULE Payment Receipt`,text:`Receipt ${Z(e.receiptNumber)}`});return}catch(e){if(e instanceof Error&&e.name===`AbortError`)return}cn(_.blob,_.filename),t===`whatsapp`?window.alert(`Receipt PNG downloaded. Attach this image in WhatsApp. Automatic WhatsApp Web file attachment is unavailable.`):window.alert(`Native file sharing is unavailable. Receipt PNG downloaded instead.`)}catch(e){console.error(`PAISARULE RECEIPT IMAGE ERROR:`,e),t===`download`?Ce({kind:`error`,heading:`Receipt Download Failed`,message:`Collection Receipt PNG could not be saved.
Reason: ${(e instanceof Error?e.message:String(e))||`Unknown save error`}`,confirmLabel:`Close`}):window.alert(`Unable to create the receipt image. No receipt was shared.`)}finally{i!==null&&d(i),Ue(!1)}};return(0,z.jsxs)(`article`,{className:`finora-receipts-item`,children:[(0,z.jsxs)(`div`,{className:`finora-receipts-info`,children:[(0,z.jsx)(`strong`,{style:{fontSize:`calc(1em + 2px)`},children:e.customerName||`Customer`}),(0,z.jsx)(`span`,{children:Z(e.receiptNumber||`--`)}),(0,z.jsxs)(`small`,{style:{fontSize:`1em`,fontWeight:500},children:[String(e.receiptDate||`--`).slice(0,10).split(`-`).reverse().join(`-`),` · `,e.paymentMethod?.toUpperCase()||`--`]})]}),(0,z.jsx)(`div`,{className:`finora-receipts-money`,children:$(Number(e.paymentAmount||0))}),(0,z.jsxs)(`div`,{className:`finora-r161-actions`,children:[(0,z.jsxs)(`button`,{type:`button`,disabled:He,onClick:()=>void i(`preview`),children:[(0,z.jsx)(_e,{size:16}),`Preview`]}),(0,z.jsxs)(`button`,{type:`button`,disabled:He,onClick:()=>void i(`download`),children:[(0,z.jsx)(ge,{size:16}),`Download Image`]}),(0,z.jsxs)(`button`,{type:`button`,className:`finora-r161-whatsapp`,disabled:He,onClick:()=>void i(`whatsapp`),children:[!s.isNativePlatform()&&/Windows/i.test(navigator.userAgent)?(0,z.jsx)(te,{size:17}):(0,z.jsx)(ye,{size:17}),`WhatsApp`]})]}),r&&G&&(0,Me.createPortal)((0,z.jsx)(`div`,{role:`presentation`,onClick:()=>{Be(``),Ve(``)},style:{position:`fixed`,inset:0,zIndex:1e5,display:`flex`,alignItems:`center`,justifyContent:`center`,padding:16,boxSizing:`border-box`,background:`rgba(12, 20, 35, 0.76)`,backdropFilter:`blur(6px)`},children:(0,z.jsxs)(`div`,{role:`dialog`,"aria-modal":`true`,"aria-label":`Preview Receipt ${Z(e.receiptNumber)}`,tabIndex:-1,onKeyDown:e=>{e.key===`Escape`&&(Be(``),Ve(``))},onClick:e=>e.stopPropagation(),style:{width:`min(520px, 100%)`,maxHeight:`calc(100dvh - 32px)`,display:`flex`,flexDirection:`column`,overflow:`hidden`,borderRadius:18,background:`#FFFFFF`,border:`1px solid rgba(184, 134, 11, 0.3)`,boxShadow:`0 24px 80px rgba(0, 0, 0, 0.32)`},children:[(0,z.jsxs)(`div`,{style:{display:`flex`,justifyContent:`space-between`,alignItems:`center`,gap:12,padding:`14px 18px`,borderBottom:`1px solid #E2E8F0`},children:[(0,z.jsxs)(`div`,{style:{minWidth:0},children:[(0,z.jsx)(`strong`,{style:{display:`block`,color:`#122540`,fontSize:17,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`},children:`PAISARULE Receipt Preview`}),(0,z.jsx)(`span`,{style:{display:`block`,marginTop:4,fontSize:11,fontFamily:`Segoe UI, Arial, sans-serif`,color:`#64748B`,overflowWrap:`anywhere`},children:Z(e.receiptNumber)})]}),(0,z.jsx)(`button`,{type:`button`,"aria-label":`Close Receipt Preview`,onClick:()=>{Be(``),Ve(``)},style:{flexShrink:0,padding:`8px 14px`,borderRadius:9,border:`1px solid #CBD5E1`,background:`#F1F5F9`,color:`#122540`,fontSize:12,fontWeight:700,cursor:`pointer`},children:`Close`})]}),(0,z.jsx)(`div`,{style:{minHeight:0,overflow:`auto`,background:`#E9EDF3`,padding:12,textAlign:`center`},children:(0,z.jsx)(`img`,{src:G,alt:`PAISARULE receipt ${Z(e.receiptNumber)}`,style:{display:`block`,width:`100%`,maxWidth:460,height:`auto`,margin:`0 auto`,borderRadius:10,boxShadow:`0 6px 22px rgba(0, 0, 0, 0.12)`}})})]})}),document.body)]},n)})})]}),(0,z.jsx)(`style`,{children:`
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
`})]})})}return(0,z.jsx)(Te,{department:`Collections`,allowScroll:!0,showHeader:!1,children:(0,z.jsxs)(`main`,{ref:on,style:{...h,marginTop:0,paddingTop:`16px`},children:[(0,z.jsxs)(`section`,{style:g,children:[(0,z.jsxs)(`div`,{style:Je,children:[(0,z.jsx)(`h1`,{style:Ye,children:`Collections Office`}),(0,z.jsx)(`p`,{style:Xe,children:`Manage, review and record customer collections.`})]}),(0,z.jsxs)(`div`,{className:`finora-collection-header-actions`,style:{display:`flex`,alignItems:`center`,justifyContent:`flex-end`,gap:10,marginLeft:`auto`,flexWrap:`wrap`,width:f.viewport===`mobile`?`100%`:void 0},children:[(0,z.jsxs)(`button`,{className:`finora-r192-share-button`,type:`button`,onClick:()=>(window.sessionStorage.setItem(`finora:receipt-page:collections`,`1`),Ne(!0)),style:{...Y,background:`var(--finora-theme-background-surface)`,color:H?`var(--finora-theme-text-primary)`:typeof Y.backgroundColor==`string`?Y.backgroundColor:typeof Y.background==`string`?Y.background:`currentColor`,border:`1px solid ${H?`var(--finora-theme-border-strong)`:typeof Y.backgroundColor==`string`?Y.backgroundColor:typeof Y.background==`string`?Y.background:`currentColor`}`,display:`inline-flex`,alignItems:`center`,justifyContent:`center`,gap:8,marginRight:0,width:f.viewport===`mobile`?`100%`:void 0},children:[(0,z.jsx)(be,{size:17}),`Share Receipts`]}),(0,z.jsxs)(`button`,{type:`button`,onClick:xn,disabled:e,title:t??`New Collection`,style:{...Y,...e?{opacity:.55,cursor:`not-allowed`}:{},width:f.viewport===`mobile`?`100%`:void 0},children:[(0,z.jsx)(an,{}),`New Collection`]})]})]}),(0,z.jsxs)(`section`,{style:_,children:[(0,z.jsxs)(`article`,{style:v,children:[(0,z.jsx)(`span`,{style:$e,children:`Total Collections`}),(0,z.jsx)(`strong`,{style:et,children:q.total})]}),(0,z.jsxs)(`article`,{style:v,children:[(0,z.jsx)(`span`,{style:$e,children:`Today Collections`}),(0,z.jsx)(`strong`,{style:et,children:q.today})]}),(0,z.jsxs)(`article`,{style:v,children:[(0,z.jsx)(`span`,{style:$e,children:`Total Collected`}),(0,z.jsx)(`strong`,{style:et,children:$(q.collected)})]}),(0,z.jsxs)(`article`,{style:v,children:[(0,z.jsx)(`span`,{style:$e,children:`Total Discount`}),(0,z.jsx)(`strong`,{style:et,children:$(q.discount)})]}),(0,z.jsxs)(`article`,{style:v,children:[(0,z.jsx)(`span`,{style:$e,children:`Total Outstanding`}),(0,z.jsx)(`strong`,{style:et,children:$(q.outstanding)})]})]}),(0,z.jsxs)(`section`,{style:{...tt,...f.viewport===`mobile`?{paddingBottom:`18px`}:{}},children:[(0,z.jsxs)(`header`,{style:{...b,...f.viewport===`mobile`?{width:`100%`,minHeight:0,height:`auto`,maxHeight:`none`,display:`flex`,flexDirection:`column`,alignItems:`stretch`,gap:`12px`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,z.jsxs)(`div`,{style:rt,children:[(0,z.jsx)(`span`,{style:{width:`3px`,height:`16px`,borderRadius:`3px`,flexShrink:0,background:r.colors.brand.primary,boxShadow:`0 0 10px ${r.colors.overlay.shadow}`}}),`Collection Portfolio`]}),(0,z.jsxs)(`div`,{style:{...x,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gap:`8px`,alignItems:`stretch`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,z.jsx)(`div`,{style:{...at,...f.viewport===`mobile`?{width:`100%`,minWidth:0,margin:0,display:`block`,overflow:`visible`,boxSizing:`border-box`}:{}},children:(0,z.jsxs)(`div`,{style:{...ee,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gap:`8px`,alignItems:`stretch`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,z.jsxs)(`div`,{style:{...st,...f.viewport===`mobile`?{width:`100%`,minWidth:0,gridColumn:`1 / -1`,boxSizing:`border-box`}:{}},children:[(0,z.jsx)(`label`,{style:ct,children:`Type`}),(0,z.jsxs)(`select`,{value:ue,onChange:e=>N(e.target.value),style:{...lt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,boxSizing:`border-box`}:{}},children:[(0,z.jsx)(`option`,{value:`ALL`,children:`All`}),(0,z.jsx)(`option`,{value:`EMI`,children:`EMI`}),(0,z.jsx)(`option`,{value:`MANUAL`,children:`Manual`})]})]}),(0,z.jsx)(`div`,{style:{gridColumn:f.viewport===`mobile`?`auto`:`span 2`,minWidth:0,width:`100%`},children:(0,z.jsx)(y,{mode:`range`,value:{from:P,to:F},onChange:e=>{me(e.from),he(e.to)},fromLabel:`From`,toLabel:`To`,placeholder:`DD/MM/YYYY`,ariaLabel:`Collection Portfolio Date Range`,showDuration:!0})}),(0,z.jsxs)(`div`,{style:{...ut,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,height:`auto`,minHeight:`32px`,maxHeight:`none`,margin:0,marginLeft:0,marginRight:0,paddingTop:`48px`,display:`grid`,gridTemplateColumns:`minmax(0, 1fr)`,gridAutoRows:`minmax(32px, auto)`,gap:`8px`,gridColumn:`1 / -1`,alignItems:`stretch`,alignSelf:`stretch`,position:`static`,visibility:`visible`,overflow:`visible`,boxSizing:`border-box`}:{}},children:[(0,z.jsx)(`button`,{type:`button`,onClick:bn,style:{...dt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:`Clear`}),(0,z.jsx)(`button`,{type:`button`,onClick:yn,style:{...ft,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:`Apply`})]})]})}),(0,z.jsx)(`button`,{type:`button`,disabled:se,onClick:()=>void V(!0),style:{...pt,...f.viewport===`mobile`?{width:`100%`,minWidth:0,maxWidth:`none`,display:`flex`,alignItems:`center`,justifyContent:`center`,position:`static`,visibility:`visible`,opacity:1,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:se?`Refreshing...`:`Refresh`}),(0,z.jsxs)(`span`,{style:{...mt,marginBottom:f.viewport===`mobile`?`10px`:void 0,...f.viewport===`mobile`?{width:`100%`,minWidth:0,display:`flex`,alignItems:`center`,justifyContent:`center`,gridColumn:`1 / -1`,alignSelf:`stretch`,boxSizing:`border-box`}:{}},children:[J.length,` `,J.length===1?`Collection`:`Collections`]})]})]}),re?(0,z.jsx)(a,{message:`Loading Collections...`}):J.length===0?(0,z.jsxs)(`div`,{style:Lt,children:[(0,z.jsx)(`div`,{style:Rt,children:S.length===0?`No Collections Found`:`No Collections Match Filters`}),(0,z.jsx)(`div`,{style:zt,children:S.length===0?`Create a new customer collection to begin the portfolio.`:`Change the collection type or date filters.`}),S.length===0?(0,z.jsx)(`button`,{type:`button`,onClick:xn,disabled:e,title:t??`New Collection`,style:Bt,children:`New Collection`}):null]}):(0,z.jsx)(z.Fragment,{children:f.layout.tableVisible?(0,z.jsxs)(z.Fragment,{children:[(0,z.jsxs)(`div`,{style:ht,children:[(0,z.jsxs)(`div`,{style:gt,children:[(0,z.jsx)(`div`,{style:yt,children:`S.No`}),(0,z.jsx)(`div`,{style:_t,children:`Receipt`}),(0,z.jsx)(`div`,{style:_t,children:`Customer`}),(0,z.jsx)(`div`,{style:_t,children:`Loan`}),(0,z.jsx)(`div`,{style:yt,children:`Type`}),(0,z.jsx)(`div`,{style:vt,children:`Collected`}),(0,z.jsx)(`div`,{style:vt,children:`Outstanding`}),(0,z.jsx)(`div`,{style:yt,children:`Date`}),(0,z.jsx)(`div`,{style:yt,children:`Status`}),(0,z.jsx)(`div`,{style:yt})]}),(0,z.jsx)(`div`,{style:bt,children:un.map((e,t)=>{let n=e,i=nn(e);return(0,z.jsxs)(`div`,{style:{...xt,...Q(e.outstandingBalance)<=0?{borderBottom:`1px solid ${r.colors.status.danger}`,background:r.colors.status.dangerSoft,boxShadow:`inset 3px 0 0 ${r.colors.status.danger}`}:{}},children:[(0,z.jsx)(`div`,{style:Tt,children:t+1}),(0,z.jsx)(`div`,{style:Et,children:(0,z.jsx)(`div`,{style:Dt,children:Xt(e.receiptNumber||`--`)})}),(0,z.jsxs)(`div`,{style:St,children:[(0,z.jsx)(`div`,{style:Ot,children:e.customerName||`--`}),(0,z.jsx)(`div`,{style:kt,children:e.customerPhone||`--`})]}),(0,z.jsx)(`div`,{style:At,children:(0,z.jsx)(`div`,{style:jt,children:Xt(e.loanNumber||`--`)})}),(0,z.jsx)(`div`,{style:wt,children:(0,z.jsx)(`span`,{style:Pt(i),children:i===`EMI`?`EMI`:`Manual`})}),(0,z.jsx)(`div`,{style:Ct,children:(0,z.jsx)(`span`,{style:Mt,children:$(e.paymentAmount)})}),(0,z.jsx)(`div`,{style:Ct,children:(0,z.jsx)(`span`,{style:Nt,children:$(e.outstandingBalance)})}),(0,z.jsx)(`div`,{style:wt,children:$t(tn(e))}),(0,z.jsx)(`div`,{style:wt,children:(0,z.jsx)(`span`,{style:{...Ft(e.status),...Q(e.outstandingBalance)<=0?{border:`1px solid ${r.colors.status.danger}`,background:r.colors.status.dangerSoft,color:r.colors.status.danger}:{}},children:Q(e.outstandingBalance)<=0?`Closed`:e.status})}),(0,z.jsx)(`div`,{style:wt,children:(0,z.jsx)(`button`,{type:`button`,onClick:()=>ne(e),style:It,children:`View`})})]},n.id||`${e.receiptNumber}-${e.loanId}-${t}`)})})]}),(0,z.jsxs)(`div`,{style:Ut,children:[(0,z.jsxs)(`span`,{style:Wt,children:[`Showing `,dn,` to `,fn,` of`,` `,J.length,` collections`]}),(0,z.jsxs)(`div`,{style:Gt,children:[(0,z.jsx)(`button`,{type:`button`,disabled:!mn,onClick:()=>{_n()},style:{...Kt,opacity:mn?1:.45,cursor:mn?`pointer`:`default`},children:`? Previous`}),gn.map(e=>e===`ellipsis-start`||e===`ellipsis-end`?(0,z.jsx)(`span`,{style:Jt,children:`…`},e):(0,z.jsx)(`button`,{type:`button`,onClick:()=>{k(e)},style:qt(e===O),children:e},e)),(0,z.jsx)(`button`,{type:`button`,disabled:!hn,onClick:()=>{vn()},style:{...Kt,opacity:hn?1:.45,cursor:hn?`pointer`:`default`},children:`Next ?`})]})]})]}):(0,z.jsxs)(`div`,{style:{width:`100%`,minWidth:0,display:`flex`,flexDirection:`column`,gap:`${f.layout.mobileRecordGap}px`},children:[un.map((e,t)=>{let n=e;return(0,z.jsx)(Yt,{collection:e,index:sn+t,tokens:f,formatCurrency:$,formatDate:$t,getCollectionType:nn,closedHighlight:Q(e.outstandingBalance)<=0,onView:ne},n.id||`${e.receiptNumber}-${e.loanId}-${t}`)}),(0,z.jsx)(`div`,{style:Vt,children:(0,z.jsxs)(`span`,{style:Ht,children:[`Showing 1 to `,J.length,` of`,` `,J.length,` collections`]})})]})})]})]})})}function cn(e,t){let n=URL.createObjectURL(e),r=document.createElement(`a`);r.href=n,r.download=t,document.body.appendChild(r),r.click(),r.remove(),window.setTimeout(()=>URL.revokeObjectURL(n),6e4)}async function ln(e){let t=document.createElement(`canvas`);t.width=1800,t.height=2800;let n=t.getContext(`2d`);if(!n)throw Error(`Receipt canvas unavailable.`);n.scale(2,2);let r=e=>`₹`+(Number.isFinite(e)?e:0).toLocaleString(`en-IN`,{maximumFractionDigits:2}),i=e=>String(e??``).trim()||`--`,a=e=>{let t=i(e),n=t.slice(0,10),r=/^(\d{4})-(\d{2})-(\d{2})$/.exec(n);return r?`${r[3]}-${r[2]}-${r[1]}`:t},o=xe(),s=e,c=typeof s.businessId==`string`?s.businessId.trim():``,l=typeof s.branchId==`string`?s.branchId.trim():``,u=o?.ownerId?.trim()&&o.businessId?.trim()&&o.branchId?.trim()?{ownerId:o.ownerId.trim(),businessId:o.businessId.trim(),branchId:o.branchId.trim()}:null,d=!!(u&&(!c||c===u.businessId)&&(!l||l===u.branchId)),f=`Not recorded`,p=`Not recorded`;if(u&&d){let e=await we(u);if(e.success)f=e.data.businessName.trim(),p=e.data.branchName.trim();else{let e=o?.businessProfile;e&&e.ownerId===u.ownerId&&e.businessId===u.businessId&&e.branchId===u.branchId&&e.businessName.trim()&&e.branchName.trim()&&(f=e.businessName.trim(),p=e.branchName.trim())}}let m=e.receiptSnapshot,h=Number(m?.amountReceived??e.paymentAmount??0),g=Number(m?.remainingOutstanding??e.outstandingBalance??0),_=Number(m?.penaltyReceived??e.penaltyAmount??0),v=m?r(m.previousOutstanding):`Unavailable`,y=m?.scheduleAvailable&&Array.isArray(m.installments)?[...m.installments].sort((e,t)=>e.number-t.number):[],ee=new Set([`paid`,`overdue paid`,`preclosed`]),b=m?.selectedEmiNumbers?.filter(e=>Number.isSafeInteger(e)&&e>0)??[],x=b.map(e=>y.find(t=>t.number===e)).filter(e=>e!==void 0),S=y.filter(t=>{let n=Math.max(0,t.amount-t.paidAmount-t.waivedAmount),r=Number(t.penaltyAmount),i=t.penaltyPaidAmount,a=t.penaltyWaivedAmount,o=Number.isFinite(r)&&r>=0&&typeof i==`number`&&typeof a==`number`&&Number.isFinite(i)&&Number.isFinite(a)&&i>=0&&a>=0&&i+a<=r+.005,s=o?Math.max(0,r-i-a):0,c=r>0&&!o,l=String(e.receiptDate??``).slice(0,10),u=l.length===10&&t.dueDate.slice(0,10)<l,d=!ee.has(t.status.toLowerCase())&&n>.005,f=!ee.has(t.status.toLowerCase())&&u&&(s>.005||c);return d||f})[0];function C(e){return typeof e==`number`&&Number.isFinite(e)&&e>=0&&Number.isSafeInteger(Math.round(e*100))&&Math.abs(e*100-Math.round(e*100))<1e-6}let te=C(e.emiWaiverAmount)&&C(e.penaltyWaiverAmount)&&C(e.discountAmount)&&Math.round(e.emiWaiverAmount*100)+Math.round(e.penaltyWaiverAmount*100)===Math.round(e.discountAmount*100);function w(e,t,n,r,i,a){let o=[{label:`Previous Outstanding`,value:e}],s=e=>new Intl.NumberFormat(`en-IN`,{style:`currency`,currency:`INR`,minimumFractionDigits:0,maximumFractionDigits:2}).format(e);function c(e,t){C(t)&&t>0&&o.push({label:e,value:s(t)})}return c(`Late Fee Received`,t),c(`Discount Applied`,n),a&&(c(`EMI Waiver`,r),c(`Penalty Waiver`,i)),o}let T=w(v,_,e.discountAmount,e.emiWaiverAmount,e.penaltyWaiverAmount,te),E=22+T.length*46,ne=E-160,D=Ae(e),re=D?`Allocated EMI `+D.allocatedEmiNumbers.map(e=>String(e).padStart(2,`0`)).join(`, `):b.length===1?`EMI ${String(b[0]).padStart(2,`0`)}`:b.length>1?`EMIs `+b.join(`, `):`No explicit EMI selection`,ie=String(e.receiptDate??``).slice(0,10),ae=x.some(e=>{let t=e.status.trim().toLowerCase(),n=e.dueDate.slice(0,10);return t.includes(`overdue`)||n.length===10&&ie.length===10&&n<ie}),oe=(D?(()=>{let e=D.allocations,t=e.some(e=>Math.round(e.emiRemaining*100)+Math.round(e.penaltyRemaining*100)>0),n=e.some(e=>e.dueDate<D.receiptDate);return t?n?`OVERDUE - PARTIAL`:`PARTIAL`:n?`OVERDUE PAID`:`PAID`})():null)??(m?.scheduleAvailable?x.length===0?`Manual Payment`:x.length===1?(()=>{let e=x[0].status.trim().toLowerCase();return e===`overdue paid`?`OVERDUE PAID`:e===`partial`&&ae?`OVERDUE · PARTIAL`:e===`paid`&&ae?`OVERDUE PAID`:e.toUpperCase()})():ae?`MULTIPLE EMIs · OVERDUE INCLUDED`:`MULTIPLE EMI PAYMENTS`:`Snapshot Unavailable`),se=S?`Next EMI ${String(S.number).padStart(2,`0`)}`:m?.scheduleAvailable?`Next EMI`:`Next EMI Unavailable`,ce=!!S&&!!ie&&String(S?.dueDate??``).slice(0,10)<ie,le=S?Math.max(0,S.amount-S.paidAmount-S.waivedAmount):0,O=!!S&&typeof S?.penaltyPaidAmount==`number`&&typeof S?.penaltyWaivedAmount==`number`&&Number.isFinite(S.penaltyPaidAmount)&&Number.isFinite(S.penaltyWaivedAmount)&&S.penaltyPaidAmount>=0&&S.penaltyWaivedAmount>=0&&S.penaltyPaidAmount+S.penaltyWaivedAmount<=S.penaltyAmount+.005,k=ce&&S&&O?Math.max(0,S.penaltyAmount-(S.penaltyPaidAmount??0)-(S.penaltyWaivedAmount??0)):0,A=S?r(le)+(k>0?` + Fee `+r(k):ce&&S&&S.penaltyAmount>0&&!O?` · Fee balance unverified`:``)+(S.dueDate?` · `+a(S.dueDate):``):m?.scheduleAvailable?`No Unpaid EMI`:`Unavailable`,j=m?.scheduleAvailable&&m.remainingEmis!==null&&m.totalEmis!==null?`${m.remainingEmis} / ${m.totalEmis}`:`Unavailable`,ue=[{label:re,value:oe,color:oe===`PAID`||oe===`OVERDUE PAID`?`#15803d`:`#B77908`},{label:se,value:A,color:`#B77908`},{label:`Remaining EMIs`,value:j,color:`#11243d`},{label:`Outstanding Balance`,value:r(g),color:`#11243d`}],M=(e,t,r,i,a=`left`)=>{n.textAlign=a,n.fillText(e,t,r,i)};t.height=2*(1400+ne),n.setTransform(2,0,0,2,0,0),n.fillStyle=`#ffffff`,n.fillRect(0,0,900,t.height),n.fillStyle=`#11243d`,n.fillRect(0,0,900,150),n.fillStyle=`#E9BF69`,n.font=`bold 44px Arial, sans-serif`,M(`P A I S A R U L E`,450,72,820,`center`),n.fillStyle=`#ffffff`,n.font=`500 23px "Segoe UI", Arial, sans-serif`,M(`OFFICIAL PAYMENT RECEIPT`,450,115,820,`center`),n.fillStyle=`#667085`,n.font=`500 23px Arial, sans-serif`,M(`BUSINESS NAME`,42,184,390),M(`BRANCH NAME`,858,184,390,`right`),n.fillStyle=`#11243d`,n.font=`650 29px Arial, sans-serif`,M(f,42,220,390),M(p,858,220,390,`right`),n.strokeStyle=`#E4E7EC`,n.lineWidth=2,n.beginPath(),n.moveTo(42,248),n.lineTo(858,248),n.stroke(),n.save(),n.translate(0,95),n.fillStyle=`#15803d`,n.font=`bold 54px Arial, sans-serif`,M(r(h),450,222,815,`center`),n.fillStyle=`#667085`,n.font=`22px Arial, sans-serif`,M(`PAYMENT RECEIVED`,450,266,815,`center`);let N=[[`Customer`,i(e.customerName)],[`Receipt Number`,Z(i(e.receiptNumber))],[`Collection Number`,Z(i(e.collectionNumber))],[`Collection Date`,a(e.receiptDate)],[`Payment Mode`,i(e.paymentMethod).toUpperCase()]];N.forEach(([e,t],r)=>{let i=329+r*58;n.fillStyle=`#667085`,n.font=`27px Arial, sans-serif`,M(e,42,i,220),n.fillStyle=`#11243d`,n.font=`bold 27px Arial, sans-serif`,M(t,285,i,568)});let P=329+N.length*58+-12;n.fillStyle=`#f3f6fa`,n.fillRect(34,P,832,E),T.forEach((e,t)=>{let r=P+43+t*46;n.fillStyle=`#667085`,n.font=`26px Arial, sans-serif`,M(e.label,52,r,315),n.fillStyle=`#11243d`,n.font=`bold 27px Arial, sans-serif`,M(e.value,850,r,290,`right`)});let de=P+E+52;n.fillStyle=`#11243d`,n.font=`bold 31px Arial, sans-serif`,M(`EMI PAYMENT SUMMARY`,42,de,810);let fe=de+24;ue.forEach((e,t)=>{let r=fe+t*72;n.fillStyle=t===3?`#EDF2F8`:t%2==0?`#F8FAFC`:`#ffffff`,n.fillRect(34,r,832,72),n.fillStyle=`#475467`,n.font=t===3?`bold 26px Arial, sans-serif`:`25px Arial, sans-serif`,M(e.label,49,r+45,380),n.fillStyle=e.color,n.font=`bold 27px Arial, sans-serif`,M(e.value,851,r+45,440,`right`)});let pe=fe+ue.length*72+48,me=pe-36;n.fillStyle=`#11243d`,n.fillRect(0,me,900,t.height/2-95-me),n.fillStyle=`#ffffff`,n.font=`26px Arial, sans-serif`,M(D?`EMI allocation verified from saved receipt evidence`:m?.scheduleAvailable?`EMI details captured at payment time`:`EMI details unavailable for this receipt`,450,pe+20,810,`center`),n.fillStyle=`#E9BF69`,n.font=`bold 28px Arial, sans-serif`,M(`Thank you for your payment`,450,pe+76,810,`center`),n.restore();let F=await new Promise((e,n)=>{t.toBlob(t=>{t?e(t):n(Error(`PNG encoding failed.`))},`image/png`)}),he=`PAISARULE_`+String(e.receiptNumber||`RECEIPT`).replace(/[^A-Za-z0-9_-]/g,`_`)+`.png`;return{blob:F,dataUrl:t.toDataURL(`image/png`),filename:he}}export{sn as default};