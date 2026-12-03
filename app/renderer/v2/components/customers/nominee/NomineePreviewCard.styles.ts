/* ===========================================================
   FINORA ENTERPRISE OSâ„¢

   CUSTOMER NOMINEE PREVIEW
   PRESENTATION STYLES

   RESPONSIBILITY:
   - Preview card layout
   - Nominee data rows
   - Semantic preview icons
   - Linked customer status
   - Preview typography
   - FINORA Theme Engine visual integration

   THEME CONTRACT:
   - No local theme palette
   - No hard-coded theme colours
   - All visual colours come from the active FinoraTheme
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import type {
  CSSProperties,
} from "react";


import type {
  FinoraTheme,
} from "../../../themes/core/types";


/* ===========================================================
   STYLE FACTORY
=========================================================== */

export function createNomineePreviewCardStyles(
  theme: FinoraTheme,
  mobile: boolean,
  tablet: boolean = false,
  laptop: boolean = false,
) {


  /* =========================================================
     CARD
  ========================================================= */

  const cardStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    minWidth: 0,

    minHeight: 0,

    width: "100%",

    boxSizing: "border-box",

    display: "flex",

    flexDirection: "column",

    padding: "14px 15px",

    borderRadius: "16px",

    border:
      `1.5px solid ${theme.components.card.border}`,

    background:
      theme.components.card.background,

    overflow: "hidden",
  };


  /* =========================================================
     HEADER
  ========================================================= */

  const headerStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    minWidth: 0,

    display: "flex",

    alignItems: "flex-start",

    justifyContent: "space-between",

    gap: "10px",
  };


  /* =========================================================
     HEADER CONTENT
  ========================================================= */

  const headerContentStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    minWidth: 0,

    display: "flex",

    alignItems: "flex-start",

    gap: "10px",
  };


  /* =========================================================
     HEADER ICON WRAPPER
  ========================================================= */

  const headerIconWrapperStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    flexShrink: 0,

    display: "inline-flex",

    alignItems: "center",

    justifyContent: "center",

    width: "36px",

    height: "36px",

    borderRadius: "8px",

    border:
      `1px solid ${theme.colors.border.default}`,

    background:
  theme.colors.background.surfaceMuted,

    color:
      theme.colors.brand.accent,
  };


  /* =========================================================
     HEADER ICON
  ========================================================= */

  const headerIconStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    width: "24px",

    height: "24px",

    strokeWidth: 1.9,

    color:
      theme.colors.brand.accent,
  };


  /* =========================================================
     TITLE
  ========================================================= */

  const titleStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    margin: 0,

    color:
      theme.colors.text.primary,

    fontSize: laptop ? "15px" : (mobile ? "17px" : "19px"),

    lineHeight: laptop ? 1.15 : (1.3),

    fontWeight: laptop ? 700 : (800),
  };


  /* =========================================================
     SUBTITLE
  ========================================================= */

  const subtitleStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    margin: laptop ? "6px 0 0" : ("5px 0 0"),

    color:
      theme.colors.text.secondary,

    fontSize: laptop ? "12px" : (mobile ? "12px" : "13px"),

    lineHeight: laptop ? 1.25 : (1.3),

    fontWeight: laptop ? 600 : (500),
  };


  /* =========================================================
     LINKED BADGE
  ========================================================= */

  const linkedBadgeStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    flexShrink: 0,

    display: "inline-flex",

    alignItems: "center",

    padding: "5px 9px",

    borderRadius: "999px",

    border:
      `1px solid ${theme.colors.status.success}`,

    background:
      theme.colors.status.successSoft,

    color:
      theme.colors.status.success,

    fontSize: "8px",

    fontWeight: 850,

    letterSpacing: ".2px",
  };


  /* =========================================================
     DIVIDER
  ========================================================= */

  const dividerStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    width: "100%",

    height: "1px",

    flexShrink: 0,

    margin: "10px 0 10px",

    background:
      theme.colors.border.subtle,
  };


  /* =========================================================
     ROW
  ========================================================= */

  const rowStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    minWidth: 0,

    display: "grid",

    gridTemplateColumns:
      mobile         ? "26px 104px minmax(0,1fr)"         : tablet           ? "30px 140px minmax(0,1fr)"           : "30px 112px minmax(0,1fr)",

    alignItems: "center",

    gap:       mobile         ? "10px"         : tablet           ? "14px"           : "12px",

    minHeight: mobile ? "42px" : "38px",

    paddingLeft: mobile ? "5px" : 0,

    paddingRight: mobile ? "4px" : 0,

    borderBottom:
      `1px solid ${theme.colors.border.subtle}`,
  };


  /* =========================================================
     ROW ICON WRAPPER
  ========================================================= */

  const rowIconWrapperStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    width: "18px",

    height: "18px",

    display: "inline-flex",

    alignItems: "center",

    justifyContent: "center",

    color:
      theme.colors.brand.accent,
  };


  /* =========================================================
     ROW ICON
  ========================================================= */

  const rowIconStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    width: "18px",

    height: "18px",

    flexShrink: 0,

    strokeWidth: 1.8,

    color:
      theme.colors.brand.accent,
  };


  /* =========================================================
     LABEL
  ========================================================= */

  const labelStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    color:
      theme.colors.text.primary,

    fontSize: mobile ? "10px" : "11px",

    lineHeight: 1.2,

    fontWeight: 750,

    textTransform: "uppercase",

    letterSpacing: ".3px",

    whiteSpace: "nowrap",
  };
  /* =========================================================
     VALUE
  ========================================================= */

  const valueStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    minWidth: 0,

    color:
      theme.colors.text.primary,

    fontSize: mobile ? "11px" : "15px",

    lineHeight: 1.2,

    fontWeight: 750,

    whiteSpace: mobile ? "normal" : "nowrap",

    overflow: mobile ? "visible" : "hidden",

    textOverflow: mobile ? "clip" : "ellipsis",
  };


  /* =========================================================
     EMPTY VALUE
  ========================================================= */

  const emptyValueStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    color:
      theme.colors.text.disabled,

    fontSize: mobile ? "11px" : "10px",

    fontWeight: 650,
  };


  /* =========================================================
     FOOTER
  ========================================================= */

  const footerStyle:
    CSSProperties = {


    fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    marginTop: "12px",

    color:
      theme.colors.text.muted,

    fontSize: mobile ? "11px" : "12px",

    lineHeight: 1.35,

    fontWeight: 550,
  };


  /* =========================================================
     RETURN STYLE CONTRACT
  ========================================================= */

  return { fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",

    cardStyle,

    headerStyle,

    headerContentStyle,

    headerIconWrapperStyle,

    headerIconStyle,

    titleStyle,

    subtitleStyle,

    linkedBadgeStyle,

    dividerStyle,

    rowStyle,

    rowIconWrapperStyle,

    rowIconStyle,

    labelStyle,
    valueStyle,

    emptyValueStyle,

    footerStyle,

  };

}


/* ===========================================================
   END OF FILE
=========================================================== */
