/* ===========================================================
   FINORA ENTERPRISE OS™

   CUSTOMER WIZARD
   PHASE 2 — STEP 1

   IDENTITY STUDIO™

   Version : 3.2
   Status  : Production
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useEffect,
  useState,
} from "react";


/* ===========================================================
   IDENTITY COMPONENTS
=========================================================== */

import IdentityForm, {
  type IdentityFormData,
} from "../../identity/IdentityForm";


import CustomerPhotoUploader
  from "../../identity/CustomerPhotoUploader";


/* ===========================================================
   RESPONSIVE ENGINE
=========================================================== */

import {
  useResponsive,
} from "../../../../utils/responsive";


/* ===========================================================
   THEME ENGINE
=========================================================== */

import {
  useTheme,
} from "../../../../themes/provider";

import {
  UserRound,
} from "lucide-react";


/* ===========================================================
   BUSINESS CONTEXT
=========================================================== */

import {
  requireBusinessContext,
} from "../../../../services/business/businessContextService";

import {
  loadFinoraServerSettingsIdentity,
} from "../../../../services/business/finoraServerSettingsIdentity";


/* ===========================================================
   PRESENTATION STYLES
=========================================================== */

import {
  createStep1IdentityStyles,
} from "./Step1Identity.styles";


/* ===========================================================
   TYPES
=========================================================== */

type PreferredLanguage =
  | "Telugu"
  | "English"
  | "Hindi"
  | "Tamil"
  | "Kannada"
  | "Marathi"
  | "Other";


interface IdentityState
  extends IdentityFormData {

  email: string;

  whatsappNumber: string;

  dateOfBirth: string;

  preferredLanguage:
    PreferredLanguage;

  photoUrl: string;

}


interface Step1IdentityProps {

  onOriginalFileChange?: (
    file: File | null
  ) => void;

  originalFileRequired?: boolean;

  photoBusy?: boolean;
  photoStatus?: string;
  onPhotoRetry?: () => void;
  canRetryPhoto?: boolean;
  canRemovePhoto?: boolean;

  initialData?: {

    customerId?: string;

    photo?: string;

    fullName?: string;

    mobileNumber?: string;

    whatsapp?: string;

    email?: string;

    dateOfBirth?: string;

    preferredLanguage?:
      PreferredLanguage;

  };

  updateWizardData: (
    data: {

      fullName?: string;

      mobileNumber?: string;

      customerId?: string;

      photo?: string;

      whatsapp?: string;

      email?: string;

      dateOfBirth?: string;

      preferredLanguage?:
        PreferredLanguage;

    },
  ) => void;

}


/* ===========================================================
   DEFAULT STATE
=========================================================== */

const DEFAULT_STATE:
  IdentityState = {

  customerName:
    "",

  mobileNumber:
    "",

  whatsappSame:
    true,

  whatsappNumber:
    "",

  email:
    "",

  dateOfBirth:
    "",

  preferredLanguage:
    "Telugu",

  businessName:
    "",

  branchName:
    "",

  customerId:
    "",

  photoUrl:
    "",

};


/* ===========================================================
   COMPONENT
=========================================================== */

