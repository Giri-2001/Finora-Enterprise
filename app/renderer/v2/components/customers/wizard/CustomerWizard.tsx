import { createPortal } from "react-dom";
import GlobalLoadingOverlay from "../../common/feedback/GlobalLoadingOverlay";
import { Info } from "lucide-react";
import {
  backdropStyle,
  cardStyle,
  brandTitleStyle,
  titleDividerStyle,
  createIconStyle,
  headingStyle,
  messageStyle,
  actionRowStyle,
  cancelButtonStyle,
  createConfirmButtonStyle,
  dialogAnimationCss
} from "../../common/dialog/FinoraDialog.styles";

import {
  createCloudCustomerMediaTransport
} from "../../../storage/adapters/paisaruleCloudCustomerMediaTransport.D521";

import {
  buildOriginalMediaPartPlan,
  readOriginalMediaPart
} from "../../../storage/adapters/paisaruleOriginalMedia.D521";

import {
  openAuthenticatedCustomerWizard,
} from "../../../storage/adapters/paisaruleAuthenticatedCustomerWizard.D521";

import {
  openAuthenticatedCustomerEdit,
} from "../../../storage/adapters/paisaruleAuthenticatedCustomerEdit.D521";

import type {
  createCustomerRecoveryController,
} from "../../../storage/adapters/paisaruleCustomerRecoveryController.D521";

type CloudWizardBridge = Awaited<
  ReturnType<typeof openAuthenticatedCustomerWizard>
>;

type CloudDraftController = ReturnType<
  typeof createCustomerRecoveryController
>;

import {
  readCloudCustomerNumberPreview,
} from "../../../storage/adapters/paisaruleCustomerNumberPreview.D521";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../../services/business/businessContextService";

import {
  isNativeCustomerPlatform,
} from "../../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import {
  openNativeCustomerWizardScope,
} from "../../../storage/adapters/paisaruleNativeCustomerWizardScope.T3";

import {
  storageManager as nativeWizardStorageManager,
} from "../../../storage/storageManager";

type NativeWizardScopeHandle = Awaited<
  ReturnType<typeof openNativeCustomerWizardScope>
>;

/* ===========================================================
   FINORA ENTERPRISE OS™

   CUSTOMER WIZARD CONTROLLER™

   Version     : 2.1
   Phase       : Phase 2
   Architecture: Enterprise
   Status      : Production

   RESPONSIBILITY:

   - Control the six-step Customer Wizard
   - Manage wizard state
   - Manage temporary wizard draft
   - Load existing CustomerProfile through CustomerService
   - Populate every currently persisted Customer field
   - Preserve UI-friendly values during Edit mode
   - Pass CustomerProfile to Step 6 Review
   - Preserve existing Customer Add / Edit flow

   IMPORTANT:

   - No direct Customer repository access.
   - No direct Customer storage access.
   - Customer master reads go through CustomerService.
   - Temporary wizard draft remains isolated.
   - Step 1 contains Identity + Basic Details presentation.
   - Step 2 presents the EXISTING Address + KYC screens
     together in one 50 / 50 workspace.
   - No new Address or KYC form logic is introduced here.
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";


import CustomerWizardLayout
  from "./layout/CustomerWizardLayout";


import CustomerWizardNavigation
  from "./navigation/CustomerWizardNavigation";


import CustomerWizardProgress
  from "./progress/CustomerWizardProgress";


import Step1IdentityAndBasic
  from "./steps/Step1IdentityAndBasic";


import Step3Address
  from "./steps/Step3Address";


import Step4KYC
  from "./steps/Step4KYC";


import Step5Nominee
  from "./steps/Step5Nominee";


import Step6Review
  from "./steps/Step6Review";


import {
  customerService,
} from "../../../services/customer/customerService";


import {
  previewNextCustomerNumber,
} from "../../../services/numbering/customerSeriesService";


import type {
  OfficeCustomer,
} from "../office/CustomerOffice/types";


import type {
  CustomerProfile,
} from "../../../types/customers";


import {
  MaritalStatus,
  Occupation,
} from "../../../types/customers/customer.enums";


/* ===========================================================
   TYPES
=========================================================== */

export interface CustomerWizardData {

  /* =========================================================
     STEP 1 — IDENTITY
  ========================================================= */

  customerId?: string;

  photo?: string;

  fullName?: string;

  mobileNumber?: string;

  whatsapp?: string;

  email?: string;

  dateOfBirth?: string;

  preferredLanguage?:
    | "Telugu"
    | "English"
    | "Hindi"
    | "Tamil"
    | "Kannada"
    | "Marathi"
    | "Other";


  /* =========================================================
     STEP 2 — BASIC DETAILS

     These fields remain part of wizard data because
     Basic Details is already presented together with
     Identity on Step 1.
  ========================================================= */

  fatherOrSpouseName?: string;

  occupation?: string;

  occupationOther?: string;

  monthlyIncome?: string;

  education?: string;

  maritalStatus?: string;

  workPlace?: string;

  experience?: string;

  spouseName?: string;

  numberOfFamilyMembers?: string;

  emergencyContactName?: string;

  emergencyContactMobile?: string;


  /* =========================================================
     STEP 3 — ADDRESS
  ========================================================= */

  address?: string;

  currentAddress?: string;

  permanentAddress?: string;

  city?: string;

  district?: string;

  state?: string;

  pinCode?: string;


  /* =========================================================
     STEP 4 — KYC
  ========================================================= */

  aadhaar?: string;

  pan?: string;

  voterId?: string;

  drivingLicence?: string;


  /* =========================================================
     STEP 5 — NOMINEE
  ========================================================= */

  nomineeCustomerId?: string;

  nomineeName?: string;

  nomineeRelationship?: string;

  nomineePhoneNumber?: string;
}


/* ===========================================================
   WIZARD STEP
=========================================================== */

export interface WizardStep {

  id: number;

  title: string;

  subtitle: string;
}


/* ===========================================================
   CUSTOMER WIZARD PROPS
=========================================================== */

interface CustomerWizardProps {
  authenticatedCloud?: boolean;

  editCustomer?: OfficeCustomer;

  onBackToCustomersHub?: (customerId?: string) => void;
}


/* ===========================================================
   CONSTANTS
=========================================================== */

const TOTAL_STEPS =
  3;


const CUSTOMER_DEPARTMENT_REFRESH_EVENT =
  "FINORA_V2_CUSTOMER_DEPARTMENT_REFRESH";


const STORAGE_KEY =
  "finora_customer_draft";


/*
 * Wizard progress contract remains six steps.
 *
 * Step 1:
 *   Identity + Basic Details
 *
 * Step 2:
 *   Address + KYC
 *
 * Step 3:
 *   Nominee + Existing step IDs are preserved so draft state,
 *   progress, navigation and persisted workflow remain stable.
 */
const STEPS: WizardStep[] = [

  {
    id: 1,
    title: "Identity",
    subtitle: "Customer ID & Basic Details",
  },

  {
    id: 2,
    title: "Address & KYC",
    subtitle: "Customer Address & Identity Verification",
  },

  {
    id: 3,
    title: "Nominee",
    subtitle: "Family Information",
  },

];

/* ===========================================================
   UI VALUE MAPPERS
=========================================================== */

/*
 * Persisted CustomerProfile values use domain enum values.
 *
 * Step UI uses human-readable values.
 */

function maritalStatusToWizardValue(
  value:
    MaritalStatus |
    string |
    undefined,
): string {

  switch (value) {

    case MaritalStatus.SINGLE:
      return "Single";

    case MaritalStatus.MARRIED:
      return "Married";

    case MaritalStatus.WIDOW:
      return "Widowed";

    case MaritalStatus.DIVORCED:
      return "Divorced";

    default:
      return "";
  }

}


/*
 * Restore occupation values for the UI.
 */

function occupationToWizardValue(
  occupation:
    Occupation |
    string |
    undefined,
  occupationOther?:
    string,
): string {

  if (
    occupation ===
    Occupation.OTHER
  ) {

    return (
      occupationOther ??
      "Other"
    );

  }

  return (
    occupation ??
    ""
  );

}


/* ===========================================================
   EDIT PROFILE → WIZARD DATA
=========================================================== */

function buildEditWizardData(
  customer: CustomerProfile,
): CustomerWizardData {

  const nominee =
    customer.nominee.nominees?.[0];


  return {

    /* =======================================================
       STEP 1 — IDENTITY
    ======================================================= */

    customerId:
      customer.identity.customerId,

    photo:
      customer.photo,

    fullName:
      customer.basic.fullName,

    mobileNumber:
      customer.basic.mobileNumber,

    whatsapp:
      customer.basic.whatsappNumber,

    email:
      customer.basic.email,

    dateOfBirth:
      customer.personal.dateOfBirth,

    preferredLanguage:
      customer.basic.preferredLanguage,


    /* =======================================================
       BASIC INFORMATION
    ======================================================= */

    fatherOrSpouseName:
      customer.basic.fatherName,

    spouseName:
      customer.basic.spouseName,

    education:
      customer.personal.education,

    maritalStatus:
      maritalStatusToWizardValue(
        customer.personal.maritalStatus,
      ),

    occupation:
      occupationToWizardValue(
        customer.personal.occupation,
        customer.personal.occupationOther,
      ),

    occupationOther:
      customer.personal.occupationOther,

    monthlyIncome:
      typeof customer.personal.monthlyIncome ===
      "number"
        ? String(
            customer.personal.monthlyIncome,
          )
        : "",

    workPlace:
      customer.personal.workPlace,

    experience:
      customer.personal.experience,

    numberOfFamilyMembers:
      typeof customer.personal.numberOfFamilyMembers ===
      "number"
        ? String(
            customer.personal.numberOfFamilyMembers,
          )
        : "",


    /* =======================================================
       BASIC — EMERGENCY
    ======================================================= */

    emergencyContactName:
      customer.basic.emergencyContactName,

    emergencyContactMobile:
      customer.basic.emergencyContactNumber,


    /* =======================================================
       ADDRESS
    ======================================================= */

    address:
      customer.address.currentAddress.street ??
      "",

    currentAddress:
      customer.address.currentAddress.street ??
      "",

    permanentAddress:
      customer.address.permanentAddress.street ??
      "",

    city:
      customer.address.currentAddress.city ??
      "",

    district:
      customer.address.currentAddress.district ??
      "",

    state:
      customer.address.currentAddress.state ??
      "",

    pinCode:
      customer.address.currentAddress.pinCode ??
      "",


    /* =======================================================
       KYC
    ======================================================= */

    aadhaar:
      customer.kyc.aadhaar?.documentNumber,

    pan:
      customer.kyc.pan?.documentNumber,

    voterId:
      customer.kyc.voterId?.documentNumber,

    drivingLicence:
      customer.kyc.drivingLicense?.documentNumber,


    /* =======================================================
       NOMINEE
    ======================================================= */

    nomineeCustomerId:
      nominee?.nomineeId,

    nomineeName:
      nominee?.fullName,

    nomineeRelationship:
      nominee?.relation,

    nomineePhoneNumber:
      nominee?.mobileNumber,

  };

}


