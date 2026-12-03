import { createPortal } from "react-dom";
import {
  CheckCircle2,
  XCircle,
  LoaderCircle,
  TriangleAlert
} from "lucide-react";

import {
  cardStyle,
  brandTitleStyle,
  titleDividerStyle,
  createIconStyle,
  headingStyle,
  messageStyle,
  actionRowStyle,
  createConfirmButtonStyle,
  dialogAnimationCss
} from "../../../common/dialog/FinoraDialog.styles";

/* ==========================================================
   FINORA ENTERPRISE OS™

   CUSTOMER WIZARD
   STEP 6 — REVIEW ACTION WORKSPACE

   VERSION : 4.4
   STATUS  : Production

   RESPONSIBILITY:
   - Review checklist presentation
   - Customer review actions
   - Existing CustomerService persistence
   - New customer creation
   - Existing customer update

   IMPORTANT:
   - Step 5 already owns:
       Nominee Information
       Nominee Preview
       Customer Summary
       Validation Status
   - Step 6 MUST NOT render:
       Nominee Information
       Nominee Preview
       Customer Summary
   - Step 6 owns the RIGHT 3 review cards:
       Validation Status
       Review Checklist
       Customer Review Actions
   - Persistence remains unchanged.
   - No direct localStorage access.
   - No direct repository access.
   - No local breakpoint logic.
========================================================== */


/* ==========================================================
   IMPORTS
========================================================== */

import {
  useEffect,
  useState,
  useRef,
} from "react";


/* ==========================================================
   RESPONSIVE ENGINE
========================================================== */

import {
  useResponsive,
} from "../../../../utils/responsive";


import {
  getReviewResponsiveTokens,
} from "../../../../utils/responsive/customers/review/review.tokens";


import {
  createStep6ReviewStyles,
} from "./Step6Review.styles";


/* ==========================================================
   LAYOUT
========================================================== */

import StudioLayout
  from "../../../common/layout/StudioLayout";

import {
  startFinoraProcessing,
  stopFinoraProcessing,
} from "../../../common/feedback/finoraProcessing.service";
import {
  finoraError,
  finoraSuccess,
  finoraWarning,
} from "../../../common/dialog/finoraDialog.service";


/* ==========================================================
   REVIEW
========================================================== */

import ValidationStatus
  from "../../review/ValidationStatus";


import ReviewChecklist
  from "../../review/ReviewChecklist";


import ReviewActions
  from "../../review/ReviewActions";


/* ==========================================================
   SERVICE
========================================================== */

import {
  authorizeFinoraCommercialWrite,
} from "../../../../services/activation/finoraCommercialWriteGuard";


import {
  customerService,
} from "../../../../services/customer/customerService";


import {
  reserveNextCustomerNumber,
} from "../../../../services/numbering/customerSeriesService";


import {
  advanceFinoraCustomerRetryJournal,
} from "../../../../repositories/numbering/finoraCustomerReservationJournal";

import {
  prepareCentralCustomerReservation,
} from "../../../../services/numbering/finoraCustomerReservationCoordinator";

import {
  requireBusinessContext,
} from "../../../../services/business/businessContextService";

import {
  loadFinoraServerSettingsIdentity,
} from "../../../../services/business/finoraServerSettingsIdentity";

import {
  storageManager,
} from "../../../../storage/storageManager";

import {
  StorageMode,
} from "../../../../storage/storage.types";



import {
  customerCreatedNotificationGenerator,
} from "../../../../services/notifications/generation/customerCreatedNotificationGenerator";

import {
  useCustomerIdCardCapture,
} from "../../hub/cards/CustomerIdCardCapture/useCustomerIdCardCapture";

import {
  notificationArtifactService,
} from "../../../../services/notifications/artifacts/notificationArtifactService";

import {
  buildCustomerCreatedNotificationArtifactId,
} from "../../../../services/notifications/generation/notificationGenerationIdentity";


/* ==========================================================
   TYPES
========================================================== */

import type {
  CustomerProfile,
} from "../../../../types/customers";

import type {
  FinoraServerSettingsIdentity,
} from "../../../../services/business/finoraServerSettingsIdentity";


import type {
  CustomerWizardData,
} from "../CustomerWizard";


import {
  CustomerStatus,
  CustomerRisk,
  CustomerGender,
  MaritalStatus,
  Occupation,
  KYCStatus,
  NomineeRelation,
} from "../../../../types/customers/customer.enums";


import type {
  Education,
} from "../../../../types/customers/customer.personal.types";


import {
  CustomerTimelineEventType,
  CustomerTimelinePriority,
} from "../../../../types/customers/customer.timeline.types";


/* ==========================================================
   PROPS
========================================================== */

interface Step6ReviewProps {
  cloudSaveApproved?: boolean;
  onCloudSave?: () => Promise<string | null>;
  onCloudCancel?: () => Promise<boolean>;
  onEditDetails?: () => void;
  authenticatedCloud?: boolean;

  wizardData:
    CustomerWizardData;

  resetWizard:
    () => void;

  onBackToCustomersHub?: (customerId?: string) => void;

  originalCustomerProfile?:
    CustomerProfile;

  isEditMode?:
    boolean;

}


/* ==========================================================
   HELPERS
========================================================== */

function valueOrEmpty(
  value?: string,
): string {

  return value?.trim() ?? "";

}


function toNumber(
  value?: string,
): number | undefined {

  const normalized =
    value?.trim() ?? "";

  if (!normalized) {

    return undefined;

  }

  const parsed =
    Number(
      normalized,
    );

  return Number.isFinite(parsed)
    ? parsed
    : undefined;

}


function toGender(
  value?: string,
): CustomerGender {

  const normalized =
    value?.trim().toUpperCase();

  if (
    normalized ===
    CustomerGender.MALE
  ) {

    return CustomerGender.MALE;

  }

  if (
    normalized ===
    CustomerGender.FEMALE
  ) {

    return CustomerGender.FEMALE;

  }

  return CustomerGender.OTHER;

}


function toMaritalStatus(
  value?: string,
): MaritalStatus {

  const normalized =
    value?.trim().toUpperCase();

  if (
    normalized ===
    MaritalStatus.MARRIED
  ) {

    return MaritalStatus.MARRIED;

  }

  if (
    normalized ===
    MaritalStatus.WIDOW
  ) {

    return MaritalStatus.WIDOW;

  }

  if (
    normalized ===
    MaritalStatus.DIVORCED
  ) {

    return MaritalStatus.DIVORCED;

  }

  return MaritalStatus.SINGLE;

}


function toOccupation(
  value?: string,
): Occupation {

  const normalized =
    value?.trim().toUpperCase();

  switch (normalized) {

    case Occupation.FARMER:
      return Occupation.FARMER;

    case Occupation.BUSINESS:
      return Occupation.BUSINESS;

    case Occupation.EMPLOYEE:
      return Occupation.EMPLOYEE;

    case Occupation.DRIVER:
      return Occupation.DRIVER;

    case Occupation.LABOUR:
      return Occupation.LABOUR;

    case Occupation.HOUSEWIFE:
      return Occupation.HOUSEWIFE;

    case Occupation.STUDENT:
      return Occupation.STUDENT;

    case Occupation.RETIRED:
      return Occupation.RETIRED;

    default:
      return Occupation.OTHER;

  }

}


function toEducation(
  value?: string,
): Education | undefined {

  const normalized =
    value?.trim();

  if (!normalized) {

    return undefined;

  }

  const validValues: Education[] = [

    "No Formal Education",
    "Primary",
    "Secondary",
    "Intermediate",
    "Diploma",
    "Graduate",
    "Post Graduate",
    "Doctorate",
    "Other",

  ];

  return validValues.find(
    (item) =>
      item.toLowerCase() ===
      normalized.toLowerCase(),
  );

}


