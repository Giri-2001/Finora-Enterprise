var e={surface:`var(--finora-theme-surface, #FFFFFF)`,surfaceMuted:`var(--finora-theme-surface-muted, #F8FAFC)`,textPrimary:`var(--finora-theme-text-primary, #0F172A)`,textSecondary:`var(--finora-theme-text-secondary, #475569)`,border:`var(--finora-theme-border-default, #D7DEE8)`,primary:`var(--finora-theme-brand-primary, #C58A00)`,primaryText:`var(--finora-theme-brand-on-primary, #FFFFFF)`,success:`var(--finora-theme-status-success, #16A34A)`,danger:`var(--finora-theme-status-danger, #DC2626)`,warning:`var(--finora-theme-status-warning, #D38B00)`,info:`var(--finora-theme-status-info, #2563EB)`,overlay:`var(--finora-theme-overlay-backdrop, rgba(15,23,42,.64))`,shadow:`var(--finora-theme-overlay-shadow, rgba(15,23,42,.28))`},t=`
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
`,n={position:`fixed`,inset:0,zIndex:5e3,display:`flex`,alignItems:`center`,justifyContent:`center`,padding:`16px`,boxSizing:`border-box`,background:e.overlay,backdropFilter:`blur(5px)`},r={width:`min(440px, calc(100vw - 32px))`,maxHeight:`min(680px, calc(100vh - 32px))`,overflowY:`auto`,boxSizing:`border-box`,padding:`22px 24px 20px`,border:`1px solid ${e.border}`,borderRadius:`20px`,background:`
      linear-gradient(
        180deg,
        ${e.surface},
        ${e.surfaceMuted}
      )
    `,boxShadow:`0 28px 90px ${e.shadow}`,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,color:e.textPrimary},i={margin:0,color:e.textPrimary,fontSize:`15px`,fontWeight:850,lineHeight:1.2,letterSpacing:`1.8px`,textAlign:`center`},a={width:`44px`,height:`3px`,margin:`10px auto 18px`,borderRadius:`999px`,background:e.primary};function o(t){switch(t){case`success`:return e.success;case`error`:return e.danger;case`warning`:return e.warning;case`info`:return e.info;case`confirm`:return e.primary}}function s(t){let n=o(t);return{width:`72px`,height:`72px`,display:`flex`,alignItems:`center`,justifyContent:`center`,margin:`0 auto 16px`,boxSizing:`border-box`,border:`3px solid ${n}`,borderRadius:`999px`,background:e.surface,color:n,boxShadow:`0 10px 28px color-mix(in srgb, ${n} 25%, transparent)`,fontSize:`38px`,fontWeight:900,lineHeight:1}}var c={margin:0,color:e.textPrimary,fontSize:`21px`,fontWeight:850,lineHeight:1.3,textAlign:`center`},l={margin:`10px 0 0`,maxHeight:`300px`,overflowY:`auto`,color:e.textSecondary,fontSize:`15px`,fontWeight:550,lineHeight:1.6,textAlign:`center`,whiteSpace:`pre-wrap`,overflowWrap:`anywhere`},u={display:`flex`,alignItems:`center`,justifyContent:`center`,gap:`10px`,marginTop:`22px`,flexWrap:`wrap`},d={minWidth:`104px`,minHeight:`44px`,padding:`10px 18px`,boxSizing:`border-box`,borderRadius:`11px`,fontFamily:`Inter, ui-sans-serif, system-ui, sans-serif`,fontSize:`14px`,fontWeight:850,lineHeight:1.2,cursor:`pointer`},f={...d,border:`1px solid ${e.border}`,background:e.surfaceMuted,color:e.textPrimary,boxShadow:`0 4px 12px rgba(15,23,42,.08)`};function p(t){let n=t===`error`?e.danger:t===`success`?e.success:t===`warning`?e.warning:e.primary,r=t===`warning`?e.textPrimary:e.primaryText;return{...d,border:`1px solid color-mix(in srgb, ${n} 72%, ${e.border})`,background:n,color:r,boxShadow:`0 8px 20px color-mix(in srgb, ${n} 28%, transparent)`}}export{r as a,t as c,a as d,f as i,c as l,n,p as o,i as r,s,u as t,l as u};