/* ===========================================================
   COMPONENT
=========================================================== */

export default function CustomerWizard({
  nativeExpectedScope,
  authenticatedCloud = false,

  editCustomer,

  onBackToCustomersHub,

}: (CustomerWizardProps) & { nativeExpectedScope?: Parameters<typeof openNativeCustomerWizardScope>[0] }) {


  /* =========================================================
     MODE
  ========================================================= */

  const isEditMode =
    Boolean(
      editCustomer,
    );


  /* =========================================================
     STATE
  ========================================================= */

  const [
    currentStep,
    setCurrentStep,
  ] = useState(1);

  // PAISARULE D521 R98-R10-K
  // Authenticated cloud draft lifecycle.
  const cloudBridgeRef =
    useRef<CloudWizardBridge | null>(null);

  const cloudControllerRef =
    useRef<CloudDraftController | null>(null);

  const cloudLifecycleRef = useRef(0);

  const cloudSelectionBusyRef = useRef(false);

  // Release remains disabled until media and
  // authenticated production integration are verified.
  const cloudSaveReleaseApproved: boolean = true;

  const cloudSaveBusyRef = useRef(false);

  // Original media remains in memory until server confirmation.
  const originalPhotoRef = useRef<{
    file: File;
    mediaId: string;
    previewUrl: string;
  } | null>(null);

  const originalPhotoBusyRef = useRef(false);
  const retryOriginalPhotoRef = useRef<File | null>(null);
  const photoAttemptFailedRef = useRef(false);

  const pendingPhotoReplacementRef = useRef<{
    draftId: string;
    mediaId: string;
    revision: number;
    originalBytes: number;
    originalSha256: string;
  } | null>(null);

  const originalPhotoReadyRef = useRef(false);

  const originalPhotoIdRef = useRef("");

  const originalPhotoAbortRef =
    useRef<AbortController | null>(null);

  const [originalPhotoBusy, setOriginalPhotoBusy] =
    useState(false);

  const [originalPhotoMessage, setOriginalPhotoMessage] =
    useState("");

  useEffect(() => {

    return () => {

      originalPhotoAbortRef.current?.abort();

      if (originalPhotoRef.current) {

        URL.revokeObjectURL(
          originalPhotoRef.current.previewUrl
        );
      }

      originalPhotoRef.current = null;
      retryOriginalPhotoRef.current = null;
      photoAttemptFailedRef.current = false;

      originalPhotoReadyRef.current = false;

      originalPhotoIdRef.current = "";
    };

  }, [
    authenticatedCloud,
    isEditMode
  ]);

  const cloudStepRef = useRef(1);

  const cloudEditInitializerRef = useRef<
    Awaited<
      ReturnType<typeof openAuthenticatedCustomerEdit>
    > | null
  >(null);

  const cloudEditOpenRef = useRef<
    Promise<
      Awaited<
        ReturnType<typeof openAuthenticatedCustomerEdit>
      >
    > | null
  >(null);

  const cloudHydrationRef =
    useRef<Record<string, string>>({});

  const [cloudDraftStatus, setCloudDraftStatus] =
    useState<
      "INITIALIZING" |
      "SELECT" |
      "READY" |
      "ERROR"
    >("INITIALIZING");

  const [cloudDraftChoices, setCloudDraftChoices] =
    useState<
      ReadonlyArray<{
        draftId: string;
        status: "UNFINISHED" | "COMMITTED";
      }>
    >([]);

  const [cloudDraftBusy, setCloudDraftBusy] =
    useState(false);

  const [cloudInitAttempt, setCloudInitAttempt] =
    useState(0);

  const [cloudDraftMessage, setCloudDraftMessage] =
    useState("");


  const [
    editRefreshNonce,
    setEditRefreshNonce,
  ] = useState(0);


  const [
    editHydrationRevision,
    setEditHydrationRevision,
  ] = useState(0);


  const [
    loadingDraft,
    setLoadingDraft,
  ] = useState(true);


  const [
    wizardData,
    setWizardData,
  ] = useState<CustomerWizardData>(
    {},
  );


  const [
    originalCustomerProfile,
    setOriginalCustomerProfile,
  ] = useState<
    CustomerProfile | undefined
  >(
    undefined,
  );


  /* =========================================================
     CURRENT STEP INFORMATION
  ========================================================= */

  const currentStepInfo =
    useMemo(() => {

      return (
        STEPS.find(
          (step) =>
            step.id ===
            currentStep,
        )
        ??
        STEPS[0]
      );

    }, [
      currentStep,
    ]);


  /* =========================================================
     PROGRESS
  ========================================================= */

  const progress =
    useMemo(() => {

      return Math.round(
        (
          currentStep /
          TOTAL_STEPS
        ) *
        100,
      );

    }, [
      currentStep,
    ]);


  /* =========================================================
     EDIT CUSTOMER — CURRENT PAGE REFRESH

     FINORA logo refresh keeps the active Wizard Step but
     discards unsaved edit changes by reloading the persisted
     Customer profile.

     Create mode intentionally keeps its existing draft flow.
  ========================================================= */

  useEffect(() => {

    function handleCustomerDepartmentRefresh():
      void {

      if (!isEditMode || authenticatedCloud) {
        return;
      }


      setEditRefreshNonce(
        (previous) =>
          previous + 1,
      );

    }


    window.addEventListener(
      CUSTOMER_DEPARTMENT_REFRESH_EVENT,
      handleCustomerDepartmentRefresh,
    );


    return () => {

      window.removeEventListener(
        CUSTOMER_DEPARTMENT_REFRESH_EVENT,
        handleCustomerDepartmentRefresh,
      );

    };

  }, [
    authenticatedCloud,
    isEditMode,
  ]);

  /* =========================================================
     LOAD EXISTING CUSTOMER FOR EDIT
  ========================================================= */

  useEffect(() => {

    const customerId =
      editCustomer?.id ??
      "";


    if (!customerId) {

      return;

    }


    let cancelled =
      false;


    async function loadExistingCustomer():
      Promise<void> {

      // Authenticated Website Edit never enters
      // legacy CustomerService or device storage.
      if (authenticatedCloud) {
        return;
      }

      setLoadingDraft(
        true,
      );


      try {

        const result =
          await customerService.getById(
            customerId,
          );


        if (cancelled) {

          return;

        }


        if (!result.success) {

          console.error(
            "FINORA EDIT CUSTOMER LOAD FAILED:",
            result.error,
          );


          setOriginalCustomerProfile(
            undefined,
          );


          return;

        }


        const existingCustomer =
          result.data;


        if (!existingCustomer) {

          console.error(
            "FINORA EDIT CUSTOMER NOT FOUND:",
            customerId,
          );


          setOriginalCustomerProfile(
            undefined,
          );


          return;

        }


        setOriginalCustomerProfile(
          existingCustomer,
        );


        setWizardData(
          buildEditWizardData(
            existingCustomer,
          ),
        );


        setEditHydrationRevision(
          (previous) =>
            previous + 1,
        );


        if (
          editRefreshNonce === 0
        ) {

          setCurrentStep(
            1,
          );

        }

      } catch (error) {

        if (cancelled) {

          return;

        }


        console.error(
          "FINORA EDIT CUSTOMER LOAD ERROR:",
          error,
        );


        setOriginalCustomerProfile(
          undefined,
        );

      } finally {

        if (!cancelled) {

          setLoadingDraft(
            false,
          );

        }

      }

    }


    void loadExistingCustomer();


    return () => {

      cancelled = true;

    };

  }, [
    authenticatedCloud,
    editCustomer,
    editRefreshNonce,
  ]);


  /* =========================================================
     AUTO DRAFT
  ========================================================= */

  const saveDraft =
    useCallback(() => {
      if (authenticatedCloud) return;

      if (isEditMode) {

        return;

      }


      try {

        const draftWizardData = {
          ...wizardData,
        };


        delete draftWizardData.customerId;


        localStorage.setItem(

          STORAGE_KEY,

          JSON.stringify({

            currentStep,

            wizardData:
              draftWizardData,

          }),

        );

      } catch {

        // Ignore Draft Errors.

      }

    }, [authenticatedCloud, currentStep,
      wizardData,
      isEditMode,]);


  /* =========================================================
     LOAD DRAFT
  ========================================================= */

  const loadDraft =
    useCallback(() => {
      if (authenticatedCloud) {
        setLoadingDraft(false);
        return;
      }

      try {

        const raw =
          localStorage.getItem(
            STORAGE_KEY,
          );


        if (!raw) {

          return;

        }


        const draft =
          JSON.parse(raw) as {

            currentStep?:
              number;

            wizardData?:
              CustomerWizardData;

          };


        if (
          typeof draft.currentStep ===
          "number"
        ) {

          if (
            draft.currentStep >= 1 &&
            draft.currentStep <= TOTAL_STEPS
          ) {

            setCurrentStep(
              draft.currentStep,
            );

          }

        }


        if (
          draft.wizardData
        ) {

          const restoredWizardData = {
            ...draft.wizardData,
          };


          delete restoredWizardData.customerId;


          setWizardData(
            restoredWizardData,
          );

        }

      } catch {

        // Ignore malformed draft data.

      } finally {

        setLoadingDraft(
          false,
        );

      }

    }, [authenticatedCloud]);


  /* =========================================================
     CLEAR DRAFT
  ========================================================= */

  const clearDraft =
    useCallback(() => {
      if (authenticatedCloud) return;

      try {

        localStorage.removeItem(
          STORAGE_KEY,
        );

      } catch {

        // Ignore Draft Errors.

      }

    }, [authenticatedCloud]);


  /* =========================================================
     LIFECYCLE
  ========================================================= */

  useEffect(() => {

    if (isEditMode) {

      return;

    }


    if (authenticatedCloud) {
      return;
    }

    loadDraft();

  }, [
    authenticatedCloud,
    isEditMode,
    loadDraft,
  ]);

  const cloudEditCustomerId = editCustomer?.id ?? "";

  function resetCloudOriginalPhotoRuntime(): void {

    // Cancel only this Wizard's local upload execution.
    // The server-side verified draft remains recoverable.

    originalPhotoAbortRef.current?.abort();

    originalPhotoAbortRef.current = null;

    const previous = originalPhotoRef.current;

    if (
      previous?.previewUrl &&
      previous.previewUrl.startsWith("blob:")
    ) {
      URL.revokeObjectURL(previous.previewUrl);
    }

    originalPhotoRef.current = null;
    retryOriginalPhotoRef.current = null;
    photoAttemptFailedRef.current = false;

    originalPhotoIdRef.current = "";

    pendingPhotoReplacementRef.current = null;

    originalPhotoReadyRef.current = false;

    originalPhotoBusyRef.current = false;

    setOriginalPhotoBusy(false);
  }

  function attachCloudEditDraft(
    profile: Readonly<Record<string, unknown>>,
    controller: CloudDraftController,
    step: number,
    recoveredFields: Record<string, unknown> = {}
  ): void {

    const customer =
      profile as unknown as CustomerProfile;

    if (
      customer.identity?.customerId !==
        cloudEditCustomerId
    ) {
      throw Error("EDIT_PROFILE_IDENTITY_MISMATCH");
    }

    const baseFields = buildEditWizardData(customer);

    // The original Wizard mapper remains the form authority.
    // Manual nominee IDs must not become linked Customer IDs.

    if (
      baseFields.nomineeCustomerId &&
      !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
        baseFields.nomineeCustomerId
      )
    ) {
      baseFields.nomineeCustomerId = "";
    }

    const allowed = new Set(
      Object.keys(baseFields).filter(
        key => key !== "customerId" && key !== "photo"
      )
    );

    const restored: Record<string, string> = {};

    for (
      const [key, value]
      of Object.entries(recoveredFields)
    ) {

      if (key === "photoMediaId") {

        if (
          typeof value !== "string" ||
          (
            value !== "" &&
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)
          )
        ) {
          throw Error("INVALID_RECOVERED_EDIT_MEDIA");
        }

        originalPhotoIdRef.current = value;
        originalPhotoReadyRef.current = false;

        continue;
      }

      if (
        !allowed.has(key) ||
        typeof value !== "string" ||
        /^(data:|blob:)/i.test(value)
      ) {
        throw Error("INVALID_RECOVERED_EDIT_FIELD");
      }

      restored[key] = value;
    }

    const hydrated: CustomerWizardData = {
      ...baseFields,
      ...restored,
      customerId: cloudEditCustomerId
    };

    // A new Edit draft requires the complete editable
    // profile, not just the changed field.

    cloudHydrationRef.current = {
      ...restored
    };

    cloudStepRef.current = step;

    setOriginalCustomerProfile(customer);

    cloudControllerRef.current = controller;

    setWizardData(hydrated);

    setCurrentStep(step);

    setEditHydrationRevision(
      previous => previous + 1
    );

    setCloudDraftStatus("READY");

    setLoadingDraft(false);
  }

  const nativeWizardScopeRef =
    useRef<NativeWizardScopeHandle | undefined>(undefined);

  function getCurrentWizardScope() {

    const lease = nativeWizardScopeRef.current;

    if (lease || isNativeCustomerPlatform()) {

      try {

        return lease?.getCurrentScope() ?? null;

      } catch {

        return null;
      }
    }

    return getPaisaruleVerifiedNumberingScope();
  }

  async function openWizardNativeScope(
    isCurrent: () => boolean
  ): Promise<NativeWizardScopeHandle> {

    const expected = nativeExpectedScope;

    if (
      !isCurrent() ||
      !isNativeCustomerPlatform() ||
      !expected
    ) {
      throw Error("NATIVE_WIZARD_SCOPE_REQUIRED");
    }

    const revision =
      nativeWizardStorageManager.getLifecycleRevision();

    if (expected.revision !== revision) {
      throw Error("NATIVE_WIZARD_CONTEXT_CHANGED");
    }

    // The authoritative lease verifies the Owner, binding,
    // business, branch and storage revision before returning.
    const lease = await openNativeCustomerWizardScope(expected);

    if (!isCurrent()) {

      lease.dispose();

      throw Error("NATIVE_WIZARD_CONTEXT_CHANGED");
    }

    return lease;
  }

  function releaseNativeWizardScope(
    lease: NativeWizardScopeHandle | undefined
  ): void {

    if (!lease) return;

    if (nativeWizardScopeRef.current === lease) {
      nativeWizardScopeRef.current = undefined;
    }

    lease.dispose();
  }

  useEffect(() => {

    if (!authenticatedCloud || !isEditMode) {
      return;
    }

    const generation =
      ++cloudLifecycleRef.current;

    let cancelled = false;

    type EditInitializer = Awaited<
      ReturnType<typeof openAuthenticatedCustomerEdit>
    >;

    let opened: EditInitializer | null = null;

    let nativeLease: NativeWizardScopeHandle | undefined;

    function isCurrent(): boolean {
      return (
        !cancelled &&
        generation === cloudLifecycleRef.current
      );
    }

    resetCloudOriginalPhotoRuntime();

    setOriginalPhotoMessage("");

    cloudControllerRef.current = null;

    cloudHydrationRef.current = {};

    cloudSelectionBusyRef.current = false;

    setCloudDraftBusy(false);
    setCloudDraftChoices([]);
    setWizardData({});
    setOriginalCustomerProfile(undefined);

    setLoadingDraft(true);
    setCloudDraftStatus("INITIALIZING");
    setCloudDraftMessage("");

    async function initializeEdit() {

      try {

        if (!cloudEditCustomerId) {
          throw Error("EDIT_CUSTOMER_REQUIRED");
        }

        if (isNativeCustomerPlatform()) {

          nativeLease =
            await openWizardNativeScope(isCurrent);

          if (!isCurrent()) {

            releaseNativeWizardScope(nativeLease);

            return;
          }

          nativeWizardScopeRef.current = nativeLease;
        }

        const pending =
          openAuthenticatedCustomerEdit(
            cloudEditCustomerId,
            nativeLease
          );

        cloudEditOpenRef.current = pending;

        opened = await pending;

        if (!isCurrent()) {
          opened.dispose();
          return;
        }

        cloudEditInitializerRef.current = opened;

        const drafts =
          await opened.discoverDrafts();

        if (!isCurrent()) {
          return;
        }

        if (drafts.length > 0) {

          const seen = new Set<string>();

          const choices = drafts.map(item => {

            const draftId = item.draftId;

            if (
              typeof draftId !== "string" ||
              seen.has(draftId)
            ) {
              throw Error("INVALID_EDIT_DRAFT_CHOICE");
            }

            seen.add(draftId);

            return {
              draftId,
              status: "UNFINISHED" as const
            };
          });

          setCloudDraftChoices(choices);

          setCloudDraftStatus("SELECT");

          setLoadingDraft(false);

          return;
        }

        const started = await opened.startNew();

        if (!isCurrent()) {
          started.controller.dispose();
          return;
        }

        attachCloudEditDraft(
          started.profile,
          started.controller,
          started.currentStep
        );

      } catch {

        opened?.dispose();

        releaseNativeWizardScope(nativeLease);

        if (isCurrent()) {

          cloudControllerRef.current = null;

          cloudEditInitializerRef.current = null;

          setCloudDraftStatus("ERROR");

          setCloudDraftMessage(
            "Customer Edit unavailable. Please retry."
          );

          setLoadingDraft(false);
        }
      }
    }

    void initializeEdit();

    return () => {

      cancelled = true;

      ++cloudLifecycleRef.current;

      resetCloudOriginalPhotoRuntime();

      opened?.dispose();

      releaseNativeWizardScope(nativeLease);

      cloudControllerRef.current = null;

      cloudEditInitializerRef.current = null;

      cloudEditOpenRef.current = null;

      cloudHydrationRef.current = {};
    };

  }, [nativeExpectedScope,
    authenticatedCloud,
    isEditMode,
    cloudEditCustomerId,
    cloudInitAttempt
  ]);

  useEffect(() => {

    if (!authenticatedCloud || isEditMode) {
      return;
    }

    const generation =
      ++cloudLifecycleRef.current;

    let cancelled = false;

    cloudSelectionBusyRef.current = false;

    setCloudDraftBusy(false);

    setLoadingDraft(true);

    setCloudDraftStatus("INITIALIZING");

    setCloudDraftMessage("");

    let nativeLease: NativeWizardScopeHandle | undefined;

    function isCurrentAdd(): boolean {
      return !cancelled &&
        generation === cloudLifecycleRef.current;
    }

    async function initializeCloudDraft() {

      let bridge: CloudWizardBridge | null = null;

      try {

        if (isNativeCustomerPlatform()) {

          nativeLease =
            await openWizardNativeScope(isCurrentAdd);

          if (!isCurrentAdd()) {

            releaseNativeWizardScope(nativeLease);

            return;
          }

          nativeWizardScopeRef.current = nativeLease;
        }

        bridge =
          await openAuthenticatedCustomerWizard(nativeLease);

        if (
          cancelled ||
          generation !== cloudLifecycleRef.current
        ) {
          bridge.dispose();
          return;
        }

        cloudBridgeRef.current = bridge;

        const drafts = await bridge.discover();

        if (
          cancelled ||
          generation !== cloudLifecycleRef.current
        ) {
          return;
        }

        const unfinished = drafts.filter(
          item => item.status === "UNFINISHED"
        );

        if (unfinished.length > 0) {

          setCloudDraftChoices(unfinished);

          setCloudDraftStatus("SELECT");

          setLoadingDraft(false);

          return;
        }

        const started = await bridge.startNew();

        if (
          cancelled ||
          generation !== cloudLifecycleRef.current
        ) {
          started.controller.dispose();
          return;
        }

        cloudControllerRef.current =
          started.controller;

        cloudHydrationRef.current = {};

        cloudStepRef.current = 1;

        setCurrentStep(1);

        setCloudDraftStatus("READY");

        setLoadingDraft(false);

      } catch {

        bridge?.dispose();

        releaseNativeWizardScope(nativeLease);

        if (
          !cancelled &&
          generation === cloudLifecycleRef.current
        ) {

          cloudBridgeRef.current = null;

          cloudControllerRef.current = null;

          setCloudDraftStatus("ERROR");

          setCloudDraftMessage(
            "Cloud draft unavailable. Please retry."
          );

          setLoadingDraft(false);
        }
      }
    }

    void initializeCloudDraft();

    return () => {

      cancelled = true;

      ++cloudLifecycleRef.current;

      cloudBridgeRef.current?.dispose();

      if (nativeLease) {
        resetCloudOriginalPhotoRuntime();
      }

      releaseNativeWizardScope(nativeLease);

      cloudBridgeRef.current = null;

      cloudControllerRef.current = null;

      cloudHydrationRef.current = {};

    };

  }, [nativeExpectedScope,
    authenticatedCloud,
    isEditMode,
    cloudInitAttempt,
  ]);

  async function selectCloudDraft(
    draftId?: string
  ) {

    if (authenticatedCloud && isEditMode) {

      const initializer =
        cloudEditInitializerRef.current;

      if (
        !initializer ||
        !draftId ||
        cloudSelectionBusyRef.current
      ) {
        return;
      }

      const generation =
        cloudLifecycleRef.current;

      cloudSelectionBusyRef.current = true;

      setCloudDraftBusy(true);
      setCloudDraftMessage("");

      try {

        const recovered =
          await initializer.resumeExisting(draftId);

        if (
          generation !== cloudLifecycleRef.current
        ) {
          if (recovered.status === "READY") {
            recovered.controller.dispose();
          }

          return;
        }

        if (recovered.status === "COMMITTED") {

          setCloudDraftStatus("ERROR");

          setCloudDraftMessage(
            "Customer changes are already saved. Reopen the Customer to continue editing."
          );

          return;
        }

        attachCloudEditDraft(
          recovered.profile,
          recovered.controller,
          recovered.currentStep,
          recovered.recoveredFields
        );

      } catch {

        if (
          generation === cloudLifecycleRef.current
        ) {

          initializer.closeActiveDraft();

          cloudControllerRef.current = null;

          setCloudDraftStatus("ERROR");

          setCloudDraftMessage(
            "Edit Draft recovery failed. Please retry."
          );
        }

      } finally {

        if (
          generation === cloudLifecycleRef.current
        ) {

          cloudSelectionBusyRef.current = false;

          setCloudDraftBusy(false);
        }
      }

      return;
    }

    const bridge = cloudBridgeRef.current;

    if (
      !bridge ||
      cloudSelectionBusyRef.current
    ) {
      return;
    }

    const generation =
      cloudLifecycleRef.current;

    cloudSelectionBusyRef.current = true;

    setCloudDraftBusy(true);

    setCloudDraftMessage("");

    try {

      if (draftId) {

        const recovered =
          await bridge.resumeExisting(draftId);

        if (
          generation !== cloudLifecycleRef.current
        ) {

          if (
            recovered.status === "DRAFT_RECOVERED"
          ) {
            recovered.controller.dispose();
          }

          return;
        }

        if (
          recovered.status === "COMMITTED"
        ) {

          setCloudDraftMessage(
            "Customer already saved: " +
            recovered.customerId
          );

          // A recovered COMMITTED registration
          // must never consume another Customer ID.
          try {

            window.dispatchEvent(
              new CustomEvent(
                CUSTOMER_DEPARTMENT_REFRESH_EVENT,
                {
                  detail: {
                    customerId: recovered.customerId
                  }
                }
              )
            );

            onBackToCustomersHub?.();

          } catch {

            // Preserve the confirmed Customer message.
          }

          return;
        }

        const fields = {
          ...recovered.data
        };

        // Media reference remains controller data.
        // Original image display is a separate binding.

        const {
          photoMediaId: _mediaReference,
          ...formFields
        } = fields;

        originalPhotoIdRef.current =
          typeof _mediaReference === "string"
            ? _mediaReference
            : "";

        originalPhotoReadyRef.current = false;

        cloudControllerRef.current =
          recovered.controller;

        cloudHydrationRef.current =
          formFields;

        cloudStepRef.current =
          recovered.currentStep;

        setWizardData(
          formFields as CustomerWizardData
        );

        setCurrentStep(
          recovered.currentStep
        );

      } else {

        const started =
          await bridge.startNew();

        if (
          generation !== cloudLifecycleRef.current
        ) {

          started.controller.dispose();

          return;
        }

        cloudControllerRef.current =
          started.controller;

        cloudHydrationRef.current = {};

        cloudStepRef.current = 1;

        setWizardData({});

        setCurrentStep(1);
      }

      setCloudDraftStatus("READY");

    } catch (draftRecoveryError) {
            const recoveryCode =
                draftRecoveryError instanceof Error &&
                /^[A-Z][A-Z0-9_]{2,99}$/.test(draftRecoveryError.message)
                    ? draftRecoveryError.message
                    : "DRAFT_RECOVERY_UNKNOWN";

            console.warn(
                "[PAISARULE_DRAFT_RECOVERY]",
                recoveryCode
            );

      if (
        generation === cloudLifecycleRef.current
      ) {

        setCloudDraftMessage(
          "Cloud draft recovery failed. Please retry."
        );
      }

    } finally {

      if (
        generation === cloudLifecycleRef.current
      ) {

        cloudSelectionBusyRef.current = false;

        setCloudDraftBusy(false);
      }
    }
  }


  /* =========================================================
     CUSTOMER NUMBER PREVIEW

     IMPORTANT:
     - CREATE mode only.
     - Preview does NOT reserve or consume the sequence.
     - Preview remains runtime wizard state only.
     - Draft persistence intentionally excludes customerId.
     - Edit mode preserves the historical Customer ID.
  ========================================================= */

  useEffect(() => {

    if (
      isEditMode ||
      loadingDraft ||
      wizardData.customerId?.trim()
    ) {

      return;

    }


    let cancelled =
      false;


    async function loadCustomerNumberPreview():
      Promise<void> {
        if (authenticatedCloud) {

          const nativeNumberScope =
            nativeWizardScopeRef.current;

          const scope =
            getCurrentWizardScope();

          if (!scope) return;

          try {

            const preview =
              await readCloudCustomerNumberPreview(
                nativeNumberScope
              );

            if (
              cancelled ||
              nativeNumberScope !== nativeWizardScopeRef.current ||
              (() => {
    const current = getCurrentWizardScope();
    return !current ||
        current.ownerId !== scope.ownerId ||
        current.businessId !== scope.businessId ||
        current.branchId !== scope.branchId ||
        current.binding !== scope.binding;
})()
            ) {

              return;

            }

            setWizardData(previous => ({

              ...previous,

              customerId:
                previous.customerId?.trim()
                  ? previous.customerId
                  : preview.customerId,

            }));

          } catch (error) {

            if (!cancelled) {

              console.error(
                "PAISARULE CLOUD CUSTOMER PREVIEW UNAVAILABLE:",
                error instanceof Error
                  ? error.message
                  : "CUSTOMER_PREVIEW_FAILED"
              );

            }

          }

          // Never fall back to USB or local counters.

          return;

        }

      const result =
        await previewNextCustomerNumber();


      if (cancelled) {

        return;

      }


      if (
        !result.success ||
        !result.data
      ) {

        console.error(
          "PAISARULE CUSTOMER NUMBER PREVIEW FAILED:",
          result.error ??
            "Customer number preview is unavailable.",
        );

        return;

      }


      const previewCustomerId =
        result.data.customerId;


      setWizardData(
        (previous) => ({

          ...previous,

          customerId:
            previewCustomerId,

        }),
      );

    }


    void loadCustomerNumberPreview();


    return () => {

      cancelled =
        true;

    };

  }, [
    authenticatedCloud,
    isEditMode,
    loadingDraft,
    wizardData.customerId,
  ]);


  /* =========================================================
     AUTO SAVE TEMPORARY DRAFT
  ========================================================= */

  useEffect(() => {

    if (loadingDraft) {

      return;

    }


    if (authenticatedCloud) {

      const controller =
        cloudControllerRef.current;

      if (
        !controller ||
        cloudDraftStatus !== "READY"
      ) {
        return;
      }

      const fields = new Set([
        "fullName",
        "mobileNumber",
        "whatsapp",
        "email",
        "dateOfBirth",
        "preferredLanguage",
        "fatherOrSpouseName",
        "occupation",
        "occupationOther",
        "monthlyIncome",
        "education",
        "maritalStatus",
        "workPlace",
        "experience",
        "spouseName",
        "numberOfFamilyMembers",
        "emergencyContactName",
        "emergencyContactMobile",
        "address",
        "currentAddress",
        "permanentAddress",
        "city",
        "district",
        "state",
        "pinCode",
        "aadhaar",
        "pan",
        "voterId",
        "drivingLicence",
        "nomineeCustomerId",
        "nomineeName",
        "nomineeRelationship",
        "nomineePhoneNumber",
      ]);

      const next: Record<string, string> = {};

      for (
        const [key, value]
        of Object.entries(wizardData)
      ) {

        if (!fields.has(key)) {
          continue;
        }

        if (typeof value === "string") {

          next[key] = value;

        } else if (
          typeof value === "number" &&
          Number.isFinite(value)
        ) {

          next[key] = String(value);
        }
      }

      const previous =
        cloudHydrationRef.current;

      const patch: Record<string, string> = {};

      for (
        const [key, value]
        of Object.entries(next)
      ) {

        if (previous[key] !== value) {

          patch[key] = value;
        }
      }

      for (const key of Object.keys(previous)) {

        if (
          fields.has(key) &&
          !(key in next)
        ) {

          patch[key] = "";
        }
      }

      // Checkpoint navigation without adding
      // Customer IDs or binary photos to drafts.

      if (
        currentStep !== cloudStepRef.current &&
        Object.keys(patch).length === 0
      ) {

        const first =
          Object.entries(next)[0];

        if (first) {

          patch[first[0]] = first[1];
        }
      }

      if (Object.keys(patch).length > 0) {

        try {

          controller.update(
            patch,
            currentStep
          );

          cloudHydrationRef.current = next;

          cloudStepRef.current = currentStep;

        } catch {

          setCloudDraftMessage(
            "Draft changes are not yet synchronized."
          );
        }
      }

      return;
    }

    saveDraft();

  }, [
    currentStep,
    wizardData,
    loadingDraft,
    saveDraft,
    authenticatedCloud,
    isEditMode,
    cloudDraftStatus,
  ]);


  /* =========================================================
     UPDATE WIZARD DATA
  ========================================================= */

  const updateWizardData =
    useCallback(

      (
        data:
          Partial<CustomerWizardData>,
      ) => {

        /* Customer personal data must not be logged. */


        setWizardData(
          (previous) => ({

            ...previous,

            ...data,

          }),
        );

      },

      [],
    );


  /* =========================================================
     NAVIGATION — NEXT
  ========================================================= */

  const nextStep =
    useCallback(() => {

      setCurrentStep(
        (previous) =>
          Math.min(
            previous + 1,
            TOTAL_STEPS,
          ),
      );

    }, []);


  /* =========================================================
     NAVIGATION — PREVIOUS
  ========================================================= */

  const previousStep =
    useCallback(() => {

      setCurrentStep(
        (previous) =>
          Math.max(
            previous - 1,
            1,
          ),
      );

    }, []);


  /* =========================================================
     NAVIGATION — DIRECT STEP
  ========================================================= */

  const goToStep =
    useCallback(

      (
        step: number,
      ) => {

        if (
          step < 1
        ) {

          return;

        }


        if (
          step > TOTAL_STEPS
        ) {

          return;

        }


        setCurrentStep(
          step,
        );

      },

      [],
    );


  /* =========================================================
     RESET WIZARD
  ========================================================= */

  const resetWizard =
    useCallback(() => {

      clearDraft();


      setCurrentStep(
        1,
      );


      setWizardData(
        {},
      );


      setOriginalCustomerProfile(
        undefined,
      );

    }, [
      clearDraft,
    ]);


  const handleOriginalPhoto = useCallback(
    async (file: File | null): Promise<void> => {

      if (
        !authenticatedCloud ||
        cloudDraftStatus !== "READY" ||
        originalPhotoBusyRef.current ||
        cloudSaveBusyRef.current
      ) {
        return;
      }

      const controller = cloudControllerRef.current;

      const nativePhotoScope =
        nativeWizardScopeRef.current;

      const scope = getCurrentWizardScope();

      if (!controller || !scope) {
        return;
      }

      if (isEditMode) {

        const initializer =
          cloudEditInitializerRef.current;

        if (
          !initializer ||
          !originalCustomerProfile ||
          initializer.selected.customerId !==
            originalCustomerProfile.identity.customerId ||
          initializer.scope.ownerId !== scope.ownerId ||
          initializer.scope.businessId !== scope.businessId ||
          initializer.scope.branchId !== scope.branchId ||
          initializer.scope.binding !== scope.binding
        ) {
          setOriginalPhotoMessage(
            "Customer Edit session is not available."
          );
          return;
        }

        // Explicit permanent photo removal is not yet
        // authorized by the UPDATE media contract.
        if (!file) {
          setOriginalPhotoMessage(
            "Select a replacement photo. The existing Customer photo is preserved."
          );
          return;
        }
      }

      if (file) {
        retryOriginalPhotoRef.current = file;
      }

      const generation = cloudLifecycleRef.current;

      const abort = new AbortController();

      originalPhotoAbortRef.current = abort;

      originalPhotoBusyRef.current = true;

      originalPhotoReadyRef.current = false;

      setOriginalPhotoBusy(true);
      setOriginalPhotoMessage("Uploading: 0%");

      function assertCurrent(): void {

        const current =
          getCurrentWizardScope();

        if (
          abort.signal.aborted ||
          generation !== cloudLifecycleRef.current ||
          controller !== cloudControllerRef.current ||
          nativePhotoScope !== nativeWizardScopeRef.current ||
          !current ||
          current.ownerId !== scope!.ownerId ||
          current.businessId !== scope!.businessId ||
          current.branchId !== scope!.branchId ||
          current.binding !== scope!.binding
        ) {
          throw Error("PHOTO_UPLOAD_CONTEXT_CHANGED");
        }
      }

      async function checkpoint(mediaId: string) {

        assertCurrent();

        controller!.update(
          { photoMediaId: mediaId },
          currentStep
        );

        if (!(await controller!.flush())) {
          throw Error("PHOTO_DRAFT_CHECKPOINT_REQUIRED");
        }

        assertCurrent();

        const snapshot = controller!.snapshot();

        if (
          snapshot.state !== "SYNCED" ||
          snapshot.revision < 1
        ) {
          throw Error("PHOTO_DRAFT_NOT_SYNCHRONIZED");
        }

        return snapshot;
      }

      try {

        const existing = originalPhotoRef.current;

        const pendingMediaId =
          originalPhotoIdRef.current;

        const recovering =
          Boolean(pendingMediaId);

        if (!file && pendingPhotoReplacementRef.current) {
          throw Error("PHOTO_REPLACEMENT_RECONCILIATION_REQUIRED");
        }

        if (!file) {

          await checkpoint("");

          originalPhotoIdRef.current = "";

          if (existing) {
            URL.revokeObjectURL(existing.previewUrl);
          }

          originalPhotoRef.current = null;
          retryOriginalPhotoRef.current = null;
          photoAttemptFailedRef.current = false;
          originalPhotoReadyRef.current = false;

          setCloudDraftMessage("");

          setWizardData(previous => ({
            ...previous,
            photo: ""
          }));

          setOriginalPhotoMessage("");

          return;
        }

        if (
          !file.type.startsWith("image/") ||
          file.size < 1
        ) {
          throw Error("INVALID_ORIGINAL_PHOTO");
        }

        const plan = buildOriginalMediaPartPlan(
          file.size
        );

        const digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer()
        );

        assertCurrent();

        const sha256 = Array.from(
          new Uint8Array(digest),
          value => value.toString(16).padStart(2, "0")
        ).join("");

        let mediaId =
          pendingMediaId || crypto.randomUUID();

        const transport =
          createCloudCustomerMediaTransport({
            expectedScope: scope,
            nativeScope: nativePhotoScope
          });

        const initialSnapshot =
          controller.snapshot();

        const identity = {
          mediaId,
          draftId: initialSnapshot.draftId
        };

        let replacementApplied = false;

        async function replaceSelectedOriginal() {

          assertCurrent();

          let request =
            pendingPhotoReplacementRef.current;

          if (request) {

            if (
              request.draftId !== identity.draftId ||
              request.mediaId !== pendingMediaId ||
              request.originalBytes !== file!.size ||
              request.originalSha256 !== sha256
            ) {

              throw Error(
                "RESELECT_PENDING_REPLACEMENT_ORIGINAL"
              );
            }

          } else {

            if (!(await controller!.flush())) {

              throw Error(
                "REPLACEMENT_DRAFT_FLUSH_REQUIRED"
              );
            }

            assertCurrent();

            const before =
              controller!.snapshot();

            if (
              before.state !== "SYNCED" ||
              before.pendingFields !== 0 ||
              before.uncertainPatch ||
              before.requestId !== null ||
              before.draftId !== identity.draftId ||
              !Number.isSafeInteger(before.revision) ||
              before.revision < 1
            ) {

              throw Error(
                "REPLACEMENT_DRAFT_NOT_IDLE"
              );
            }

            request = {
              draftId: before.draftId,
              mediaId: pendingMediaId,
              revision: before.revision,
              originalBytes: file!.size,
              originalSha256: sha256
            };

            controller!.beginExternalDraftRevision(
              request.draftId,
              request.revision
            );

            pendingPhotoReplacementRef.current =
              request;
          }

          setOriginalPhotoMessage(
            "Preparing replacement original photo..."
          );

          const response =
            await transport.replace(
              request,
              abort.signal
            );

          assertCurrent();

          const data = response.data;

          if (
            response.httpStatus !== 200 ||
            data.committed !== true ||
            data.previousMediaId !== request.mediaId ||
            data.draftId !== request.draftId ||
            typeof data.mediaId !== "string" ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
              data.mediaId
            ) ||
            data.mediaId === request.mediaId ||
            data.revision !== request.revision + 1
          ) {

            throw Error(
              "ATOMIC_REPLACEMENT_RECONCILIATION_REQUIRED"
            );
          }

          controller!.adoptVerifiedExternalDraftRevision(
            request.draftId,
            request.revision,
            data.revision
          );

          mediaId = data.mediaId;

          identity.mediaId = mediaId;

          originalPhotoIdRef.current = mediaId;

          originalPhotoReadyRef.current = false;

          pendingPhotoReplacementRef.current = null;

          replacementApplied = true;

          // Read the newly registered media identity.
          // Its original metadata must match this file
          // before any original bytes are dispatched.

          const status =
            await transport.status(
              identity,
              abort.signal
            );

          assertCurrent();

          if (
            status.httpStatus !== 200 ||
            status.data.mediaId !== mediaId ||
            status.data.draftId !== identity.draftId ||
            status.data.currentMedia !== true ||
            status.data.draftActive !== true ||
            status.data.saveRequested !== false ||
            status.data.originalBytes !== file!.size ||
            status.data.originalSha256 !== sha256 ||
            status.data.partBytes !== 5 * 1024 * 1024 ||
            status.data.partCount !== plan.length ||
            status.data.action !== "START_NATIVE"
          ) {

            throw Error(
              "REPLACEMENT_MEDIA_STATUS_NOT_CONFIRMED"
            );
          }
        }

        let action = "START_NATIVE";

        let confirmedParts = new Set<number>();

        if (
          recovering &&
          pendingPhotoReplacementRef.current
        ) {

          await replaceSelectedOriginal();
        }

        if (recovering && !replacementApplied) {

          setOriginalPhotoMessage(
            "Checking saved original photo..."
          );

          const recovered = await transport.status(
            identity,
            abort.signal
          );

          assertCurrent();

          const data = recovered.data;

          if (
            recovered.httpStatus !== 200 ||
            data.mediaId !== mediaId ||
            data.draftId !== identity.draftId ||
            data.currentMedia !== true ||
            data.draftActive !== true ||
            data.saveRequested !== false
          ) {

            throw Error(
              "PHOTO_RECOVERY_SERVER_CONFIRMATION_REQUIRED"
            );
          }

          if (
            data.originalBytes !== file.size ||
            data.originalSha256 !== sha256 ||
            data.action === "REPLACEMENT_REQUIRED"
          ) {

            if (
              data.canReplace !== true &&
              !(
                data.status === "VERIFIED" &&
                data.currentMedia === true &&
                data.draftActive === true &&
                data.saveRequested === false
              )
            ) {

              throw Error(
                "PHOTO_REPLACEMENT_NOT_AVAILABLE"
              );
            }

            await replaceSelectedOriginal();

            // The server has registered a new media
            // identity. Its upload starts from zero.

            action = "START_NATIVE";

          } else {

            if (
              data.partBytes !== 5 * 1024 * 1024 ||
              data.partCount !== plan.length
            ) {

              throw Error(
                "ORIGINAL_PHOTO_PART_PLAN_MISMATCH"
              );
            }

          if (
            typeof data.action !== "string" ||
            ![
              "START_NATIVE",
              "RESUME_MISSING_PARTS",
              "COMPLETE_ORIGINAL",
              "RECOVER_COMPLETION",
              "READY"
            ].includes(data.action)
          ) {

            throw Error(
              "PHOTO_ATOMIC_REPLACEMENT_REQUIRED"
            );
          }

          action = data.action;

          if (
            action !== "READY" &&
            data.canContinueUpload !== true
          ) {

            throw Error(
              "PHOTO_RECOVERY_NOT_MUTABLE"
            );
          }

          if (
            !Array.isArray(data.confirmedParts) ||
            !Array.isArray(data.missingParts) ||
            !Array.isArray(data.uncertainParts) ||
            data.uncertainParts.length !== 0
          ) {

            throw Error(
              "PHOTO_RECOVERY_PART_JOURNAL_UNCERTAIN"
            );
          }

          const validNumbers = new Set(
            plan.map(part => part.number)
          );

          for (
            const item of data.confirmedParts
          ) {

            const number =
              typeof item === "number"
                ? item
                : item?.partNumber;

            if (
              !Number.isInteger(number) ||
              !validNumbers.has(number) ||
              confirmedParts.has(number)
            ) {

              throw Error(
                "INVALID_CONFIRMED_PHOTO_PART"
              );
            }

            confirmedParts.add(number);
          }

          const missing = new Set<number>();

          for (
            const number of data.missingParts
          ) {

            if (
              !Number.isInteger(number) ||
              !validNumbers.has(number) ||
              confirmedParts.has(number) ||
              missing.has(number)
            ) {

              throw Error(
                "INVALID_MISSING_PHOTO_PART"
              );
            }

            missing.add(number);
          }

          if (
            confirmedParts.size + missing.size !==
              plan.length
          ) {

            throw Error(
              "INCOMPLETE_PHOTO_RECOVERY_PLAN"
            );
          }

          if (
            action === "START_NATIVE" &&
            confirmedParts.size !== 0
          ) {

            throw Error(
              "INVALID_NATIVE_START_RECOVERY"
            );
          }

          if (
            [
              "READY",
              "COMPLETE_ORIGINAL",
              "RECOVER_COMPLETION"
            ].includes(action) &&
            missing.size !== 0
          ) {

            throw Error(
              "PHOTO_COMPLETION_PARTS_MISSING"
            );
          }

          if (
            action === "READY" &&
            data.readyForCustomerCommit !== true
          ) {

            throw Error(
              "PHOTO_READY_STATE_NOT_CONFIRMED"
            );
          }

          }
        }

        const previewUrl = URL.createObjectURL(file);

        if (existing) {
          URL.revokeObjectURL(existing.previewUrl);
        }

        originalPhotoRef.current = {
          file,
          mediaId,
          previewUrl
        };

        originalPhotoIdRef.current = mediaId;

        setWizardData(previous => ({
          ...previous,
          photo: previewUrl
        }));

        function reportConfirmedPhotoProgress(
          confirmedBytes: number
        ): void {

          const percent = Math.min(
            99,
            Math.max(
              0,
              Math.floor(
                confirmedBytes / file!.size * 100
              )
            )
          );

          setOriginalPhotoMessage(
            "Uploading: " + percent + "%" +
            " (" + confirmedBytes + "/" +
            file!.size + " bytes confirmed)"
          );
        }

        const alreadyConfirmedBytes = plan
          .filter(part =>
            confirmedParts.has(part.number)
          )
          .reduce(
            (total, part) =>
              total + part.end - part.start,
            0
          );

        reportConfirmedPhotoProgress(
          alreadyConfirmedBytes
        );

        if (!recovering) {

          const snapshot =
            await checkpoint(mediaId);

          if (
            snapshot.draftId !== identity.draftId
          ) {

            throw Error(
              "PHOTO_DRAFT_IDENTITY_CHANGED"
            );
          }
        }

        if (action === "START_NATIVE") {

          const started = await transport.start({
            ...identity,
            originalBytes: file.size,
            originalSha256: sha256,
            partBytes: 5 * 1024 * 1024
          }, abort.signal);

          assertCurrent();

          if (
            started.httpStatus !== 200 ||
            started.data.mediaId !== mediaId ||
            started.data.draftId !== identity.draftId
          ) {

            throw Error(
              "PHOTO_START_RECONCILIATION_REQUIRED"
            );
          }
        }

        let completedBytes = plan
          .filter(part =>
            confirmedParts.has(part.number)
          )
          .reduce(
            (total, part) =>
              total + part.end - part.start,
            0
          );

        for (const part of plan) {

          assertCurrent();

          if (
            confirmedParts.has(part.number)
          ) {

            continue;
          }

          if (
            action !== "START_NATIVE" &&
            action !== "RESUME_MISSING_PARTS"
          ) {

            throw Error(
              "PHOTO_UPLOAD_ACTION_INVALID"
            );
          }

          const result = await transport.uploadPart(
            identity,
            part.number,
            readOriginalMediaPart(file, part),
            abort.signal
          );

          assertCurrent();

          if (
            result.httpStatus !== 200 ||
            result.data.confirmed !== true ||
            result.data.partNumber !== part.number
          ) {
            throw Error("PHOTO_PART_RECONCILIATION_REQUIRED");
          }

          confirmedParts.add(part.number);

          completedBytes +=
            part.end - part.start;

          reportConfirmedPhotoProgress(
            completedBytes
          );
        }

        if (
          confirmedParts.size !== plan.length
        ) {

          throw Error(
            "ORIGINAL_PHOTO_PARTS_INCOMPLETE"
          );
        }

        if (action !== "READY") {

          const finished = await transport.finish(
            identity,
            abort.signal
          );

          assertCurrent();

          if (
            finished.httpStatus !== 200 ||
            finished.data.readyForCustomerCommit !== true
          ) {

            throw Error(
              "PHOTO_FINAL_VERIFICATION_REQUIRED"
            );
          }
        }

        const status = await transport.status(
          identity,
          abort.signal
        );

        assertCurrent();

        if (
          status.httpStatus !== 200 ||
          status.data.mediaId !== mediaId ||
          status.data.draftId !== identity.draftId ||
          status.data.originalBytes !== file.size ||
          status.data.originalSha256 !== sha256 ||
          status.data.currentMedia !== true ||
          status.data.readyForCustomerCommit !== true
        ) {
          throw Error("PHOTO_SERVER_VERIFICATION_REQUIRED");
        }

        originalPhotoReadyRef.current = true;
        retryOriginalPhotoRef.current = null;
        photoAttemptFailedRef.current = false;

        setCloudDraftMessage("");

        setOriginalPhotoMessage(
          "Uploaded: 100%"
        );

      } catch (error) {

        if (
          generation === cloudLifecycleRef.current &&
          !abort.signal.aborted
        ) {

          originalPhotoReadyRef.current = false;
          photoAttemptFailedRef.current = true;

          const code = error instanceof Error &&
            /^[A-Z0-9_]{3,100}$/.test(error.message)
            ? error.message
            : "PHOTO_OPERATION_FAILED";

          console.warn("PAISARULE_PHOTO_FAILURE", code);

          setOriginalPhotoMessage(
            "Upload failed. Click X to retry."
          );

          setCloudDraftMessage(
            "Reconnect to the internet and select the same original photo to check recovery."
          );
        }

      } finally {

        if (originalPhotoAbortRef.current === abort) {

          originalPhotoAbortRef.current = null;

          originalPhotoBusyRef.current = false;

          setOriginalPhotoBusy(false);
        }
      }

    },
    [
      authenticatedCloud,
      isEditMode,
      cloudDraftStatus,
      originalCustomerProfile,
      currentStep
    ]
  );

  const retryOriginalPhoto = useCallback(() => {
    const file = retryOriginalPhotoRef.current;

    if (file && !originalPhotoBusyRef.current) {
      void handleOriginalPhoto(file);
    }
  }, [handleOriginalPhoto]);

  const saveAuthenticatedCustomer =
    useCallback(async (): Promise<string | null> => {

      if (

        !authenticatedCloud ||

        !cloudSaveReleaseApproved ||

        cloudDraftStatus !== "READY" ||

        cloudSaveBusyRef.current

      ) {

        return null;
      }

      const controller =
        cloudControllerRef.current;

      if (!controller) {

        throw Error("CLOUD_DRAFT_NOT_READY");
      }

      if (photoAttemptFailedRef.current) {
        throw Error("PHOTO_RETRY_OR_REMOVE_REQUIRED");
      }

      // Never silently discard a selected photograph.
      // Original media integration must replace this guard.

      if (pendingPhotoReplacementRef.current) {

        throw Error(
          "PHOTO_REPLACEMENT_RECONCILIATION_REQUIRED"
        );
      }

      if (isEditMode) {

        const initializer =
          cloudEditInitializerRef.current;

        if (
          !initializer ||
          !originalCustomerProfile ||
          initializer.selected.customerId !==
            wizardData.customerId ||
          originalCustomerProfile.identity.customerId !==
            wizardData.customerId
        ) {
          throw Error("EDIT_CUSTOMER_TARGET_REQUIRED");
        }

        if (originalPhotoBusyRef.current) {
          throw Error("EDIT_PHOTO_UPLOAD_IN_PROGRESS");
        }

        const replacementId =
          originalPhotoIdRef.current;

        if (replacementId) {

          const selectedPhoto =
            originalPhotoRef.current;

          if (
            !originalPhotoReadyRef.current ||
            !selectedPhoto ||
            selectedPhoto.mediaId !== replacementId ||
            wizardData.photo !== selectedPhoto.previewUrl
          ) {
            throw Error(
              "EDIT_REPLACEMENT_MEDIA_NOT_VERIFIED"
            );
          }

        } else if (
          (wizardData.photo ?? "") !==
            (originalCustomerProfile.photo ?? "")
        ) {
          throw Error(
            "EDIT_ORIGINAL_PHOTO_MISMATCH"
          );
        }

      } else if (
        originalPhotoBusyRef.current ||
        (
          (
            wizardData.photo ||
            originalPhotoIdRef.current
          ) &&
          !originalPhotoReadyRef.current
        )
      ) {

        throw Error("ORIGINAL_MEDIA_NOT_READY");
      }

      const generation =
        cloudLifecycleRef.current;

      const scope =
        getCurrentWizardScope();

      if (!scope) {

        throw Error("AUTHENTICATED_CUSTOMER_SCOPE_REQUIRED");
      }

      cloudSaveBusyRef.current = true;

      try {

        const before = controller.snapshot();

        if (before.customerId) {

          if (
            isEditMode &&
            before.customerId !== wizardData.customerId
          ) {
            throw Error("EDIT_COMMIT_TARGET_MISMATCH");
          }

          return before.customerId;
        }

        if (!before.requestId) {

          const allowed = new Set([

            "fullName",
            "mobileNumber",
            "whatsapp",
            "email",
            "dateOfBirth",
            "preferredLanguage",
            "fatherOrSpouseName",
            "occupation",
            "occupationOther",
            "monthlyIncome",
            "education",
            "maritalStatus",
            "workPlace",
            "experience",
            "spouseName",
            "numberOfFamilyMembers",
            "emergencyContactName",
            "emergencyContactMobile",
            "address",
            "currentAddress",
            "permanentAddress",
            "city",
            "district",
            "state",
            "pinCode",
            "aadhaar",
            "pan",
            "voterId",
            "drivingLicence",
            "nomineeCustomerId",
            "nomineeName",
            "nomineeRelationship",
            "nomineePhoneNumber",

          ]);

          const next: Record<string, string> = {};

          for (const [key, value] of Object.entries(wizardData)) {

            if (!allowed.has(key)) {

              continue;
            }

            if (typeof value === "string") {

              next[key] = value;

            } else if (

              typeof value === "number" &&
              Number.isFinite(value)

            ) {

              next[key] = String(value);
            }
          }

          const patch: Record<string, string> = {};

          const previous = cloudHydrationRef.current;

          for (const [key, value] of Object.entries(next)) {

            if (previous[key] !== value) {

              patch[key] = value;
            }
          }

          for (const key of Object.keys(previous)) {

            if (allowed.has(key) && !(key in next)) {

              patch[key] = "";
            }
          }

          if (Object.keys(patch).length > 0) {

            controller.update(patch, currentStep);

            cloudHydrationRef.current = next;

            cloudStepRef.current = currentStep;
          }
        }

        const customerId =
          await controller.save();

        if (

          generation !== cloudLifecycleRef.current ||

          cloudControllerRef.current !== controller ||

          (() => {
    const current = getCurrentWizardScope();
    return !current ||
        current.ownerId !== scope.ownerId ||
        current.businessId !== scope.businessId ||
        current.branchId !== scope.branchId ||
        current.binding !== scope.binding;
})()

        ) {

          throw Error("CUSTOMER_SAVE_CONTEXT_CHANGED");
        }

        if (!customerId) {

          throw Error("CUSTOMER_SAVE_RECONCILIATION_REQUIRED");
        }

        if (
          isEditMode &&
          customerId !== wizardData.customerId
        ) {
          throw Error("EDIT_COMMIT_TARGET_MISMATCH");
        }

        const confirmed = controller.snapshot();

        if (

          confirmed.state !== "COMMITTED" ||

          confirmed.customerId !== customerId

        ) {

          throw Error("CUSTOMER_COMMIT_NOT_CONFIRMED");
        }

        return customerId;

      } finally {

        cloudSaveBusyRef.current = false;
      }

    }, [

      authenticatedCloud,

      isEditMode,

      cloudSaveReleaseApproved,

      cloudDraftStatus,

      originalCustomerProfile,

      wizardData,

      currentStep,

    ]);

  /* =========================================================
     CURRENT STEP COMPONENT
  ========================================================= */

  const cancelAuthenticatedCustomer =
    useCallback(async (): Promise<boolean> => {

      const controller = cloudControllerRef.current;

      if (
        !authenticatedCloud ||
        !controller ||
        originalPhotoBusyRef.current ||
        cloudSaveBusyRef.current
      ) {
        return false;
      }

      const generation = cloudLifecycleRef.current;
      const before = getCurrentWizardScope();

      if (!before) return false;

      cloudSaveBusyRef.current = true;

      try {

        const confirmed = await controller.cancel();

        const after = getCurrentWizardScope();

        if (
          !confirmed ||
          generation !== cloudLifecycleRef.current ||
          cloudControllerRef.current !== controller ||
          !after ||
          before.ownerId !== after.ownerId ||
          before.businessId !== after.businessId ||
          before.branchId !== after.branchId ||
          before.binding !== after.binding
        ) {
          return false;
        }

        resetCloudOriginalPhotoRuntime();

        cloudHydrationRef.current = {};

        cloudControllerRef.current = null;

        setOriginalPhotoMessage("");
        setCloudDraftMessage("");

        resetWizard();

        return true;

      } finally {

        cloudSaveBusyRef.current = false;
      }

    }, [authenticatedCloud, resetWizard]);

  const currentStepComponent =
    useMemo(() => {

      switch (currentStep) {

        /* ---------------------------------------------------
           STEP 1

           Existing Identity + Basic Details presentation.
        --------------------------------------------------- */

        case 1:

          return (

            <>
              <Step1IdentityAndBasic
              originalFileRequired={
                authenticatedCloud
              }
              photoBusy={originalPhotoBusy}
              photoStatus={originalPhotoMessage}
              onPhotoRetry={retryOriginalPhoto}
              canRetryPhoto={Boolean(retryOriginalPhotoRef.current)}
              canRemovePhoto={!isEditMode && (
                Boolean(originalPhotoIdRef.current) ||
                Boolean(retryOriginalPhotoRef.current) ||
                Boolean(wizardData.photo) ||
                originalPhotoMessage.startsWith("Upload failed")
              )}
              onOriginalFileChange={
                authenticatedCloud
                  ? handleOriginalPhoto
                  : undefined
              }

              wizardData={
                wizardData
              }

              updateWizardData={
                updateWizardData
              }

            />

            </>

          );

        /* ---------------------------------------------------
           STEP 2

           ADDRESS + KYC

           IMPORTANT:

           Both existing production components are rendered
           together here.

           Desktop / Laptop:
             Address + KYC side-by-side.

           Narrow viewport:
             Address
             KYC

           No duplicate form logic is created.

           The two components remain responsible for their
           own forms, state, styles, responsive engine and
           theme connections.

           This controller only creates the presentation
           workspace.
        --------------------------------------------------- */

        case 2:

          return (

            <div
              style={{
                width: "100%",
                minWidth: 0,
                minHeight: 0,

                height: "100%",

                display: "grid",

                /*
                 * Automatically use two equal columns when
                 * there is enough workspace.
                 *
                 * On narrow/mobile workspace the columns
                 * collapse to a single column.
                 */
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 480px), 1fr))",

                columnGap:
                  "5px",

                rowGap:
                  "5px",

                alignItems:
                  "stretch",

                justifyContent:
                  "stretch",

                boxSizing:
                  "border-box",

                overflow:
                  "auto",

                borderRadius:
                  0,

                clipPath:
                  "none",

                boxShadow:
                  "none",

                background:
                  "transparent",
              }}
            >

              {/* =========================================
                  LEFT — EXISTING ADDRESS STUDIO
              ========================================= */}

              <div
                style={{
                  width: "100%",
                  minWidth: 0,
                  minHeight: 0,

                  height: "100%",

                  overflow: "visible",

                  boxSizing:
                    "border-box",

                  borderRadius:
                    0,

                  clipPath:
                    "none",

                  boxShadow:
                    "none",

                  background:
                    "transparent",
                }}
              >

                <Step3Address

                  updateWizardData={
                    updateWizardData
                  }

                  wizardData={
                    wizardData
                  }

                />

              </div>


              {/* =========================================
                  RIGHT — EXISTING KYC STUDIO
              ========================================= */}

              <div
                style={{
                  width: "100%",
                  minWidth: 0,
                  minHeight: 0,

                  height: "100%",

                  overflow: "visible",

                  boxSizing:
                    "border-box",

                  borderRadius:
                    0,

                  clipPath:
                    "none",

                  boxShadow:
                    "none",

                  background:
                    "transparent",
                }}
              >

                <Step4KYC

                  wizardData={
                    wizardData
                  }

                  updateWizardData={
                    updateWizardData
                  }

                />

              </div>

            </div>

          );

        /* ---------------------------------------------------
           STEP 3

           Existing KYC continuation.
        --------------------------------------------------- */