export default function Step1Identity({

  initialData,

  updateWizardData,

  onOriginalFileChange,
  originalFileRequired,
  photoBusy,
  photoStatus,
  onPhotoRetry,
  canRetryPhoto,
  canRemovePhoto,
}: Step1IdentityProps) {


  /* =========================================================
     RESPONSIVE ENGINE
  ========================================================= */

  const {
    tokens,
    isMobile,
  } = useResponsive();


  /* =========================================================
     THEME ENGINE
  ========================================================= */

  const {
    theme,
  } = useTheme();


  /* =========================================================
     PRESENTATION STYLES
  ========================================================= */

  const {

    pageStyle,

    formPanelStyle,

    formHeaderStyle,

     formHeaderIconStyle,

    formTitleStyle,

    formSubtitleStyle,

    photoSectionStyle,

    formBodyStyle,

  } =
    createStep1IdentityStyles(

      tokens,

      theme,

    );


  /* =========================================================
     LOCAL STATE
  ========================================================= */

  const [
    state,
    setState,
  ] = useState<IdentityState>(
    DEFAULT_STATE,
  );


  /* =========================================================
     INITIAL DATA SYNC
  ========================================================= */

  useEffect(() => {

    if (!initialData) {

      return;

    }

    setState(
      (previous) => ({

        ...previous,

        customerName:
          initialData.fullName ??
          previous.customerName,

        mobileNumber:
          initialData.mobileNumber ??
          previous.mobileNumber,

        customerId:
          initialData.customerId ??
          previous.customerId,

        photoUrl:
          initialData.photo ??
          previous.photoUrl,

        whatsappNumber:
          initialData.whatsapp ??
          previous.whatsappNumber,

        email:
          initialData.email ??
          previous.email,

        dateOfBirth:
          initialData.dateOfBirth ??
          previous.dateOfBirth,

        preferredLanguage:
          initialData.preferredLanguage ??
          previous.preferredLanguage,

      }),
    );

  }, [
    initialData,
  ]);


  /* =========================================================
     ACTIVE SERVER BUSINESS IDENTITY SYNC

     Business and Branch display values come from the
     authoritative signed FINORA Business Profile.

     They are presentation context only in Step 1.
     Final Customer persistence resolves authoritative scope
     independently during the create flow.
  ========================================================= */

  useEffect(() => {
    let active = true;

    async function hydrateServerIdentity(): Promise<void> {
      // Clear presentation values until the current scope
      // is verified against the same server source as Settings.
      setState((previous) => ({
        ...previous,
        businessName: "",
        branchName: "",
      }));

      try {
        const context = requireBusinessContext();

        const ownerId = context.ownerId?.trim() ?? "";
        const businessId = context.businessId?.trim() ?? "";
        const branchId = context.branchId?.trim() ?? "";

        if (!ownerId || !businessId || !branchId) {
          console.error(
            "[FINORA CUSTOMER] Active business scope unavailable."
          );
          return;
        }

        const result = await loadFinoraServerSettingsIdentity({
          ownerId,
          businessId,
          branchId,
        });

        if (!active) {
          return;
        }

        if (!result.success) {
          console.error(
            "[FINORA CUSTOMER] Server Business Identity unavailable:",
            result.errorCode
          );
          return;
        }

        const identity = result.data;

        if (
          identity.ownerId !== ownerId ||
          identity.businessId !== businessId ||
          identity.branchId !== branchId
        ) {
          console.error(
            "[FINORA CUSTOMER] Server Business Identity scope mismatch."
          );
          return;
        }

        const businessName = identity.businessName.trim();
        const branchName = identity.branchName.trim();

        if (!businessName || !branchName) {
          console.error(
            "[FINORA CUSTOMER] Business/Branch names unavailable."
          );
          return;
        }

        setState((previous) => ({
          ...previous,
          businessName,
          branchName,
        }));
      } catch (error) {
        if (active) {
          console.error(
            "[PAISARULE CUSTOMER] Server identity hydration failed:",
            error
          );
        }
      }
    }

    void hydrateServerIdentity();

    return () => {
      active = false;
    };
  }, []);

  /* =========================================================
     FIELD UPDATE
  ========================================================= */

  function updateField(

    field:
      keyof IdentityState,

    value:
      string | boolean,

  ): void {

    setState(
      (previous) => ({

        ...previous,

        [field]: value,

      }),
    );


    /* =======================================================
       CUSTOMER NAME
    ======================================================= */

    if (
      field === "customerName"
    ) {

      updateWizardData({

        fullName:
          String(value),

      });

    }


    /* =======================================================
       MOBILE NUMBER
    ======================================================= */

    if (
      field === "mobileNumber"
    ) {

      const mobileNumber =
        String(value);

      updateWizardData({

        mobileNumber,

        ...(state.whatsappSame
          ? {
              whatsapp:
                mobileNumber,
            }
          : {}),

      });

    }


    /* =======================================================
       WHATSAPP SAME NUMBER
    ======================================================= */

    if (
      field === "whatsappSame"
    ) {

      const sameNumber =
        Boolean(value);

      updateWizardData({

        whatsapp:
          sameNumber
            ? state.mobileNumber
            : state.whatsappNumber,

      });

      return;

    }


    /* =======================================================
       WHATSAPP NUMBER
    ======================================================= */

    if (
      field === "whatsappNumber"
    ) {

      const whatsappNumber =
        String(value);

      updateWizardData({

        whatsapp:
          state.whatsappSame
            ? state.mobileNumber
            : whatsappNumber,

      });

    }


    /* =======================================================
       EMAIL
    ======================================================= */

    if (
      field === "email"
    ) {

      updateWizardData({

        email:
          String(value),

      });

    }


    /* =======================================================
       DATE OF BIRTH
    ======================================================= */

    if (
      field === "dateOfBirth"
    ) {

      updateWizardData({

        dateOfBirth:
          String(value),

      });

    }


    /* =======================================================
       PREFERRED LANGUAGE
    ======================================================= */

    if (
      field === "preferredLanguage"
    ) {

      const preferredLanguage =
        String(value) as PreferredLanguage;

      updateWizardData({

        preferredLanguage,

      });

    }


    /* =======================================================
       CUSTOMER ID
    ======================================================= */

    if (
      field === "customerId"
    ) {

      updateWizardData({

        customerId:
          String(value),

      });

    }


    /* =======================================================
       CUSTOMER PHOTO
    ======================================================= */

    if (
      field === "photoUrl"
    ) {

      updateWizardData({

        photo:
          String(value),

      });

    }

  }


  /* =========================================================
     UI
  ========================================================= */

  return (

    <section
  style={{
    ...pageStyle,

    "--finora-theme-brand-accent":
      theme.colors.brand.accent,

    "--finora-theme-brand-accent-soft":
      theme.colors.brand.accentSoft,
  } as React.CSSProperties}
>

      <main
        style={
          formPanelStyle
        }
      >

  <header
  style={
    formHeaderStyle
  }
>

  <div
    style={{
      display: "flex",
      alignItems: "center",
      gap: "12px",
    }}
  >

    {/* =====================================================
        IDENTITY ICON
    ===================================================== */}

    <div
      style={{
        width: "42px",
        height: "42px",
        minWidth: "42px",

        borderRadius: "6px",

        display: "flex",
        alignItems: "center",
        justifyContent: "center",

        background:
          "transparent",

        color:
          "var(--finora-theme-brand-accent, #4D82E6)",

        border:
          "1px solid var(--finora-theme-brand-accent, #4D82E6)",

        boxSizing: "border-box",

        transform:
          "translateY(2px)",
      }}
    >

      <UserRound
        size={20}
        strokeWidth={2.2}
      />

    </div>


    {/* =====================================================
        TITLE + SUBTITLE
    ===================================================== */}

    <div
      style={{
        display: "flex",

        flexDirection: "column",

        justifyContent: "center",

        minWidth: 0,

        flex: 1,
      }}
    >

      <h1 style={{
          ...formTitleStyle, fontSize: isMobile ? "18px" : "23px", fontWeight: 750, fontFamily: "var(--finora-theme-font-family, Inter, sans-serif)", margin: 0,
        }}
      >
        Customer Identity
      </h1>


      <p style={{
          ...formSubtitleStyle, fontSize: isMobile ? "13px" : "14px", fontWeight: 500, fontFamily: "var(--finora-theme-font-family, Inter, sans-serif)", margin: "3px 0 0", maxWidth: "100%", whiteSpace: "normal", overflowWrap: "break-word", wordBreak: "break-word",
        }}
      >
        Create the customer's permanent
        PAISARULE digital identity.
      </p>

    </div>

  </div>

</header>


        <div
  style={{
    ...photoSectionStyle,

    "--finora-theme-brand-accent":
      theme.colors.brand.accent,

    "--finora-theme-brand-accent-soft":
      theme.colors.brand.accentSoft,
  } as React.CSSProperties}
>

          <CustomerPhotoUploader

            onOriginalFileChange={onOriginalFileChange}

            originalFileRequired={originalFileRequired}

            photoBusy={photoBusy}
            photoStatus={photoStatus}
            onPhotoRetry={onPhotoRetry}
            canRetryPhoto={canRetryPhoto}
            canRemovePhoto={canRemovePhoto}

            imageUrl={
              state.photoUrl
            }

            onImageChange={
              (image) =>
                updateField(
                  "photoUrl",
                  image,
                )
            }

          />

        </div>


        <div
          style={
            formBodyStyle
          }
        >

          <IdentityForm

            value={
              state
            }

            onChange={
              updateField
            }

          />

        </div>

      </main>

    </section>

  );

}


/* ===========================================================
   END
=========================================================== */
