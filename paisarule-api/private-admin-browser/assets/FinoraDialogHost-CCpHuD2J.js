import{i as e,o as t,r as n,s as r,t as i}from"./jsx-runtime-JUjmnhrI.js";var a=t({Capacitor:()=>u,CapacitorException:()=>s,CapacitorHttp:()=>x,ExceptionCode:()=>o,SystemBarType:()=>C,SystemBarsStyle:()=>S,WebPlugin:()=>f,buildRequestInit:()=>y,registerPlugin:()=>d}),o;(function(e){e.Unimplemented=`UNIMPLEMENTED`,e.Unavailable=`UNAVAILABLE`})(o||={});var s=class extends Error{constructor(e,t,n){super(e),this.message=e,this.code=t,this.data=n}},c=e=>e?.androidBridge?`android`:e?.webkit?.messageHandlers?.bridge?`ios`:`web`,l=e=>{let t=e.CapacitorCustomPlatform||null,n=e.Capacitor||{},r=n.Plugins=n.Plugins||{},i=()=>t===null?c(e):t.name,a=()=>i()!==`web`,l=e=>!!(f.get(e)?.platforms.has(i())||u(e)),u=e=>n.PluginHeaders?.find(t=>t.name===e),d=t=>e.console.error(t),f=new Map;return n.convertFileSrc||=e=>e,n.getPlatform=i,n.handleError=d,n.isNativePlatform=a,n.isPluginAvailable=l,n.registerPlugin=(e,a={})=>{let c=f.get(e);if(c)return console.warn(`Capacitor plugin "${e}" already registered. Cannot register plugins twice.`),c.proxy;let l=i(),d=u(e),p,m=async()=>(!p&&l in a?p=p=typeof a[l]==`function`?await a[l]():a[l]:t!==null&&!p&&`web`in a&&(p=p=typeof a.web==`function`?await a.web():a.web),p),h=(t,r)=>{if(d){let i=d?.methods.find(e=>r===e.name);if(i)return i.rtype===`promise`?t=>n.nativePromise(e,r.toString(),t):(t,i)=>n.nativeCallback(e,r.toString(),t,i);if(t)return t[r]?.bind(t)}else if(t)return t[r]?.bind(t);else throw new s(`"${e}" plugin is not implemented on ${l}`,o.Unimplemented)},g=t=>{let n,r=(...r)=>{let i=m().then(i=>{let a=h(i,t);if(a){let e=a(...r);return n=e?.remove,e}else throw new s(`"${e}.${t}()" is not implemented on ${l}`,o.Unimplemented)});return t===`addListener`&&(i.remove=async()=>n()),i};return r.toString=()=>`${t.toString()}() { [capacitor code] }`,Object.defineProperty(r,"name",{value:t,writable:!1,configurable:!1}),r},_=g(`addListener`),v=g(`removeListener`),y=(e,t)=>{let n=_({eventName:e},t),r=async()=>{let r=await n;v({eventName:e,callbackId:r},t)},i=new Promise(e=>n.then(()=>e({remove:r})));return i.remove=async()=>{console.warn(`Using addListener() without 'await' is deprecated.`),await r()},i},b=new Proxy({},{get(e,t){switch(t){case`$$typeof`:return;case`toJSON`:return()=>({});case`addListener`:return d?y:_;case`removeListener`:return v;default:return g(t)}}});return r[e]=b,f.set(e,{name:e,proxy:b,platforms:new Set([...Object.keys(a),...d?[l]:[]])}),b},n.Exception=s,n.DEBUG=!!n.DEBUG,n.isLoggingEnabled=!!n.isLoggingEnabled,n},u=(e=>e.Capacitor=l(e))(typeof globalThis<`u`?globalThis:typeof self<`u`?self:typeof window<`u`?window:typeof global<`u`?global:{}),d=u.registerPlugin,f=class{constructor(){this.listeners={},this.retainedEventArguments={},this.windowListeners={}}addListener(e,t){let n=!1;this.listeners[e]||(this.listeners[e]=[],n=!0),this.listeners[e].push(t);let r=this.windowListeners[e];return r&&!r.registered&&this.addWindowListener(r),n&&this.sendRetainedArgumentsForEvent(e),Promise.resolve({remove:async()=>this.removeListener(e,t)})}async removeAllListeners(){this.listeners={};for(let e in this.windowListeners)this.removeWindowListener(this.windowListeners[e]);this.windowListeners={}}notifyListeners(e,t,n){let r=this.listeners[e];if(!r){if(n){let n=this.retainedEventArguments[e];n||=[],n.push(t),this.retainedEventArguments[e]=n}return}r.forEach(e=>e(t))}hasListeners(e){return!!this.listeners[e]?.length}registerWindowListener(e,t){this.windowListeners[t]={registered:!1,windowEventName:e,pluginEventName:t,handler:e=>{this.notifyListeners(t,e)}}}unimplemented(e=`not implemented`){return new u.Exception(e,o.Unimplemented)}unavailable(e=`not available`){return new u.Exception(e,o.Unavailable)}async removeListener(e,t){let n=this.listeners[e];if(!n)return;let r=n.indexOf(t);this.listeners[e].splice(r,1),this.listeners[e].length||this.removeWindowListener(this.windowListeners[e])}addWindowListener(e){window.addEventListener(e.windowEventName,e.handler),e.registered=!0}removeWindowListener(e){e&&(window.removeEventListener(e.windowEventName,e.handler),e.registered=!1)}sendRetainedArgumentsForEvent(e){let t=this.retainedEventArguments[e];t&&(delete this.retainedEventArguments[e],t.forEach(t=>{this.notifyListeners(e,t)}))}},p=e=>encodeURIComponent(e).replace(/%(2[346B]|5E|60|7C)/g,decodeURIComponent).replace(/[()]/g,escape),m=e=>e.replace(/(%[\dA-F]{2})+/gi,decodeURIComponent),h=class extends f{async getCookies(){let e=document.cookie,t={};return e.split(`;`).forEach(e=>{if(e.length<=0)return;let[n,r]=e.replace(/=/,`CAP_COOKIE`).split(`CAP_COOKIE`);n=m(n).trim(),r=m(r).trim(),t[n]=r}),t}async setCookie(e){try{let t=p(e.key),n=p(e.value),r=e.expires?`; expires=${e.expires.replace(`expires=`,``)}`:``,i=(e.path||`/`).replace(`path=`,``),a=e.url!=null&&e.url.length>0?`domain=${e.url}`:``;document.cookie=`${t}=${n||``}${r}; path=${i}; ${a};`}catch(e){return Promise.reject(e)}}async deleteCookie(e){try{document.cookie=`${e.key}=; Max-Age=0`}catch(e){return Promise.reject(e)}}async clearCookies(){try{let e=document.cookie.split(`;`)||[];for(let t of e)document.cookie=t.replace(/^ +/,``).replace(/=.*/,`=;expires=${new Date().toUTCString()};path=/`)}catch(e){return Promise.reject(e)}}async clearAllCookies(){try{await this.clearCookies()}catch(e){return Promise.reject(e)}}};d(`CapacitorCookies`,{web:()=>new h});var g=async e=>new Promise((t,n)=>{let r=new FileReader;r.onload=()=>{let e=r.result;t(e.indexOf(`,`)>=0?e.split(`,`)[1]:e)},r.onerror=e=>n(e),r.readAsDataURL(e)}),_=(e={})=>{let t=Object.keys(e);return Object.keys(e).map(e=>e.toLocaleLowerCase()).reduce((n,r,i)=>(n[r]=e[t[i]],n),{})},v=(e,t=!0)=>e?Object.entries(e).reduce((e,n)=>{let[r,i]=n,a,o;return Array.isArray(i)?(o=``,i.forEach(e=>{a=t?encodeURIComponent(e):e,o+=`${r}=${a}&`}),o.slice(0,-1)):(a=t?encodeURIComponent(i):i,o=`${r}=${a}`),`${e}&${o}`},``).substr(1):null,y=(e,t={})=>{let n=Object.assign({method:e.method||`GET`,headers:e.headers},t),r=_(e.headers)[`content-type`]||``;if(typeof e.data==`string`)n.body=e.data;else if(r.includes(`application/x-www-form-urlencoded`)){let t=new URLSearchParams;for(let[n,r]of Object.entries(e.data||{}))t.set(n,r);n.body=t.toString()}else if(r.includes(`multipart/form-data`)||e.data instanceof FormData){let t=new FormData;if(e.data instanceof FormData)e.data.forEach((e,n)=>{t.append(n,e)});else for(let n of Object.keys(e.data))t.append(n,e.data[n]);n.body=t;let r=new Headers(n.headers);r.delete(`content-type`),n.headers=r}else(r.includes(`application/json`)||typeof e.data==`object`)&&(n.body=JSON.stringify(e.data));return n},b=class extends f{async request(e){let t=y(e,e.webFetchExtra),n=v(e.params,e.shouldEncodeUrlParams),r=n?`${e.url}?${n}`:e.url,i=await fetch(r,t),a=i.headers.get(`content-type`)||``,{responseType:o=`text`}=i.ok?e:{};a.includes(`application/json`)&&(o=`json`);let s,c;switch(o){case`arraybuffer`:case`blob`:c=await i.blob(),s=await g(c);break;case`json`:s=await i.json();break;default:s=await i.text()}let l={};return i.headers.forEach((e,t)=>{l[t]=e}),{data:s,headers:l,status:i.status,url:i.url}}async get(e){return this.request(Object.assign(Object.assign({},e),{method:`GET`}))}async post(e){return this.request(Object.assign(Object.assign({},e),{method:`POST`}))}async put(e){return this.request(Object.assign(Object.assign({},e),{method:`PUT`}))}async patch(e){return this.request(Object.assign(Object.assign({},e),{method:`PATCH`}))}async delete(e){return this.request(Object.assign(Object.assign({},e),{method:`DELETE`}))}},x=d(`CapacitorHttp`,{web:()=>new b}),S;(function(e){e.Dark=`DARK`,e.Light=`LIGHT`,e.Default=`DEFAULT`})(S||={});var C;(function(e){e.StatusBar=`StatusBar`,e.NavigationBar=`NavigationBar`})(C||={});var ee=class extends f{async setStyle(){this.unavailable(`not available for web`)}async setAnimation(){this.unavailable(`not available for web`)}async show(){this.unavailable(`not available for web`)}async hide(){this.unavailable(`not available for web`)}};d(`SystemBars`,{web:()=>new ee});var w=new Intl.DateTimeFormat(`en-GB`,{timeZone:`Asia/Kolkata`,day:`2-digit`,month:`2-digit`,year:`numeric`,hour:`2-digit`,minute:`2-digit`,hourCycle:`h23`});function T(e){if(e==null||e===``)return`—`;if(typeof e==`string`){if(/^\d{4}-\d{2}-\d{2}$/.test(e)){let[t,n,r]=e.split(`-`).map(Number);return new Date(Date.UTC(t,n-1,r)).toISOString().slice(0,10)===e?[String(r).padStart(2,`0`),String(n).padStart(2,`0`),String(t).padStart(4,`0`)].join(`-`):`—`}if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(e))return`—`}let t=e instanceof Date?e:new Date(e);if(!Number.isFinite(t.getTime()))return`—`;let n=w.formatToParts(t),r=e=>n.find(t=>t.type===e)?.value??``,i=r(`day`),a=r(`month`),o=r(`year`),s=r(`hour`),c=r(`minute`);return!i||!a||!o||!s||!c?`—`:`${i}-${a}-${o} ${s}:${c}`}function te(e){let t=T(e);return t===`—`?t:t.split(` `)[0]}var E=r(e(),1),D=(...e)=>e.filter((e,t,n)=>!!e&&e.trim()!==``&&n.indexOf(e)===t).join(` `).trim(),ne=e=>e.replace(/([a-z0-9])([A-Z])/g,`$1-$2`).toLowerCase(),re=e=>e.replace(/^([A-Z])|[\s-_]+(\w)/g,(e,t,n)=>n?n.toUpperCase():t.toLowerCase()),O=e=>{let t=re(e);return t.charAt(0).toUpperCase()+t.slice(1)},k={xmlns:`http://www.w3.org/2000/svg`,width:24,height:24,viewBox:`0 0 24 24`,fill:`none`,stroke:`currentColor`,strokeWidth:2,strokeLinecap:`round`,strokeLinejoin:`round`},ie=e=>{for(let t in e)if(t.startsWith(`aria-`)||t===`role`||t===`title`)return!0;return!1},ae=(0,E.createContext)({}),oe=()=>(0,E.useContext)(ae),se=(0,E.forwardRef)(({color:e,size:t,strokeWidth:n,absoluteStrokeWidth:r,className:i=``,children:a,iconNode:o,...s},c)=>{let{size:l=24,strokeWidth:u=2,absoluteStrokeWidth:d=!1,color:f=`currentColor`,className:p=``}=oe()??{},m=r??d?Number(n??u)*24/Number(t??l):n??u;return(0,E.createElement)(`svg`,{ref:c,...k,width:t??l??k.width,height:t??l??k.height,stroke:e??f,strokeWidth:m,className:D(`lucide`,p,i),...!a&&!ie(s)&&{"aria-hidden":`true`},...s},[...o.map(([e,t])=>(0,E.createElement)(e,t)),...Array.isArray(a)?a:[a]])}),A=(e,t)=>{let n=(0,E.forwardRef)(({className:n,...r},i)=>(0,E.createElement)(se,{ref:i,iconNode:t,className:D(`lucide-${ne(O(e))}`,`lucide-${e}`,n),...r}));return n.displayName=O(e),n},ce=A(`arrow-left`,[[`path`,{d:`m12 19-7-7 7-7`,key:`1l729n`}],[`path`,{d:`M19 12H5`,key:`x3x0zl`}]]),le=A(`chevron-down`,[[`path`,{d:`m6 9 6 6 6-6`,key:`qrunsl`}]]),j=A(`circle-check`,[[`circle`,{cx:`12`,cy:`12`,r:`10`,key:`1mglay`}],[`path`,{d:`m9 12 2 2 4-4`,key:`dzmm74`}]]),M=A(`circle-x`,[[`circle`,{cx:`12`,cy:`12`,r:`10`,key:`1mglay`}],[`path`,{d:`m15 9-6 6`,key:`1uzhvr`}],[`path`,{d:`m9 9 6 6`,key:`z0biqf`}]]),ue=A(`copy`,[[`rect`,{width:`14`,height:`14`,x:`8`,y:`8`,rx:`2`,ry:`2`,key:`17jyea`}],[`path`,{d:`M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2`,key:`zix9uf`}]]),de=A(`eye-off`,[[`path`,{d:`M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49`,key:`ct8e1f`}],[`path`,{d:`M14.084 14.158a3 3 0 0 1-4.242-4.242`,key:`151rxh`}],[`path`,{d:`M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143`,key:`13bj9a`}],[`path`,{d:`m2 2 20 20`,key:`1ooewy`}]]),fe=A(`eye`,[[`path`,{d:`M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0`,key:`1nclc0`}],[`circle`,{cx:`12`,cy:`12`,r:`3`,key:`1v7zrd`}]]),N=A(`info`,[[`circle`,{cx:`12`,cy:`12`,r:`10`,key:`1mglay`}],[`path`,{d:`M12 16v-4`,key:`1dtifu`}],[`path`,{d:`M12 8h.01`,key:`e9boi3`}]]),pe=A(`loader-circle`,[[`path`,{d:`M21 12a9 9 0 1 1-6.219-8.56`,key:`13zald`}]]),me=A(`message-circle`,[[`path`,{d:`M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719`,key:`1sd12s`}]]),P=A(`phone`,[[`path`,{d:`M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384`,key:`9njp5v`}]]),F=A(`refresh-cw`,[[`path`,{d:`M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8`,key:`v9h5vc`}],[`path`,{d:`M21 3v5h-5`,key:`1q7to0`}],[`path`,{d:`M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16`,key:`3uifl3`}],[`path`,{d:`M8 16H3v5`,key:`1cv678`}]]),I=A(`rotate-ccw-clock`,[[`path`,{d:`M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8`,key:`1357e3`}],[`path`,{d:`M3 3v5h5`,key:`1xhq8a`}],[`path`,{d:`M12 7v5l4 2`,key:`1fdv2h`}]]),L=A(`rotate-ccw`,[[`path`,{d:`M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8`,key:`1357e3`}],[`path`,{d:`M3 3v5h5`,key:`1xhq8a`}]]),R=A(`shield-check`,[[`path`,{d:`M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z`,key:`oel41y`}],[`path`,{d:`m9 12 2 2 4-4`,key:`dzmm74`}]]),z=A(`triangle-alert`,[[`path`,{d:`m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3`,key:`wmoenq`}],[`path`,{d:`M12 9v4`,key:`juzpu7`}],[`path`,{d:`M12 17h.01`,key:`p32p05`}]]),he=A(`user-round`,[[`circle`,{cx:`12`,cy:`8`,r:`5`,key:`1hypcn`}],[`path`,{d:`M20 21a8 8 0 0 0-16 0`,key:`rfgkzh`}]]),ge=n(),_e=t({finoraAlert:()=>G,finoraConfirm:()=>Y,finoraError:()=>q,finoraSuccess:()=>K,finoraWarning:()=>J,showFinoraDialog:()=>W,subscribeFinoraDialogs:()=>U}),ve={success:`Success`,error:`Action Failed`,warning:`Attention`,info:`Information`,confirm:`Please Confirm`},B=0,V=null,H=[];function ye(e){return e instanceof Error?e.message:e==null?``:String(e)}function be(e){if(!V){H.push(e);return}V(e)}function U(e){for(V=e;H.length>0;){let t=H.shift();t&&e(t)}return()=>{V===e&&(V=null)}}function W(e){let t=e.kind??`info`;return new Promise(n=>{B+=1,be({id:B,message:ye(e.message),kind:t,heading:e.heading??ve[t],confirmLabel:e.confirmLabel??`OK`,cancelLabel:e.cancelLabel??`Cancel`,showCancel:e.showCancel??t===`confirm`,dismissible:e.dismissible??!1,resolve:n})})}async function G(e,t={}){await W({...t,message:e,showCancel:!1})}async function K(e,t={}){await G(e,{...t,kind:`success`})}async function q(e,t={}){await G(e,{...t,kind:`error`})}async function J(e,t={}){await G(e,{...t,kind:`warning`})}function Y(e,t={}){return W({...t,message:e,kind:`confirm`,showCancel:!0})}var X={surface:`var(--finora-theme-surface, #FFFFFF)`,surfaceMuted:`var(--finora-theme-surface-muted, #F8FAFC)`,textPrimary:`var(--finora-theme-text-primary, #0F172A)`,textSecondary:`var(--finora-theme-text-secondary, #475569)`,border:`var(--finora-theme-border-default, #D7DEE8)`,primary:`var(--finora-theme-brand-primary, #C58A00)`,primaryText:`var(--finora-theme-brand-on-primary, #FFFFFF)`,success:`var(--finora-theme-status-success, #16A34A)`,danger:`var(--finora-theme-status-danger, #DC2626)`,warning:`var(--finora-theme-status-warning, #D38B00)`,info:`var(--finora-theme-status-info, #2563EB)`,overlay:`var(--finora-theme-overlay-backdrop, rgba(15,23,42,.64))`,shadow:`var(--finora-theme-overlay-shadow, rgba(15,23,42,.28))`},xe=`
  @keyframes finora-dialog-backdrop-in {
    from {
      opacity: 0;
    }

    to {
      opacity: 1;
    }
  }

  @keyframes finora-dialog-card-in {
    from {
      opacity: 0;
      transform: translateY(16px) scale(.94);
    }

    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes finora-dialog-icon-in {
    0% {
      opacity: 0;
      transform: scale(.35);
    }

    68% {
      opacity: 1;
      transform: scale(1.12);
    }

    100% {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes finora-dialog-check-in {
    0% {
      opacity: 0;
      transform: rotate(-12deg) scale(.4);
    }

    100% {
      opacity: 1;
      transform: rotate(0) scale(1);
    }
  }

  .finora-dialog-backdrop {
    animation:
      finora-dialog-backdrop-in
      160ms
      ease-out
      both;
  }

  .finora-dialog-card {
    animation:
      finora-dialog-card-in
      240ms
      cubic-bezier(.2,.9,.24,1.08)
      both;
  }

  .finora-dialog-icon {
    animation:
      finora-dialog-icon-in
      420ms
      cubic-bezier(.2,.9,.24,1.15)
      both;
  }

  .finora-dialog-icon-mark {
    animation:
      finora-dialog-check-in
      260ms
      150ms
      ease-out
      both;
  }

  .finora-dialog-button {
    transition:
      transform 120ms ease,
      box-shadow 120ms ease,
      filter 120ms ease;
  }

  .finora-dialog-button:hover {
    filter: brightness(1.035);
    transform: translateY(-1px);
  }

  .finora-dialog-button:active {
    transform: translateY(0);
  }

  .finora-dialog-button:focus-visible {
    outline: 3px solid rgba(37,99,235,.24);
    outline-offset: 2px;
  }
`,Se={position:`fixed`,inset:0,zIndex:5e3,display:`flex`,alignItems:`center`,justifyContent:`center`,padding:`16px`,boxSizing:`border-box`,background:X.overlay,backdropFilter:`blur(5px)`},Ce={width:`min(440px, calc(100vw - 32px))`,maxHeight:`min(680px, calc(100vh - 32px))`,overflowY:`auto`,boxSizing:`border-box`,padding:`22px 24px 20px`,border:`1px solid ${X.border}`,borderRadius:`20px`,background:`
      linear-gradient(
        180deg,
        ${X.surface},
        ${X.surfaceMuted}
      )
    `,boxShadow:`0 28px 90px ${X.shadow}`,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,color:X.textPrimary},we={margin:0,color:X.textPrimary,fontSize:`15px`,fontWeight:850,lineHeight:1.2,letterSpacing:`1.8px`,textAlign:`center`},Te={width:`44px`,height:`3px`,margin:`10px auto 18px`,borderRadius:`999px`,background:X.primary};function Z(e){switch(e){case`success`:return X.success;case`error`:return X.danger;case`warning`:return X.warning;case`info`:return X.info;case`confirm`:return X.primary}}function Ee(e){let t=Z(e);return{width:`72px`,height:`72px`,display:`flex`,alignItems:`center`,justifyContent:`center`,margin:`0 auto 16px`,boxSizing:`border-box`,border:`3px solid ${t}`,borderRadius:`999px`,background:X.surface,color:t,boxShadow:`0 10px 28px color-mix(in srgb, ${t} 25%, transparent)`,fontSize:`38px`,fontWeight:900,lineHeight:1}}var De={margin:0,color:X.textPrimary,fontSize:`21px`,fontWeight:850,lineHeight:1.3,textAlign:`center`},Oe={margin:`10px 0 0`,maxHeight:`300px`,overflowY:`auto`,color:X.textSecondary,fontSize:`15px`,fontWeight:550,lineHeight:1.6,textAlign:`center`,whiteSpace:`pre-wrap`,overflowWrap:`anywhere`},ke={display:`flex`,alignItems:`center`,justifyContent:`center`,gap:`10px`,marginTop:`22px`,flexWrap:`wrap`},Q={minWidth:`104px`,minHeight:`44px`,padding:`10px 18px`,boxSizing:`border-box`,borderRadius:`11px`,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,fontSize:`14px`,fontWeight:850,lineHeight:1.2,cursor:`pointer`},Ae={...Q,border:`1px solid ${X.border}`,background:X.surfaceMuted,color:X.textPrimary,boxShadow:`0 4px 12px rgba(15,23,42,.08)`};function je(e){let t=e===`error`?X.danger:e===`success`?X.success:e===`warning`?X.warning:X.primary,n=e===`warning`?X.textPrimary:X.primaryText;return{...Q,border:`1px solid color-mix(in srgb, ${t} 72%, ${X.border})`,background:t,color:n,boxShadow:`0 8px 20px color-mix(in srgb, ${t} 28%, transparent)`}}var $=i();function Me(){let[e,t]=(0,E.useState)([]),n=(0,E.useRef)(null),r=(0,E.useRef)(!1),i=e[0]??null;(0,E.useEffect)(()=>U(e=>{t(t=>t.some(t=>t.id===e.id)?t:[...t,e])}),[]),(0,E.useEffect)(()=>{if(r.current=!1,!i)return;let e=window.requestAnimationFrame(()=>{n.current?.focus()});return()=>{window.cancelAnimationFrame(e)}},[i?.id]),(0,E.useEffect)(()=>{if(!i)return;let e=document.body.style.overflow;return document.body.style.overflow=`hidden`,()=>{document.body.style.overflow=e}},[i]);let a=(0,E.useCallback)(e=>{!i||r.current||(r.current=!0,i.resolve(e),t(e=>e[0]?.id===i.id?e.slice(1):e.filter(e=>e.id!==i.id)))},[i]);return(0,E.useEffect)(()=>{if(!i)return;function e(e){e.key===`Escape`&&(i.showCancel||i.dismissible)&&(e.preventDefault(),a(!1))}return window.addEventListener(`keydown`,e),()=>{window.removeEventListener(`keydown`,e)}},[i,a]),!i||typeof document>`u`?null:(0,ge.createPortal)((0,$.jsxs)($.Fragment,{children:[(0,$.jsx)(`style`,{children:xe}),(0,$.jsx)(`div`,{className:`finora-dialog-backdrop`,style:Se,onMouseDown:e=>{e.target===e.currentTarget&&i.dismissible&&a(!1)},children:(0,$.jsxs)(`section`,{className:`finora-dialog-card`,style:Ce,role:i.showCancel?`alertdialog`:`dialog`,"aria-modal":`true`,"aria-labelledby":`finora-dialog-heading`,"aria-describedby":`finora-dialog-message`,children:[(0,$.jsx)(`div`,{style:we,children:`PAISARULE`}),(0,$.jsx)(`div`,{style:Te}),(0,$.jsx)(`div`,{className:`finora-dialog-icon`,style:Ee(i.kind),"aria-hidden":`true`,children:(0,$.jsx)(`span`,{className:`finora-dialog-icon-mark`,children:i.kind===`success`?(0,$.jsx)(j,{size:28,strokeWidth:2.2}):i.kind===`error`?(0,$.jsx)(M,{size:28,strokeWidth:2.2}):i.kind===`warning`?(0,$.jsx)(z,{size:28,strokeWidth:2.2}):(0,$.jsx)(N,{size:28,strokeWidth:2.2})})}),(0,$.jsx)(`h2`,{id:`finora-dialog-heading`,style:De,children:i.heading}),(0,$.jsx)(`p`,{id:`finora-dialog-message`,style:Oe,children:i.message}),(0,$.jsxs)(`div`,{style:ke,children:[i.showCancel&&(0,$.jsx)(`button`,{type:`button`,className:`finora-dialog-button`,style:Ae,onClick:()=>{a(!1)},children:(0,$.jsx)(`span`,{style:{color:i.cancelLabel===`Close`?`#DC2626`:`inherit`},children:i.cancelLabel})}),(0,$.jsx)(`button`,{ref:n,type:`button`,className:`finora-dialog-button`,style:je(i.kind),onClick:()=>{a(!0)},children:i.confirmLabel})]})]})})]}),document.body)}export{f as A,le as C,T as D,te as E,a as M,d as N,u as O,j as S,A as T,N as _,K as a,ue as b,he as c,L as d,I as f,pe as g,me as h,q as i,y as j,x as k,z as l,P as m,Y as n,J as o,F as p,_e as r,W as s,Me as t,R as u,fe as v,ce as w,M as x,de as y};