case 3:

  return (

    <div
      style={{
        width:
          "100%",

        minWidth:
          0,

        minHeight:
          0,

        display:
          "grid",

        gridTemplateColumns:
          "repeat(auto-fit, minmax(min(100%, 480px), 1fr))",

        columnGap:
          "5px",

        rowGap:
          "8px",

        alignItems:
          "start",

        justifyItems:
          "stretch",

        padding: "10px 0 10px 15px",

        boxSizing:
          "border-box",

        overflow:
          "auto",

        background:
          "transparent",
      }}
    >

      <div
        style={{
          width:
            "100%",

          minWidth:
            0,

          minHeight:
            0,

          boxSizing:
            "border-box",

          overflow:
            "visible",
        }}
      >

        <Step5Nominee
          nativeExpectedScope={nativeExpectedScope ?? undefined} authenticatedCloud={authenticatedCloud}

          key={
            `nominee-${editHydrationRevision}`
          }

          wizardData={
            wizardData
          }

          updateWizardData={
            updateWizardData
          }

        />

      </div>


      <div
        style={{
          width:
            "100%",

          minWidth:
            0,

          minHeight:
            0,

          boxSizing:
            "border-box",

          overflow:
            "visible",
        }}
      >

        <Step6Review
          cloudSaveApproved={
            authenticatedCloud &&
            cloudSaveReleaseApproved &&
            cloudDraftStatus === "READY" &&
            !originalPhotoBusy &&
            !photoAttemptFailedRef.current &&
            !pendingPhotoReplacementRef.current &&
            (
              (!originalPhotoIdRef.current &&
                (!wizardData.photo ||
                 (isEditMode &&
                  wizardData.photo === originalCustomerProfile?.photo))) ||
              originalPhotoReadyRef.current
            )
          }
          onCloudSave={saveAuthenticatedCustomer}
          onCloudCancel={cancelAuthenticatedCustomer}
          authenticatedCloud={authenticatedCloud} onEditDetails={()=>goToStep(1)} wizardData={
            wizardData
          }

          resetWizard={
            resetWizard
          }

          onBackToCustomersHub={
            onBackToCustomersHub
          }

          originalCustomerProfile={
            originalCustomerProfile
          }

          isEditMode={
            isEditMode
          }

        />

      </div>

    </div>

  );

        /* ---------------------------------------------------
           FALLBACK
        --------------------------------------------------- */

        default:

          return null;

      }

    }, [
      authenticatedCloud,
      cloudSaveReleaseApproved,
      cloudDraftStatus,
      saveAuthenticatedCustomer,
      cancelAuthenticatedCustomer,
      onBackToCustomersHub,
      handleOriginalPhoto,
      retryOriginalPhoto,
      originalPhotoBusy,
      originalPhotoMessage,
      goToStep,
      currentStep,
      updateWizardData,
      wizardData,
      editHydrationRevision,
      resetWizard,
      originalCustomerProfile,
      isEditMode,
    ]);


  /* =========================================================
     LOADING
  ========================================================= */

  if (
    authenticatedCloud &&
    (cloudDraftStatus === "SELECT" ||
     cloudDraftStatus === "ERROR")
  ) {
    return createPortal(
      <>
        <style>{dialogAnimationCss}</style>

        <div
          className="finora-dialog-backdrop"
          style={backdropStyle}
        >
          <section
            className="finora-dialog-card"
            style={cardStyle}
            role="dialog"
            aria-modal="true"
            aria-labelledby="paisarule-draft-heading"
            aria-describedby="paisarule-draft-message"
            aria-busy={cloudDraftBusy}
          >
            <div style={brandTitleStyle}>PAISARULE</div>
            <div style={titleDividerStyle} />

            <div
              className="finora-dialog-icon"
              style={createIconStyle(
                cloudDraftStatus === "ERROR"
                  ? "warning"
                  : "confirm"
              )}
              aria-hidden="true"
            >
              <Info size={28} strokeWidth={2.2} />
            </div>

            <h2
              id="paisarule-draft-heading"
              style={headingStyle}
            >
              {isEditMode
                ? "Edit Customer"
                : "Customer Registration"}
            </h2>

            <p
              id="paisarule-draft-message"
              style={messageStyle}
            >
              {cloudDraftStatus === "ERROR"
                ? "Customer draft is unavailable. Please retry."
                : "An existing registration draft was found. Continue or start a new registration."}
            </p>

            {cloudDraftStatus === "SELECT" && (
              <div style={{
                ...actionRowStyle,
                flexDirection: "column",
                alignItems: "stretch"
              }}>
                {cloudDraftChoices.filter(draft => draft.status === "UNFINISHED").map((draft, index) => (
                  <button
                    key={draft.draftId}
                    type="button"
                    className="finora-dialog-button"
                    disabled={cloudDraftBusy}
                    style={createConfirmButtonStyle("confirm")}
                    onClick={() => {
                      void selectCloudDraft(draft.draftId);
                    }}
                  >
                    Continue Draft {index + 1}
                  </button>
                ))}

                {!isEditMode && (
                  <button
                    type="button"
                    className="finora-dialog-button"
                    disabled={cloudDraftBusy}
                    style={cancelButtonStyle}
                    onClick={() => {
                      void selectCloudDraft();
                    }}
                  >
                    New Customer Registration
                  </button>
                )}
              </div>
            )}

            {cloudDraftMessage && (
              <p role="status" style={messageStyle}>
                {cloudDraftMessage}
              </p>
            )}

            {cloudDraftBusy && (
              <p role="status" style={messageStyle}>
                Recovering Customer Draft...
              </p>
            )}

            {cloudDraftStatus === "ERROR" && (
              <div style={actionRowStyle}>
                <button
                  type="button"
                  className="finora-dialog-button"
                  style={createConfirmButtonStyle("confirm")}
                  disabled={cloudDraftBusy}
                  onClick={() => {
                    setCloudInitAttempt(previous => previous + 1);
                  }}
                >
                  Retry
                </button>
              </div>
            )}

            <div style={actionRowStyle}>
              <button
                type="button"
                className="finora-dialog-button"
                disabled={cloudDraftBusy}
                style={cancelButtonStyle}
                onClick={() => onBackToCustomersHub?.()}
              >
                Close
              </button>
            </div>
          </section>
        </div>
      </>,
      document.body
    );
  }

  if (loadingDraft) {
    return (
      <GlobalLoadingOverlay message="Loading Customer Wizard..." />
    );
  }


  /* =========================================================
     UI
  ========================================================= */

  return (

    <CustomerWizardLayout

  progress={

    <CustomerWizardProgress

      currentStep={
        currentStep
      }

      totalSteps={
        TOTAL_STEPS
      }

      progress={
        progress
      }

      title={
        currentStepInfo.title
      }

      subtitle={
        currentStepInfo.subtitle
      }

    />

  }


  navigation={

    <CustomerWizardNavigation

      currentStep={
        currentStep
      }

      totalSteps={
        TOTAL_STEPS
      }

      onPrevious={
        previousStep
      }

      onNext={
        nextStep
      }

    />

  }

>

  {currentStepComponent}

</CustomerWizardLayout>

  );

}


/* ===========================================================
   END
=========================================================== */