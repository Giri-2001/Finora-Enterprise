import type { ReactNode } from "react";
/* ===========================================================
   FINORA ENTERPRISE OS™

   RECEPTION™

   PAGE
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useResponsive,
} from "../../utils/responsive";

import {
  useTheme,
} from "../../themes/hooks";

import ReceptionHall
  from "./components/ReceptionHall";

import ReceptionFooter
  from "./components/ReceptionFooter";

import {
  createReceptionPageStyles,
} from "./styles";

import type {
  DepartmentDoor,
  DepartmentId,
} from "./types";


/* ===========================================================
   TYPES
=========================================================== */

export interface ReceptionPageProps {
  cloudOwnerName?: string;
  footerOverride?: ReactNode;

  onNavigate?: (
    department: DepartmentId,
  ) => void;

}


/* ===========================================================
   COMPONENT
=========================================================== */

export default function ReceptionPage({
  cloudOwnerName,
  footerOverride,

  onNavigate,

}: ReceptionPageProps) {


  /* =========================================================
     RESPONSIVE ENGINE
  ========================================================= */

  const {
    tokens,
  } = useResponsive();


  /* =========================================================
     THEME ENGINE
  ========================================================= */

  const {
    theme,
  } = useTheme();


  /* =========================================================
     PAGE STYLES
  ========================================================= */

  const {
    pageStyle,
  } =
    createReceptionPageStyles(
      tokens,
      theme,
    );


  /* =========================================================
     DOOR CLICK
  ========================================================= */

  function handleDoorClick(

    door:
      DepartmentDoor,

  ) {

    if (

      !door.enabled ||

      !onNavigate

    ) {

      return;

    }

    onNavigate(
      door.id,
    );

  }


  /* =========================================================
     RENDER
  ========================================================= */

  return (

    <main style={pageStyle}>

      <ReceptionHall
        cloudOwnerName={cloudOwnerName}

        onDoorClick={
          handleDoorClick
        }

      />

      {footerOverride ?? <ReceptionFooter />}

    </main>

  );

}


/* ===========================================================
   END
=========================================================== */