function toNomineeRelation(
  value?: string,
): NomineeRelation {

  const normalized =
    value?.trim().toUpperCase();

  switch (normalized) {

    case NomineeRelation.FATHER:
      return NomineeRelation.FATHER;

    case NomineeRelation.MOTHER:
      return NomineeRelation.MOTHER;

    case NomineeRelation.HUSBAND:
      return NomineeRelation.HUSBAND;

    case NomineeRelation.WIFE:
      return NomineeRelation.WIFE;

    case NomineeRelation.SON:
      return NomineeRelation.SON;

    case NomineeRelation.DAUGHTER:
      return NomineeRelation.DAUGHTER;

    case NomineeRelation.BROTHER:
      return NomineeRelation.BROTHER;

    case NomineeRelation.SISTER:
      return NomineeRelation.SISTER;

    case NomineeRelation.UNCLE:
      return NomineeRelation.UNCLE;

    case NomineeRelation.AUNT:
      return NomineeRelation.AUNT;

    case NomineeRelation.FRIEND:
      return NomineeRelation.FRIEND;

    default:
      return NomineeRelation.OTHER;

  }

}


/* ==========================================================
   COMPONENT
========================================================== */

export default function Step6Review({
  onEditDetails,
  authenticatedCloud = false,
  cloudSaveApproved = false,
  onCloudSave,
  onCloudCancel,

  wizardData,

  resetWizard,

  onBackToCustomersHub,

  originalCustomerProfile,

  isEditMode = false,

}: Step6ReviewProps) {


  /* ========================================================
     RESPONSIVE ENGINE
  ======================================================== */

  const {
    tokens,
  } =
    useResponsive();


  const reviewTokens =
    getReviewResponsiveTokens(
      tokens.meta.viewport,
    );

  /* ========================================================
     CUSTOMER ID CARD CAPTURE
  ======================================================== */

  const {
    capture:
      captureCustomerIdCard,
    captureNode:
      captureCustomerIdCardNode,
  } = useCustomerIdCardCapture();


  const {
    workspaceStyle,
    actionPanelStyle,
    actionAreaStyle,
  } =
    createStep6ReviewStyles(
      reviewTokens,
    );


  /* ========================================================
     SAVE STATE
  ======================================================== */

  const [
    isSaving,
    setIsSaving,
  ] = useState(false);

  /* ========================================================
     CUSTOMER ID CARD CAPTURE STATE
     ======================================================== */

  const [
    customerCaptureProfile,
    setCustomerCaptureProfile,
  ] = useState<
    CustomerProfile | undefined
  >(
    undefined,
  );

  /* ========================================================
     PENDING CUSTOMER NOTIFICATION IDENTITY
     ======================================================== */

  const [
    pendingNotificationBusinessIdentity,
    setPendingNotificationBusinessIdentity,
  ] = useState<
    FinoraServerSettingsIdentity | undefined
  >(
    undefined,
  );

  /* ========================================================
     CUSTOMER CREATED NOTIFICATION EFFECT
  ======================================================== */

  useEffect(() => {
    if (
      !customerCaptureProfile ||
      !pendingNotificationBusinessIdentity
    ) {
      return;
    }

    let cancelled = false;

    async function processCustomerCreatedNotification(): Promise<void> {
      const currentCustomer =
        customerCaptureProfile;

      const currentBusinessIdentity =
        pendingNotificationBusinessIdentity;

      if (
        !currentCustomer ||
        !currentBusinessIdentity
      ) {
        return;
      }

      try {
        const activeStorageMode =
          storageManager.getStorageMode();

        let mediaArtifactResult:
          Awaited<
            ReturnType<
              typeof notificationArtifactService.save
            >
          > | undefined;

        if (
          activeStorageMode === StorageMode.LOCAL ||
          activeStorageMode === StorageMode.USB
        ) {
          const artifactIdResult =
            buildCustomerCreatedNotificationArtifactId({
              ownerId:
                currentBusinessIdentity.ownerId,
              businessId:
                currentBusinessIdentity.businessId,
              branchId:
                currentBusinessIdentity.branchId,
              customerId:
                currentCustomer.identity.customerId,
            });

          if (!artifactIdResult.success) {
            console.error(
              "FINORA CUSTOMER CREATED ARTIFACT ID FAILED:",
              artifactIdResult.error,
            );
          } else {
            const captureResult =
              await captureCustomerIdCard(
                currentCustomer,
              );

            if (!captureResult.success) {
              console.error(
                "PAISARULE CUSTOMER ID CARD CAPTURE FAILED:",
                captureResult.error,
              );
            } else {
              mediaArtifactResult =
                await notificationArtifactService.save({
                  artifactId:
                    artifactIdResult.id,
                  kind:
                    "CUSTOMER_ID_CARD",
                  storageMode:
                    activeStorageMode,
                  mimeType:
                    "image/png",
                  fileName:
                    `${currentCustomer.identity.customerId}.png`,
                  contentBase64:
                    captureResult.contentBase64,
                  scope: {
                    ownerId:
                      currentBusinessIdentity.ownerId,
                    businessId:
                      currentBusinessIdentity.businessId,
                    branchId:
                      currentBusinessIdentity.branchId,
                  },
                });

              if (!mediaArtifactResult.success) {
                console.error(
                  "FINORA CUSTOMER CREATED ARTIFACT SAVE FAILED:",
                  mediaArtifactResult.error,
                );
              }
            }
          }
        } else {
          console.warn(
            "FINORA CUSTOMER CREATED ARTIFACT SKIPPED:",
            `Unsupported storage mode ${activeStorageMode}.`,
          );
        }
          if (
            !mediaArtifactResult ||
            !mediaArtifactResult.success
          ) {
            console.error(
              "FINORA CUSTOMER CREATED NOTIFICATION BLOCKED:",
              "A durable Customer ID Card artifact is required before Notification generation.",
            );

            return;
          }

          const generatedAt =
            new Date().toISOString();

          const notificationResult =
            await customerCreatedNotificationGenerator.generate({
              customer:
                currentCustomer,

              businessIdentity:
                currentBusinessIdentity,

              generatedAt,

              mediaArtifact:
                mediaArtifactResult.data,
            });

          if (!notificationResult.success) {
          console.error(
            "FINORA CUSTOMER CREATED NOTIFICATION GENERATION FAILED:",
            notificationResult.error,
          );

          return;
        }

        setCustomerCaptureProfile(undefined);

        setPendingNotificationBusinessIdentity(undefined);



      } catch (error) {
        console.error(
          "FINORA CUSTOMER CREATED NOTIFICATION EFFECT FAILED:",
          error,
        );
      }
    }

    void processCustomerCreatedNotification();

    return () => {
      cancelled = true;
    };
  }, [
    captureCustomerIdCard,
    customerCaptureProfile,
    pendingNotificationBusinessIdentity,
    resetWizard,
  ]);


  /* ========================================================
     REVIEW VALUES
  ======================================================== */

  const customerId =
    valueOrEmpty(
      wizardData.customerId,
    );


  const customerName =
    valueOrEmpty(
      wizardData.fullName,
    );


  const mobileNumber =
    valueOrEmpty(
      wizardData.mobileNumber,
    );


  const address =
    valueOrEmpty(
      wizardData.address ||
      wizardData.currentAddress,
    );


  const aadhaar =
    valueOrEmpty(
      wizardData.aadhaar,
    );


  const pan =
    valueOrEmpty(
      wizardData.pan,
    );


  const voterId =
    valueOrEmpty(
      wizardData.voterId,
    );


  const drivingLicence =
    valueOrEmpty(
      wizardData.drivingLicence,
    );


  /* ========================================================
     NOMINEE VALUES

     Step 5 owns the editable nominee workspace.
     Step 6 reads the synchronized wizard values only.
  ======================================================== */

  const nomineeCustomerId =
    valueOrEmpty(
      wizardData.nomineeCustomerId,
    );


  const nomineeName =
    valueOrEmpty(
      wizardData.nomineeName,
    );


  const nomineeRelationship =
    valueOrEmpty(
      wizardData.nomineeRelationship,
    );


  const nomineePhoneNumber =
    valueOrEmpty(
      wizardData.nomineePhoneNumber,
    );


  /* ========================================================
     VALIDATION
  ======================================================== */

  const identityComplete =
    Boolean(
      customerName &&
      mobileNumber,
    );


  const addressComplete =
    Boolean(
      address,
    );


  const nomineeAdded =
    Boolean(
      (
        nomineeName ||
        nomineeCustomerId
      ) &&
      nomineeRelationship,
    );


  const aadhaarProvided =
    Boolean(
      aadhaar,
    );


  const kycVerified =
    Boolean(
      identityComplete &&
      addressComplete &&
      aadhaarProvided,
    );


  /* ========================================================
     CHECKLIST
  ======================================================== */

  const checklistItems = [

    {
      label:
        "Identity Completed",

      completed:
        identityComplete,
    },

    {
      label:
        "Basic Details Completed",

      completed:
        Boolean(
          customerName &&
          mobileNumber,
        ),
    },

    {
      label:
        "Address Completed",

      completed:
        addressComplete,
    },

    {
      label:
        kycVerified
          ? "KYC Verified"
          : (
              !aadhaarProvided &&
              !nomineeAdded
                ? "KYC Pending — Aadhaar & Nominee Required"
                : !aadhaarProvided
                  ? "KYC Pending — Aadhaar Required"
                  : "KYC Pending — Nominee Required"
            ),

      completed:
        kycVerified,
    },

    {
      label:
        "Nominee Added",

      completed:
        nomineeAdded,
    },

  ];


  /* ========================================================
     SAVE / UPDATE CUSTOMER
  ======================================================== */

  // FINORA_P1_730P_STABLE_RETRY_KEY
  // Retain one UUID across retries in this mounted wizard.
  // Never generate a second UUID after an uncertain result.
  // Durable USB journal is required before live activation.
  const customerReservationRetryKeyRef = useRef<string | null>(null);
  // FINORA_P1_732C_SAVED_CUSTOMER_RETRY_LOCK
  // Session-local guard; durable recovery remains USB-backed.
  const savedCustomerRetryLockRef = useRef<string | null>(null);
  // FINORA_P1_732E_NUMBERING_ATTEMPT_LOCK
  // Synchronous protection against concurrent Create clicks.
  const customerNumberingAttemptLockRef = useRef(false);


  const getCustomerReservationRetryKey = (): string => {
    if (customerReservationRetryKeyRef.current !== null) {
      return customerReservationRetryKeyRef.current;
    }
    const key = crypto.randomUUID();
    customerReservationRetryKeyRef.current = key;
    return key;
  };

  // Show Save validation directly in the Customer Review workspace.
  const [customerValidationMessage, setCustomerValidationMessage] =
    useState<string | null>(null);

  type CloudSavePopup = {
    kind: "processing" | "success" | "error" | "warning";
    heading: string;
    message: string;
    customerId?: string;
  };

  const [cloudSavePopup, setCloudSavePopup] =
    useState<CloudSavePopup | null>(null);

  const cloudPopupLockRef = useRef(false);
  const cloudPopupDialogRef =
    useRef<HTMLDialogElement | null>(null);

  const cloudPopupVisible = cloudSavePopup !== null;

  useEffect(() => {
    if (!cloudPopupVisible) return;

    const dialog = cloudPopupDialogRef.current;
    if (!dialog) return;

    if (!dialog.open) dialog.showModal();

    return () => {
      if (dialog.open) dialog.close();
    };
  }, [cloudPopupVisible]);

  const showCloudPopup = (popup: CloudSavePopup): void => {
    cloudPopupLockRef.current = true;
    setCustomerValidationMessage(null);
    setCloudSavePopup(popup);
  };

  const closeCloudPopup = (): void => {
    if (!cloudSavePopup ||
        cloudSavePopup.kind === "processing") {
      return;
    }

    if (cloudSavePopup.kind === "success") {
      const customerId = cloudSavePopup.customerId;

      if (!customerId ||
          savedCustomerRetryLockRef.current !== customerId ||
          !onBackToCustomersHub) {
        return;
      }

      // The confirmed customer ID is passed to the existing
      // scope-checked Customer Office selection flow.
      // Parent unmount clears this Wizard and its media refs.
      onBackToCustomersHub(customerId);
      return;
    }

    cloudPopupLockRef.current = false;
    setCloudSavePopup(null);
  };

  const reportCustomerValidation = (message: string): void => {
    if (authenticatedCloud) {
      showCloudPopup({
        kind: "warning",
        heading: "Customer Validation",
        message
      });
      return;
    }

    setCustomerValidationMessage(message);
    void finoraWarning(message);
  };
  const handleSave =
    async (): Promise<void> => {
      if (authenticatedCloud) {

        if (

          !cloudSaveApproved ||

          !onCloudSave ||

          isSaving ||

          customerNumberingAttemptLockRef.current ||
          cloudPopupLockRef.current

        ) {

          return;
        }

        if (savedCustomerRetryLockRef.current !== null) {

          return;
        }

        if (!identityComplete) {

        const missingIdentityFields =
          [
            !customerName
              ? "Full Name"
              : "",

            !mobileNumber
              ? "Mobile Number"
              : "",
          ]
            .filter(Boolean)
            .join(", ");

        reportCustomerValidation(
          `Complete required Customer fields before saving: ${missingIdentityFields}.`,
        );

        return;

      }


      if (!/^[0-9]{10}$/.test(mobileNumber)) {
        reportCustomerValidation(
          "Step 1: Mobile Number must contain exactly 10 digits.",
        );
        return;
      }

      if (!addressComplete) {

        reportCustomerValidation(
          "Step 2: Current Address is required before saving the Customer.",
        );

        return;

      }


      // FINORA C5-G: Aadhaar is visibly starred in Step 2.
      // Optional address/KYC fields must not block Save.
      if (!aadhaarProvided) {
        reportCustomerValidation(
          "Step 2: Aadhaar Number is required before saving the Customer.",
        );
        return;
      }

      if (!nomineeAdded) {

        reportCustomerValidation(
          "Step 3: Enter Nominee Name or link an existing Customer Number, then select Relationship.",
        );

        return;

      }


      if (!nomineeRelationship) {

        reportCustomerValidation(
          "Select the Nominee Relationship before saving the Customer.",
        );

        return;

      }


      if (
        nomineePhoneNumber &&
        !/^[0-9]{10}$/.test(nomineePhoneNumber)
      ) {
        reportCustomerValidation(
          "Step 3: Nominee Phone Number must contain exactly 10 digits.",
        );
        return;
      }

        // PAISARULE R98-R13-S
        // Match authoritative Server validation.
        // Optional fields remain optional.

        const optionalMobiles = [
          {
            label: "WhatsApp Number",
            value: valueOrEmpty(wizardData.whatsapp),
          },
          {
            label: "Emergency Contact Mobile",
            value: valueOrEmpty(
              wizardData.emergencyContactMobile
            ),
          },
        ];

        for (const field of optionalMobiles) {
          if (
            field.value &&
            !/^[0-9]{10}$/.test(field.value)
          ) {
            reportCustomerValidation(
              "Step 1: " + field.label +
              " must contain exactly 10 digits."
            );
            return;
          }
        }

        const incomeText =
          String(wizardData.monthlyIncome ?? "").trim();

        if (incomeText) {
          const income = Number(incomeText);

          if (!Number.isFinite(income) || income < 0) {
            reportCustomerValidation(
              "Step 1: Enter a valid Monthly Income."
            );
            return;
          }
        }

        const familyText =
          String(
            wizardData.numberOfFamilyMembers ?? ""
          ).trim();

        if (familyText) {
          const count = Number(familyText);

          if (!Number.isSafeInteger(count) || count < 0) {
            reportCustomerValidation(
              "Step 1: Family Members must be a valid whole number."
            );
            return;
          }
        }

        const dob =
          valueOrEmpty(wizardData.dateOfBirth);

        if (dob) {
          const parsed =
            new Date(dob + "T00:00:00.000Z");

          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(dob) ||
            !Number.isFinite(parsed.getTime()) ||
            parsed.toISOString().slice(0, 10) !== dob
          ) {
            reportCustomerValidation(
              "Step 1: Enter a valid Date of Birth."
            );
            return;
          }
        }

        const selectedLanguage =
          valueOrEmpty(wizardData.preferredLanguage);

        const supportedLanguages = new Set([
          "Telugu",
          "English",
          "Hindi",
          "Tamil",
          "Kannada",
          "Marathi",
          "Other",
        ]);

        if (
          selectedLanguage &&
          !supportedLanguages.has(selectedLanguage)
        ) {
          reportCustomerValidation(
            "Step 1: Select a valid Preferred Language."
          );
          return;
        }

        const addressAlias =
          valueOrEmpty(wizardData.address);

        const currentAddressValue =
          valueOrEmpty(wizardData.currentAddress);

        if (
          addressAlias &&
          currentAddressValue &&
          addressAlias !== currentAddressValue
        ) {
          reportCustomerValidation(
            "Step 2: Review the Current Address before saving."
          );
          return;
        }

        customerNumberingAttemptLockRef.current = true;

        setIsSaving(true);

        showCloudPopup({
          kind: "processing",
          heading: isEditMode
            ? "Updating Customer..."
            : "Saving Customer...",
          message: "Securely saving Customer details. Please do not close this page."
        });

        try {

          const customerId = await onCloudSave();

          if (!customerId) {
            showCloudPopup({
              kind: "warning",
              heading: "Save Confirmation Required",
              message: "Customer Save is not confirmed. Verify the existing registration before retrying."
            });

            return;
          }

          savedCustomerRetryLockRef.current = customerId;

          const displayId = /-\d{6}$/.test(customerId)
            ? "PAISA-CUS-" + customerId.slice(-6)
            : customerId;

          showCloudPopup({
            kind: "success",
            heading: isEditMode
              ? "Customer Updated Successfully"
              : "Customer Saved Successfully",
            message: "Customer ID: " + displayId,
            customerId
          });

        } catch (error) {

          const reason =
            error instanceof Error &&
            /^[A-Z0-9_]{3,100}$/.test(error.message)
              ? error.message
              : "CUSTOMER_SAVE_CONFIRMATION_REQUIRED";

          const uncertain =
            /RECONCILIATION|CONFIRMATION|COMMIT|CONTEXT_CHANGED/.test(reason);

          showCloudPopup({
            kind: uncertain ? "warning" : "error",
            heading: uncertain
              ? "Save Confirmation Required"
              : "Customer Save Failed",
            message:
              reason +
              "\n\nYour entered details are preserved. " +
              (uncertain
                ? "Verify the existing registration before retrying."
                : "Review the reason before continuing.")
          });

        } finally {

          customerNumberingAttemptLockRef.current = false;
          setIsSaving(false);
        }


        // Cloud Create never enters legacy reservation,
        // wallet, USB or local Customer write operations.

        return;
      }

      if (isSaving) {

        return;

      }

      // FINORA_P1_732C_RETRY_ENTRY_GUARD
      // Once customer persistence is confirmed, do not issue
      // another number or create the same customer again.
      if (savedCustomerRetryLockRef.current !== null) {
        await finoraError(
          `Customer ${savedCustomerRetryLockRef.current} was already saved. ` +
          "Do NOT save again. Verify the Customer record before recovery.",
        );
        return;
      }



      if (!identityComplete) {

        const missingIdentityFields =
          [
            !customerName
              ? "Full Name"
              : "",

            !mobileNumber
              ? "Mobile Number"
              : "",
          ]
            .filter(Boolean)
            .join(", ");

        reportCustomerValidation(
          `Complete required Customer fields before saving: ${missingIdentityFields}.`,
        );

        return;

      }


      if (!/^[0-9]{10}$/.test(mobileNumber)) {
        reportCustomerValidation(
          "Step 1: Mobile Number must contain exactly 10 digits.",
        );
        return;
      }

      if (!addressComplete) {

        reportCustomerValidation(
          "Step 2: Current Address is required before saving the Customer.",
        );

        return;

      }


      // FINORA C5-G: Aadhaar is visibly starred in Step 2.
      // Optional address/KYC fields must not block Save.
      if (!aadhaarProvided) {
        reportCustomerValidation(
          "Step 2: Aadhaar Number is required before saving the Customer.",
        );
        return;
      }

      if (!nomineeAdded) {

        reportCustomerValidation(
          "Step 3: Enter Nominee Name or link an existing Customer Number, then select Relationship.",
        );

        return;

      }


      if (!nomineeRelationship) {

        reportCustomerValidation(
          "Select the Nominee Relationship before saving the Customer.",
        );

        return;

      }


      if (
        nomineePhoneNumber &&
        !/^[0-9]{10}$/.test(nomineePhoneNumber)
      ) {
        reportCustomerValidation(
          "Step 3: Nominee Phone Number must contain exactly 10 digits.",
        );
        return;
      }

      setCustomerValidationMessage(
        "Checking Customer authorization...",
      );
      setIsSaving(true);

      const processingId =
        startFinoraProcessing(
          isEditMode
            ? "Updating Customer..."
            : "Saving Customer...",
        );


      try {

        const monthlyIncome =
          toNumber(
            wizardData.monthlyIncome,
          );


        const numberOfFamilyMembers =
          toNumber(
            wizardData.numberOfFamilyMembers,
          );


        /* ==================================================
           EDIT MODE
        ================================================== */

        if (isEditMode) {

          if (!originalCustomerProfile) {

            console.error(
              "FINORA EDIT ERROR: Original customer profile not found.",
            );

            await finoraError(
              "The Customer profile could not be loaded for editing. Please reopen the Customer and try again.",
            );

            return;

          }


          const existingCustomer =
            originalCustomerProfile;


          const now =
            new Date().toISOString();


          const existingNominees =
            existingCustomer.nominee.nominees ?? [];


          const shouldUpdateNominee =
            Boolean(
              nomineeName ||
              nomineeCustomerId ||
              nomineePhoneNumber ||
              nomineeRelationship,
            );


          const updatedNominees =
            shouldUpdateNominee
              ? (
                  nomineeName ||
                  nomineeCustomerId
                    ? [

                        {

                          nomineeId:
                            nomineeCustomerId ||
                              (
                                existingNominees[0]?.nomineeId?.startsWith(
                                  "NOM-",
                                )
                                  ? existingNominees[0].nomineeId
                                  : `NOM-${Date.now()}`
                              ),

                          fullName:
                            nomineeName ||
                            existingNominees[0]?.fullName ||
                            "Unknown",

                          relation:
                            toNomineeRelation(
                              nomineeRelationship ||
                              existingNominees[0]?.relation,
                            ),

                          mobileNumber:
                            nomineePhoneNumber ||
                            existingNominees[0]?.mobileNumber ||
                            "",

                          alternateMobileNumber:
                            existingNominees[0]?.alternateMobileNumber,

                          aadhaarNumber:
                            existingNominees[0]?.aadhaarNumber,

                          panNumber:
                            existingNominees[0]?.panNumber,

                          dateOfBirth:
                            existingNominees[0]?.dateOfBirth,

                          occupation:
                            existingNominees[0]?.occupation,

                          address:
                            existingNominees[0]?.address,

                          photoUrl:
                            existingNominees[0]?.photoUrl,

                          signatureUrl:
                            existingNominees[0]?.signatureUrl,

                          sharePercentage:
                            existingNominees[0]?.sharePercentage ??
                            100,

                          isPrimary:
                            existingNominees[0]?.isPrimary ??
                            true,

                          isVerified:
                            existingNominees[0]?.isVerified ??
                            false,

                          remarks:
                            existingNominees[0]?.remarks,

                        },

                        ...existingNominees.slice(1),

                      ]
                    : existingNominees
                )
              : existingNominees;


          const updatedCustomer:
            CustomerProfile = {

            ...existingCustomer,


            photo:
              wizardData.photo !== undefined
                ? valueOrEmpty(
                    wizardData.photo,
                  )
                : existingCustomer.photo,


            identity: {

              ...existingCustomer.identity,

              updatedAt:
                now,

            },


            basic: {

              ...existingCustomer.basic,

              fullName:
                customerName ||
                existingCustomer.basic.fullName,

              mobileNumber:
                mobileNumber ||
                existingCustomer.basic.mobileNumber,

              displayName:
                customerName ||
                existingCustomer.basic.displayName,

              whatsappNumber:
                valueOrEmpty(
                  wizardData.whatsapp,
                ) ||
                existingCustomer.basic.whatsappNumber,

              email:
                valueOrEmpty(
                  wizardData.email,
                ) ||
                existingCustomer.basic.email,

              fatherName:
                valueOrEmpty(
                  wizardData.fatherOrSpouseName,
                ) ||
                existingCustomer.basic.fatherName,

              spouseName:
                valueOrEmpty(
                  wizardData.spouseName,
                ) ||
                existingCustomer.basic.spouseName,

              preferredLanguage:
                wizardData.preferredLanguage ??
                existingCustomer.basic.preferredLanguage,

              emergencyContactName:
                valueOrEmpty(
                  wizardData.emergencyContactName,
                ) ||
                existingCustomer.basic.emergencyContactName,

              emergencyContactNumber:
                valueOrEmpty(
                  wizardData.emergencyContactMobile,
                ) ||
                existingCustomer.basic.emergencyContactNumber,

            },


            personal: {

              ...existingCustomer.personal,

              dateOfBirth:
                valueOrEmpty(
                  wizardData.dateOfBirth,
                ) ||
                existingCustomer.personal.dateOfBirth,

              maritalStatus:
                wizardData.maritalStatus
                  ? toMaritalStatus(
                      wizardData.maritalStatus,
                    )
                  : existingCustomer.personal.maritalStatus,

              occupation:
                wizardData.occupation
                  ? toOccupation(
                      wizardData.occupation,
                    )
                  : existingCustomer.personal.occupation,

              occupationOther:
                toOccupation(
                  wizardData.occupation,
                ) === Occupation.OTHER
                  ? (
                      valueOrEmpty(
                        wizardData.occupation,
                      ) ||
                      existingCustomer.personal.occupationOther
                    )
                  : undefined,

              education:
                wizardData.education
                  ? toEducation(
                      wizardData.education,
                    )
                  : existingCustomer.personal.education,

              monthlyIncome:
                monthlyIncome ??
                existingCustomer.personal.monthlyIncome,

              workPlace:
                valueOrEmpty(
                  wizardData.workPlace,
                ) ||
                existingCustomer.personal.workPlace,

              experience:
                valueOrEmpty(
                  wizardData.experience,
                ) ||
                existingCustomer.personal.experience,

              numberOfFamilyMembers:
                numberOfFamilyMembers ??
                existingCustomer.personal.numberOfFamilyMembers,

            },


            address: {

              ...existingCustomer.address,

              currentAddress: {

                ...existingCustomer.address.currentAddress,

                street:
                  wizardData.currentAddress !== undefined
                    ? valueOrEmpty(
                        wizardData.currentAddress,
                      )
                    : existingCustomer.address.currentAddress.street,

                village:
                  wizardData.city !== undefined
                    ? valueOrEmpty(
                        wizardData.city,
                      )
                    : existingCustomer.address.currentAddress.village,

                city:
                  wizardData.city !== undefined
                    ? valueOrEmpty(
                        wizardData.city,
                      )
                    : existingCustomer.address.currentAddress.city,

                district:
                  wizardData.district !== undefined
                    ? valueOrEmpty(
                        wizardData.district,
                      )
                    : existingCustomer.address.currentAddress.district,

                state:
                  wizardData.state !== undefined
                    ? valueOrEmpty(
                        wizardData.state,
                      )
                    : existingCustomer.address.currentAddress.state,

                pinCode:
                  wizardData.pinCode !== undefined
                    ? valueOrEmpty(
                        wizardData.pinCode,
                      )
                    : existingCustomer.address.currentAddress.pinCode,

              },


              permanentAddress: {

                ...existingCustomer.address.permanentAddress,

                street:
                  wizardData.permanentAddress !== undefined
                    ? valueOrEmpty(
                        wizardData.permanentAddress,
                      )
                    : existingCustomer.address.permanentAddress.street,

                village:
                  wizardData.city !== undefined
                    ? valueOrEmpty(
                        wizardData.city,
                      )
                    : existingCustomer.address.permanentAddress.village,

                city:
                  wizardData.city !== undefined
                    ? valueOrEmpty(
                        wizardData.city,
                      )
                    : existingCustomer.address.permanentAddress.city,

                district:
                  wizardData.district !== undefined
                    ? valueOrEmpty(
                        wizardData.district,
                      )
                    : existingCustomer.address.permanentAddress.district,

                state:
                  wizardData.state !== undefined
                    ? valueOrEmpty(
                        wizardData.state,
                      )
                    : existingCustomer.address.permanentAddress.state,

                pinCode:
                  wizardData.pinCode !== undefined
                    ? valueOrEmpty(
                        wizardData.pinCode,
                      )
                    : existingCustomer.address.permanentAddress.pinCode,

              },


              isPermanentAddressSame:
                wizardData.currentAddress !== undefined ||
                wizardData.permanentAddress !== undefined
                  ? (
                      valueOrEmpty(
                        wizardData.currentAddress,
                      ) ===
                      valueOrEmpty(
                        wizardData.permanentAddress,
                      )
                    )
                  : existingCustomer.address.isPermanentAddressSame,

            },


            kyc: {

              ...existingCustomer.kyc,


              overallStatus:

                kycVerified

                  ? KYCStatus.VERIFIED

                  : KYCStatus.PENDING,
              ...(aadhaar
                ? {

                    aadhaar: {

                      ...(existingCustomer.kyc.aadhaar ?? {}),

                      documentNumber:
                        aadhaar,

                      status:
                        kycVerified
                          ? KYCStatus.VERIFIED
                          : KYCStatus.PENDING,

                    },

                  }
                : {}),

              ...(pan
                ? {

                    pan: {

                      ...(existingCustomer.kyc.pan ?? {}),

                      documentNumber:
                        pan,

                      status:
                        existingCustomer.kyc.pan?.status ??
                        KYCStatus.PENDING,

                    },

                  }
                : {}),

              ...(voterId
                ? {

                    voterId: {

                      ...(existingCustomer.kyc.voterId ?? {}),

                      documentNumber:
                        voterId,

                      status:
                        existingCustomer.kyc.voterId?.status ??
                        KYCStatus.PENDING,

                    },

                  }
                : {}),

              ...(drivingLicence
                ? {

                    drivingLicense: {

                      ...(existingCustomer.kyc.drivingLicense ?? {}),

                      documentNumber:
                        drivingLicence,

                      status:
                        existingCustomer.kyc.drivingLicense?.status ??
                        KYCStatus.PENDING,

                    },

                  }
                : {}),

            },


            nominee: {

              ...existingCustomer.nominee,

              nominees:
                updatedNominees,

            },

          };


          const result =
            await customerService.update(
              updatedCustomer,
            );


          if (!result.success) {

            console.error(
              "FINORA CUSTOMER UPDATE FAILED:",
              result.error,
            );

            await finoraError(
              result.error ??
                "Customer changes could not be saved. Please try again.",
            );

            return;

          }


          console.info(
            "FINORA CUSTOMER UPDATED:",
            updatedCustomer.identity.customerId,
          );


          await finoraSuccess(
            `Customer updated successfully. Customer ID: ${updatedCustomer.identity.customerId}`,
          );


          resetWizard();

          return;

        }


        /* ==================================================
           NEW CUSTOMER
        ================================================== */

        let activeBusinessId:
          string;

        let activeBranchId:
          string;

        let activeBusinessName =
          "";

        let notificationBusinessIdentity:
          FinoraServerSettingsIdentity | null =
            null;


        try {

          const businessContext =
            requireBusinessContext();


          const activeOwnerId =
            businessContext.ownerId?.trim() ??
            "";

          activeBusinessId =
            businessContext.businessId?.trim() ??
            "";

          activeBranchId =
            businessContext.branchId?.trim() ??
            "";


          if (!activeOwnerId) {
            throw new Error(
              "Active FINORA Owner ID is unavailable.",
            );
          }


          if (!activeBusinessId) {
            throw new Error(
              "Active FINORA Business ID is unavailable.",
            );
          }


          if (!activeBranchId) {
            throw new Error(
              "Active FINORA Branch ID is unavailable.",
            );
          }


          // C5-N: Use the authenticated Server Reception identity.
          // Never manufacture a legacy signed business profile.

          const serverIdentityResult =
            await loadFinoraServerSettingsIdentity({
              ownerId: activeOwnerId,
              businessId: activeBusinessId,
              branchId: activeBranchId,
            });

          if (!serverIdentityResult.success) {
            throw new Error(
              `Customer Save blocked: Server Business Identity verification failed (${serverIdentityResult.errorCode}).`,
            );
          }

          const verifiedIdentity = serverIdentityResult.data;

          if (
            verifiedIdentity.ownerId !== activeOwnerId ||
            verifiedIdentity.businessId !== activeBusinessId ||
            verifiedIdentity.branchId !== activeBranchId
          ) {
            throw new Error(
              "Customer Save blocked: Server Business Identity scope mismatch.",
            );
          }

          activeBusinessName =
            verifiedIdentity.businessName.trim();

          const activeBranchName =
            verifiedIdentity.branchName.trim();

          if (!activeBusinessName || !activeBranchName) {
            throw new Error(
              "Customer Save blocked: Server Business/Branch names unavailable.",
            );
          }

          notificationBusinessIdentity = verifiedIdentity;

        } catch (error) {

          console.error(
            "FINORA CUSTOMER SIGNED BUSINESS PROFILE FAILED:",
            error,
          );

          throw error instanceof Error
            ? error
            : new Error(
                "Customer Save blocked: Signed Business Profile could not be verified.",
              );

        }


        if (!notificationBusinessIdentity) {

          console.error(
            "FINORA CUSTOMER SIGNED BUSINESS PROFILE FAILED:",
            "Authoritative Business Identity snapshot could not be resolved.",
          );

          throw new Error(
            "Customer Save blocked: Authoritative Business Identity is unavailable.",
          );

        }


        const now =
          new Date().toISOString();


        /* ==================================================
           COMMERCIAL WRITE AUTHORIZATION

           CREATE_CUSTOMER must be authorized BEFORE the
           permanent Customer number is consumed.

           Historical numbering compatibility paths remain
           independent from this workflow-level guard.
        ================================================== */

        const commercialWriteDecision =
          await authorizeFinoraCommercialWrite(
            "CREATE_CUSTOMER",
          );


        if (!commercialWriteDecision.allowed) {

          console.warn(
            "FINORA CREATE CUSTOMER WRITE DENIED:",
            commercialWriteDecision.reason,
          );

          await finoraError(
            commercialWriteDecision.reason,
          );

          return;
        }


        // Subscription-only: no Customer Wallet preflight.

        // FINORA_P1_732E_CONCURRENT_CREATE_GUARD
        // Acquire synchronously BEFORE any numbering API/USB call.
        // Do not automatically release after an uncertain write.
        if (customerNumberingAttemptLockRef.current) {
          await finoraError(
            "Customer creation has already been attempted. " +
            "Verify its status before attempting another Save.",
          );
          return;
        }
        customerNumberingAttemptLockRef.current = true;

        // FINORA_P1_731O_CENTRAL_RESERVATION_WIRING
        // Migration OFF until all lifecycle and USB safety gates pass.
        const finoraCentralCustomerSaveReady = false;
        const finoraCentralLifecycleVerified = false;

        let finalCustomerId: string;

        if (finoraCentralCustomerSaveReady) {
          // Must reject BEFORE calling the reservation API.
          if (!finoraCentralLifecycleVerified) {
            throw new Error(
              "Central numbering is blocked pending USB atomicity and Customer/Wallet recovery.",
            );
          }

          const centralReservation =
            await prepareCentralCustomerReservation(
              {
                ownerId: notificationBusinessIdentity.ownerId,
                businessId: notificationBusinessIdentity.businessId,
                branchId: notificationBusinessIdentity.branchId,
              },
              getCustomerReservationRetryKey(),
            );

          if (!centralReservation.success) {
            throw new Error(centralReservation.errorCode);
          }

          finalCustomerId = centralReservation.data.customerId;
        } else {
          // Preserve existing behavior until verified migration.





          const reservationResult =
            await reserveNextCustomerNumber();

          if (!reservationResult.success || !reservationResult.data) {
            console.error(
              "FINORA CUSTOMER NUMBER RESERVATION FAILED:",
              reservationResult.error,
            );
            return;
          }

          finalCustomerId = reservationResult.data.customerId;
        }


        const documents = {

          folderName:
            `Customer Documents - ${finalCustomerId}`,

          documents:
            [],

          totalDocuments:
            0,

          updatedAt:
            now,

        };


        const timeline = {

          events: [

            {

              id:
                `TIMELINE-${Date.now()}`,

              type:
                CustomerTimelineEventType.CUSTOMER_CREATED,

              title:
                "Customer Created",

              description:
                "Customer profile created through FINORA Customer Wizard.",

              priority:
                CustomerTimelinePriority.MEDIUM,

              occurredAt:
                now,

              performedBy:
                "Girish",

              referenceId:
                finalCustomerId,

            },

          ],

          updatedAt:
            now,

        };


        const nominees =
          nomineeName ||
          nomineeCustomerId
            ? [

                {

                  nomineeId:
                    nomineeCustomerId ||
                    `NOM-${Date.now()}`,

                  fullName:
                    nomineeName ||
                    "Unknown",

                  relation:
                    toNomineeRelation(
                      nomineeRelationship,
                    ),

                  mobileNumber:
                    nomineePhoneNumber,

                  sharePercentage:
                    100,

                  isPrimary:
                    true,

                  isVerified:
                    false,

                },

              ]
            : [];


        const newCustomer:
          CustomerProfile = {

          photo:
            valueOrEmpty(
              wizardData.photo,
            ),


          identity: {

            id:
              Date.now(),

            customerId:
              finalCustomerId,

            branchId:
              activeBranchId,

            businessId:
              activeBusinessId,

            businessName:
              activeBusinessName,

            createdAt:
              now,

            updatedAt:
              now,

            createdBy:
              "Girish",

            isActive:
              true,

            isDeleted:
              false,

          },


          basic: {

            fullName:
              customerName ||
              "Unknown",

            mobileNumber:
              mobileNumber,

            displayName:
              customerName ||
              "Unknown",

            fatherName:
              valueOrEmpty(
                wizardData.fatherOrSpouseName,
              ),

            motherName:
              "",

            spouseName:
              valueOrEmpty(
                wizardData.spouseName,
              ),

            whatsappNumber:
              valueOrEmpty(
                wizardData.whatsapp,
              ) ||
              mobileNumber,

            email:
              valueOrEmpty(
                wizardData.email,
              ),

            preferredLanguage:
              wizardData.preferredLanguage ??
              "Telugu",

            emergencyContactName:
              valueOrEmpty(
                wizardData.emergencyContactName,
              ),

            emergencyContactNumber:
              valueOrEmpty(
                wizardData.emergencyContactMobile,
              ),

          },


          personal: {

            gender:
              toGender(
                undefined,
              ),

            dateOfBirth:
              valueOrEmpty(
                wizardData.dateOfBirth,
              ),

            maritalStatus:
              toMaritalStatus(
                wizardData.maritalStatus,
              ),

            education:
              toEducation(
                wizardData.education,
              ),

            occupation:
              toOccupation(
                wizardData.occupation,
              ),

            occupationOther:
              toOccupation(
                wizardData.occupation,
              ) === Occupation.OTHER
                ? valueOrEmpty(
                    wizardData.occupation,
                  ) || undefined
                : undefined,

            monthlyIncome:
              monthlyIncome,

            annualIncome:
              monthlyIncome !== undefined
                ? monthlyIncome * 12
                : undefined,

            workPlace:
              valueOrEmpty(
                wizardData.workPlace,
              ) ||
              undefined,

            experience:
              valueOrEmpty(
                wizardData.experience,
              ) ||
              undefined,

            numberOfFamilyMembers:
              numberOfFamilyMembers,

            isDifferentlyAbled:
              false,

          },


          address: {

            currentAddress: {

              street:
                valueOrEmpty(
                  wizardData.currentAddress,
                ),

              village:
                valueOrEmpty(
                  wizardData.city,
                ),

              city:
                valueOrEmpty(
                  wizardData.city,
                ),

              district:
                valueOrEmpty(
                  wizardData.district,
                ),

              state:
                valueOrEmpty(
                  wizardData.state,
                ),

              country:
                "India",

              pinCode:
                valueOrEmpty(
                  wizardData.pinCode,
                ),

            },


            permanentAddress: {

              street:
                valueOrEmpty(
                  wizardData.permanentAddress,
                ) ||
                valueOrEmpty(
                  wizardData.currentAddress,
                ),

              village:
                valueOrEmpty(
                  wizardData.city,
                ),

              city:
                valueOrEmpty(
                  wizardData.city,
                ),

              district:
                valueOrEmpty(
                  wizardData.district,
                ),

              state:
                valueOrEmpty(
                  wizardData.state,
                ),

              country:
                "India",

              pinCode:
                valueOrEmpty(
                  wizardData.pinCode,
                ),

            },


            isPermanentAddressSame:
              valueOrEmpty(
                wizardData.permanentAddress,
              ) ===
              valueOrEmpty(
                wizardData.currentAddress,
              ),

          },


          kyc: {

            ...(aadhaar
              ? {

                  aadhaar: {

                    documentNumber:
                      aadhaar,

                    status:
                      kycVerified
                      ? KYCStatus.VERIFIED
                      : KYCStatus.PENDING,

                  },

                }
              : {}),

            ...(pan
              ? {

                  pan: {

                    documentNumber:
                      pan,

                    status:
                      KYCStatus.PENDING,

                  },

                }
              : {}),

            ...(voterId
              ? {

                  voterId: {

                    documentNumber:
                      voterId,

                    status:
                      KYCStatus.PENDING,

                  },

                }
              : {}),

            ...(drivingLicence
              ? {

                  drivingLicense: {

                    documentNumber:
                      drivingLicence,

                    status:
                      KYCStatus.PENDING,

                  },

                }
              : {}),

            overallStatus:
              kycVerified
                ? KYCStatus.VERIFIED
                : KYCStatus.PENDING,

          },


          nominee: {

            nominees,

          },


          documents,


          internal: {

            status:
              CustomerStatus.ACTIVE,

            risk:
              CustomerRisk.LOW,

            tags:
              [],

            rating:
              5,

            branchId:
              activeBranchId,

            customerSince:
              now,

            totalLoans:
              0,

            activeLoans:
              0,

            closedLoans:
              0,

            totalCollections:
              0,

            outstandingAmount:
              0,

            isDeleted:
              false,

            isArchived:
              false,

          },


          timeline,


          statistics: {

            totalLoans:
              0,

            activeLoans:
              0,

            closedLoans:
              0,

            rejectedLoans:
              0,

            totalBorrowedAmount:
              0,

            totalInterestPaid:
              0,

            totalCollections:
              0,

            outstandingAmount:
              0,

            averagePaymentDelayDays:
              0,

            largestLoanAmount:
              0,

            smallestLoanAmount:
              0,

            lastLoanAmount:
              0,

            totalGoldWeight:
              0,

            estimatedGoldValue:
              0,

            totalDocuments:
              0,

            totalTimelineEvents:
              1,

            profileCompletion:
              100,

            customerScore:
              100,

          },

        };


        // FINORA_P1_732D_LOCK_BEFORE_PERSISTENCE
        // A USB write may succeed even when its response is lost.
        // Lock this mounted wizard before the persistence attempt.
        // An uncertain result requires reconciliation, not retry.
        savedCustomerRetryLockRef.current = finalCustomerId;

        // FINORA HF28-CH45-C56
        // Forward the existing authenticated business scope
        // to the USB persistence layer.
        const customerStorageScope = {
          ownerId:
            String(notificationBusinessIdentity.ownerId ?? "").trim(),
          businessId:
            String(notificationBusinessIdentity.businessId ?? "").trim(),
          branchId:
            String(notificationBusinessIdentity.branchId ?? "").trim(),
        };

        if (
          !customerStorageScope.ownerId ||
          !customerStorageScope.businessId ||
          !customerStorageScope.branchId
        ) {
          throw new Error(
            "FINORA_CUSTOMER_SAVE_SCOPE_MISSING: " +
            "Authenticated branch scope is required.",
          );
        }


        const result =
          await customerService.create(
            newCustomer,
            customerStorageScope,
          );


        if (!result.success) {

          console.error(
            "FINORA CUSTOMER CREATION FAILED:",
            result.error,
          );

          await finoraError(
            result.error ??
              "Customer could not be saved. Please try again.",
          );

          return;

        }


        // ==================================================
        // CUSTOMER CREATE WALLET CHARGE COMMIT
        //
        // Customer persistence succeeded first. Debit uses the
        // exact preflight quote and canonical Customer identity.
        // ==================================================

        // FINORA_P1_732C_CUSTOMER_PERSISTED
        // Retry lock was already established before USB write.
        // Keep it active through Wallet and Journal reconciliation.
        // FINORA_P1_731P_JOURNAL_TRANSITIONS
        // A saved customer must never be blindly created again.
        if (finoraCentralCustomerSaveReady) {
          const journalSaved = await advanceFinoraCustomerRetryJournal(
            {
              ownerId: notificationBusinessIdentity.ownerId,
              businessId: notificationBusinessIdentity.businessId,
              branchId: notificationBusinessIdentity.branchId,
            },
            {
              expectedStatus: "RESERVED",
              nextStatus: "CUSTOMER_SAVED",
              requestKey: getCustomerReservationRetryKey(),
            },
          );
          if (!journalSaved.success) {
            throw new Error(
              "Customer was saved, but USB Journal confirmation failed. Reconciliation required before retry.",
            );
          }
        }

        // Subscription-only: Customer persistence completed without Wallet debit.
        // Legacy CHARGED journal status retained for compatibility; no debit occurs.
        if (finoraCentralCustomerSaveReady) {
          const journalCharged = await advanceFinoraCustomerRetryJournal(
            {
              ownerId: notificationBusinessIdentity.ownerId,
              businessId: notificationBusinessIdentity.businessId,
              branchId: notificationBusinessIdentity.branchId,
            },
            {
              expectedStatus: "CUSTOMER_SAVED",
              nextStatus: "CHARGED",
              requestKey: getCustomerReservationRetryKey(),
            },
          );
          if (!journalCharged.success) {
            throw new Error(
              "Customer saved, but Journal completion is unconfirmed. Reconcile before retry; do not save again.",
            );
          }
        }

        console.info(
          "FINORA CUSTOMER CREATED:",
          finalCustomerId,
        );


        /* ==================================================
           CUSTOMER CREATED NOTIFICATION

           Customer persistence is already successful.
           Notification failure must never roll back or fake-fail
           the persisted Customer.
        ================================================== */

        if (result.data) {

            /* ==================================================
               PREPARE CUSTOMER ID CARD CAPTURE
            ================================================== */

            setCustomerCaptureProfile(
              result.data,
            );

            setPendingNotificationBusinessIdentity(
              notificationBusinessIdentity,
            );

          } else {

          console.error(
            "FINORA CUSTOMER CREATED NOTIFICATION GENERATION SKIPPED:",
            "Customer persistence returned no persisted Customer record.",
          );
        }





        setCustomerValidationMessage(null);

        await finoraSuccess(
          `Customer Created Successfully

Customer ID: ${finalCustomerId}`,
        );

        // Success popup is authoritative: continue only after OK.
        resetWizard();
        onBackToCustomersHub?.();

      } catch (error) {

        console.error(
          "FINORA CUSTOMER SAVE ERROR:",
          error,
        );

        setCustomerValidationMessage(
          error instanceof Error
            ? error.message
            : "Customer Save failed. Verify the Customer record before retrying.",
        );

        await finoraError(
          error instanceof Error
            ? error.message
            : "Customer could not be saved. Please try again.",
        );

      } finally {

        stopFinoraProcessing(
          processingId,
        );

        setIsSaving(false);

      }

    };


  /* ========================================================
     EDIT
  ======================================================== */

  const handleEdit = (): void => {
    if (authenticatedCloud && (
      isSaving ||
      cloudPopupLockRef.current ||
      customerNumberingAttemptLockRef.current ||
      savedCustomerRetryLockRef.current !== null
    )) return;

    if (authenticatedCloud && onEditDetails) {
      onEditDetails();
      return;
    }

    console.info(
      "PAISARULE REVIEW: Edit requested. Parent wizard navigation is required.",
    );

  };


  /* ========================================================
     CANCEL
  ======================================================== */

  const handleCancel = async (): Promise<void> => {

    if (isSaving || (
      authenticatedCloud && (
        cloudPopupLockRef.current ||
        customerNumberingAttemptLockRef.current ||
        savedCustomerRetryLockRef.current !== null
      )
    )) return;

    if (!authenticatedCloud) {
      resetWizard();
      return;
    }

    if (!onCloudCancel) return;

    setIsSaving(true);

    try {

      if (!(await onCloudCancel())) {

        showCloudPopup({
          kind: "warning",
          heading: "Cancellation Not Confirmed",
          message: "Your registration has been preserved. Please retry Cancel."
        });

        return;
      }

      onBackToCustomersHub?.();

    } catch {

      showCloudPopup({
        kind: "error",
        heading: "Cancellation Failed",
        message: "Cancellation unavailable. Please retry."
      });

    } finally {

      setIsSaving(false);
    }
  };


  /* ========================================================
     VIEW

     Step 5 already renders the four customer/nominee cards.
     Step 6 intentionally renders only the final review controls.

     RIGHT WORKSPACE:
       Validation Status
       Review Checklist
       Customer Review Actions
  ======================================================== */

  return (

    <StudioLayout

      showHeader={false}

      allowScroll={false}

    >

      <div
        style={
          workspaceStyle
        }
      >

        {/* =================================================
            4 — VALIDATION STATUS
        ================================================= */}

        <div>

          <ValidationStatus

            identityComplete={
              identityComplete
            }

            addressComplete={
              addressComplete
            }

            kycVerified={
              kycVerified
            }

            nomineeAdded={
              nomineeAdded
            }

          />

        </div>


        {/* =================================================
            5 — REVIEW CHECKLIST
        ================================================= */}

        <div>

          <ReviewChecklist

            items={
              checklistItems
            }

          />

        </div>


        {/* =================================================
            6 — CUSTOMER REVIEW ACTIONS
        ================================================= */}

        <div
          style={
            actionPanelStyle
          }
        >

          <div
            style={
              actionAreaStyle
            }
          >

            {!authenticatedCloud && customerValidationMessage && (
            <div
              role="alert"
              aria-live="assertive"
              style={{
                padding: "12px 14px",
                marginBottom: 12,
                borderRadius: 10,
                border: "1px solid var(--finora-theme-border-default, currentColor)",
                background: "var(--finora-theme-surface-muted, transparent)",
                color: "var(--finora-theme-text-primary, inherit)",
                fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                fontSize: 13,
                fontWeight: 600,
                lineHeight: 1.5,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  color: "var(--finora-theme-danger, #DC2626)",
                  marginRight: 8,
                  fontWeight: 700,
                }}
              >
                *
              </span>
              {customerValidationMessage}
            </div>
          )}
          <ReviewActions saveDisabled={
            authenticatedCloud &&
            (
              !cloudSaveApproved ||
              !onCloudSave ||
              cloudPopupVisible ||
              savedCustomerRetryLockRef.current !== null
            )
          } onSave={
                handleSave
              }
              isSaving={isSaving}

              onEdit={
                handleEdit
              }

              onCancel={
                handleCancel
              }            />

          </div>

        </div>

      </div>

      {/* ==================================================
          OFFSCREEN CUSTOMER ID CARD CAPTURE
      ================================================== */}

      {customerCaptureProfile &&
      pendingNotificationBusinessIdentity
        ? captureCustomerIdCardNode(
            customerCaptureProfile,
            {
              companyName:
                pendingNotificationBusinessIdentity.businessName,

              branchName:
                pendingNotificationBusinessIdentity.branchName,
            },
          )
        : null}

      {authenticatedCloud && cloudSavePopup &&
        createPortal(
          <>
            <style>{dialogAnimationCss + `
              .paisarule-customer-save-dialog::backdrop {
                background: var(--finora-theme-overlay-backdrop, rgba(15,23,42,.64));
                backdrop-filter: blur(5px);
              }
              @keyframes paisarule-customer-save-spin {
                to { transform: rotate(360deg); }
              }
              .paisarule-customer-save-spinner {
                animation: paisarule-customer-save-spin .9s linear infinite;
              }
            `}</style>

            <dialog
              ref={cloudPopupDialogRef}
              className="paisarule-customer-save-dialog finora-dialog-card"
              style={{...cardStyle, margin: "auto"}}
              aria-modal="true"
              aria-labelledby="paisarule-save-heading"
              aria-describedby="paisarule-save-message"
              aria-busy={cloudSavePopup.kind === "processing"}
              onCancel={event => event.preventDefault()}
            >
              <div style={brandTitleStyle}>PAISARULE</div>
              <div style={titleDividerStyle} />

              <div
                style={createIconStyle(
                  cloudSavePopup.kind === "processing"
                    ? "confirm"
                    : cloudSavePopup.kind
                )}
                aria-hidden="true"
              >
                {cloudSavePopup.kind === "processing" ? (
                  <LoaderCircle
                    size={32}
                    className="paisarule-customer-save-spinner"
                  />
                ) : cloudSavePopup.kind === "success" ? (
                  <CheckCircle2 size={32} />
                ) : cloudSavePopup.kind === "warning" ? (
                  <TriangleAlert size={32} />
                ) : (
                  <XCircle size={32} />
                )}
              </div>

              <h2
                id="paisarule-save-heading"
                style={headingStyle}
              >
                {cloudSavePopup.heading}
              </h2>

              <p
                id="paisarule-save-message"
                style={messageStyle}
                role="status"
              >
                {cloudSavePopup.message}
              </p>

              {cloudSavePopup.kind !== "processing" && (
                <div style={actionRowStyle}>
                  <button
                    type="button"
                    autoFocus
                    className="finora-dialog-button"
                    style={createConfirmButtonStyle(
                      cloudSavePopup.kind
                    )}
                    onClick={closeCloudPopup}
                  >
                    OK
                  </button>
                </div>
              )}
            </dialog>
          </>,
          document.body
        )
      }

    </StudioLayout>

  );

}


/* ==========================================================
   END
========================================================== */
