/* ===========================================================
   FINORA ENTERPRISE OSâ„¢

   CUSTOMER WIZARD
   STEP 5 â€” NOMINEE STUDIOâ„¢

   Version     : 4.0
   Phase       : Phase 2
   Architecture: Enterprise
   Status      : Production

   RESPONSIBILITY:

   - Nominee workflow orchestration
   - Existing FINORA customer lookup
   - Nominee form state
   - Wizard data synchronization
   - Customer information presentation
   - Step 5 LEFT workspace presentation

   IMPORTANT:

   - Customer lookup goes through CustomerService.
   - Presentation components remain business-logic free.
   - No local breakpoint logic.
   - No window.innerWidth.
   - No media queries.
   - Responsive geometry comes from Responsive Engine.
   - Step 6 owns the RIGHT review workspace:
       Validation Status
       Review Checklist
       Customer Review Actions
   - Step 5 intentionally renders ONLY 3 cards:
       Nominee Information
       Nominee Preview
       Customer Summary
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useEffect,
  useState,
} from "react";


/* ===========================================================
   CUSTOMER SERVICE
=========================================================== */

import {
  customerService,
} from "../../../../services/customer/customerService";

import { getSession } from "../../../../store/authStore";

import {
  getPaisaruleVerifiedNumberingScope,
} from "../../../../services/business/businessContextService";

import {
  readCloudCustomers,
  isNativeCustomerPlatform,
  readNativeCustomerOwnerSession,
} from "../../../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import type {
  CustomerProfile,
} from "../../../../types/customers";


/* ===========================================================
   NOMINEE PRESENTATION
=========================================================== */

import NomineeForm, {
  type NomineeFormData,
} from "../../nominee/NomineeForm";


import NomineePreviewCard
  from "../../nominee/NomineePreviewCard";


/* ===========================================================
   REVIEW PRESENTATION
=========================================================== */

import CustomerSummary
  from "../../review/CustomerSummary";


/* ===========================================================
   WIZARD TYPES
=========================================================== */

import type {
  CustomerWizardData,
} from "../CustomerWizard";


/* ===========================================================
   RESPONSIVE ENGINE
=========================================================== */

import {
  useResponsive,
} from "../../../../utils/responsive";


import {
  getNomineeResponsiveTokens,
} from "../../../../utils/responsive/customers/nominee/nominee.tokens";


import {
  createStep5NomineeStyles,
} from "../../../../utils/responsive/customers/nominee/nominee.layout";


/* ===========================================================
   PROPS
=========================================================== */

interface Step5NomineeProps {

  authenticatedCloud?: boolean;

  nativeExpectedScope?: Parameters<typeof readCloudCustomers>[0];

  wizardData:
    CustomerWizardData;

  updateWizardData: (
    data:
      Partial<CustomerWizardData>,
  ) => void;

}


/* ===========================================================
   NOMINEE CUSTOMER NUMBER
=========================================================== */

function resolveNomineeCustomerNumber(
  value: string,
): string {

  const normalizedValue =
    value.trim();

  if (
    !normalizedValue ||
    normalizedValue.startsWith("NOM-")
  ) {
    return "";
  }

  const match =
    normalizedValue.match(
      /(\d{6})$/,
    );

  return match?.[1] ?? "";
}

/* ===========================================================
   COMPONENT
=========================================================== */

export default function Step5Nominee({

  wizardData,

  updateWizardData,

  authenticatedCloud = false,
  nativeExpectedScope,

}: Step5NomineeProps) {


  /* =========================================================
     RESPONSIVE ENGINE
  ========================================================= */

  const {
    tokens,
  } =
    useResponsive();


  const nativeNomineePlatform = isNativeCustomerPlatform();

  const useCloudNomineeLookup =
    nativeNomineePlatform || authenticatedCloud;

  const nomineeTokens =
    getNomineeResponsiveTokens(
      tokens.meta.viewport,
    );


  const {
    containerStyle,
    leftStyle,
    nomineeFormStyle,
    nomineePreviewStyle,
    customerSummaryStyle,
  } =
    createStep5NomineeStyles(
      nomineeTokens,
    );


  /* =========================================================
     NOMINEE STATE
  ========================================================= */

  const [
    nominee,
    setNominee,
  ] = useState<NomineeFormData>(() => ({

    nomineeCustomerId:
      resolveNomineeCustomerNumber(
        wizardData.nomineeCustomerId ??
        "",
      ),

    nomineeName:
      wizardData.nomineeName ??
      "",

    relationship:
      wizardData.nomineeRelationship ??
      "",

    phoneNumber:
      wizardData.nomineePhoneNumber ??
      "",

  }));


  /* =========================================================
     LINKED CUSTOMER
  ========================================================= */

  const [
    linkedCustomerName,
    setLinkedCustomerName,
  ] = useState(
    () =>
      wizardData.nomineeName ??
      "",
  );


  const [
    isCustomerLinked,
    setIsCustomerLinked,
  ] = useState(false);


  const manualNomineeEntryActive =
    !isCustomerLinked &&
    !nominee.nomineeCustomerId.trim() &&
    Boolean(
      nominee.nomineeName.trim() ||
      nominee.phoneNumber.trim(),
    );


  /* =========================================================
     CUSTOMER LOOKUP
  ========================================================= */

  useEffect(() => {

    const customerNumber =
      nominee.nomineeCustomerId.trim();


    if (
      !/^\d{6}$/.test(
        customerNumber,
      )
    ) {

      setIsCustomerLinked(
        false,
      );

      return;
    }



    const cloudScope = nativeNomineePlatform
      ? nativeExpectedScope
      : useCloudNomineeLookup
        ? getPaisaruleVerifiedNumberingScope()
        : undefined;

    const session = useCloudNomineeLookup
      ? undefined
      : getSession();

    const activeBusinessId = String(
      useCloudNomineeLookup
        ? cloudScope?.businessId ?? ""
        : session?.businessId ?? ""
    ).trim();

    const activeBranchId = String(
      useCloudNomineeLookup
        ? cloudScope?.branchId ?? ""
        : session?.branchId ?? ""
    ).trim();

    if (
      !activeBusinessId ||
      !activeBranchId ||
      (useCloudNomineeLookup && !cloudScope)
    ) {
      setIsCustomerLinked(false);
      return;
    }

    const expectedCustomerId =
      "PAISA-CUS-" + customerNumber;

    let cancelled = false;


    async function findExistingCustomer():
      Promise<void> {

      try {

let candidates: CustomerProfile[];

        if (useCloudNomineeLookup) {

          if (!cloudScope) return;

          const scope = {
            ownerId: cloudScope.ownerId,
            businessId: cloudScope.businessId,
            branchId: cloudScope.branchId,
            binding: cloudScope.binding,
          };

          candidates = await readCloudCustomers<
            CustomerProfile
          >(scope, { id: expectedCustomerId });

          if (cancelled) return;

          const current = nativeNomineePlatform
            ? await readNativeCustomerOwnerSession()
            : getPaisaruleVerifiedNumberingScope();

          if (cancelled) return;

          if (
            !current ||
            current.ownerId !== scope.ownerId ||
            current.businessId !== scope.businessId ||
            current.branchId !== scope.branchId ||
            current.binding !== scope.binding
          ) {
            setIsCustomerLinked(false);
            return;
          }

          if (candidates.length !== 1) {
            setIsCustomerLinked(false);
            return;
          }

        } else {

          const result = await customerService.getAll();

          if (cancelled) return;

          if (!result.success || !result.data) {
            setIsCustomerLinked(false);
            return;
          }

          candidates = result.data;
        }

        const customer = candidates.find(
            (candidate) => {

              const identity =
                candidate.identity;

              if (
                identity.businessId !==
                  activeBusinessId ||
                identity.branchId !==
                  activeBranchId ||
                !identity.isActive ||
                identity.isDeleted
              ) {

                return false;
              }


              if (
                useCloudNomineeLookup &&
                identity.customerId !== expectedCustomerId
              ) {
                return false;
              }

              const candidateNumber =
                resolveNomineeCustomerNumber(
                  identity.customerId,
                );


              return (
                candidateNumber ===
                customerNumber
              );
            },
          );


        if (
          cancelled ||
          !customer
        ) {

          setIsCustomerLinked(
            false,
          );

          return;
        }


        const fullCustomerId =
          customer.identity.customerId;


        // ------------------------------------------------------
        // Customer cannot nominate their own profile.
        // ------------------------------------------------------

        if (
          wizardData.customerId &&
          fullCustomerId ===
            wizardData.customerId
        ) {

          setIsCustomerLinked(
            false,
          );

          updateWizardData({
            nomineeCustomerId:
              "",
          });

          return;
        }


        const customerName =
          customer.basic.fullName ||
          "";

        const customerPhone =
          customer.basic.mobileNumber ||
          "";


        setLinkedCustomerName(
          customerName,
        );


        setIsCustomerLinked(
          true,
        );


        setNominee(
          (previous) => ({

            ...previous,

            nomineeCustomerId:
              customerNumber,

            nomineeName:
              customerName,

            phoneNumber:
              customerPhone,

          }),
        );


        // ------------------------------------------------------
        // UI keeps only the six-digit Customer Number.
        // Wizard data keeps the authoritative full FINORA ID.
        // ------------------------------------------------------

        updateWizardData({

          nomineeCustomerId:
            fullCustomerId,

          nomineeName:
            customerName,

          nomineePhoneNumber:
            customerPhone,

        });

      } catch (error) {

        if (cancelled) {
          return;
        }


        console.error(
          "PAISARULE NOMINEE CUSTOMER LOOKUP ERROR:",
          error,
        );


        setIsCustomerLinked(
          false,
        );

      }

    }


    void findExistingCustomer();


    return () => {

      cancelled =
        true;

    };

  }, [
    nominee.nomineeCustomerId,
    wizardData.customerId,
    useCloudNomineeLookup,
    nativeNomineePlatform,
    nativeExpectedScope?.ownerId,
    nativeExpectedScope?.businessId,
    nativeExpectedScope?.branchId,
    nativeExpectedScope?.binding,
  ]);


  /* =========================================================
     FIELD CHANGE
  ========================================================= */

  const handleChange = (

    field:
      keyof NomineeFormData,

    value:
      string,

  ): void => {

    setNominee(
      (previous) => ({

        ...previous,

        [field]:
          value,

      }),
    );


    if (
      field ===
      "nomineeCustomerId"
    ) {

      setIsCustomerLinked(
        false,
      );

      setNominee(
        (previous) => ({

          ...previous,

          relationship: "",

          ...(useCloudNomineeLookup
            ? { nomineeName: "", phoneNumber: "" }
            : {}),

        }),
      );


      updateWizardData({

        nomineeCustomerId:
          "",

        nomineeRelationship: "",

        ...(useCloudNomineeLookup
          ? {
              nomineeName: "",
              nomineePhoneNumber: "",
            }
          : {}),

      });

      return;

    }


    if (
      field ===
      "nomineeName"
    ) {

      setNominee(
        (previous) => ({

          ...previous,

          nomineeCustomerId:
            "",

          nomineeName:
            value,


}),
      );


      updateWizardData({

        nomineeCustomerId:
          "",

        nomineeName:
          value,



});


      setLinkedCustomerName(
        value,
      );


      setIsCustomerLinked(
        false,
      );


      return;

    }


    if (
      field ===
      "phoneNumber"
    ) {

      // FINORA: Nominee phone accepts only 0-9, maximum 10 digits.
      const normalizedPhone = value.replace(/\D/g, "").slice(0, 10);


      setNominee(
        (previous) => ({

          ...previous,

          nomineeCustomerId:
            "",

          phoneNumber: normalizedPhone,


}),
      );


      updateWizardData({

        nomineeCustomerId:
          "",

        nomineePhoneNumber: normalizedPhone,



});


      setIsCustomerLinked(
        false,
      );

      return;

    }


    if (
      field ===
      "relationship"
    ) {

      updateWizardData({

        nomineeRelationship:
          value,

      });

    }

  };


  /* =========================================================
     UI

     STEP 5 = LEFT 3 CARDS ONLY

       1. Nominee Information
       2. Nominee Preview
       3. Customer Summary

     STEP 6 = RIGHT 3 CARDS

       4. Validation Status
       5. Review Checklist
       6. Customer Review Actions
  ========================================================= */

  return (

    <div
      style={
        containerStyle
      }
    >

      <div
        style={
          leftStyle
        }
      >

        {/* =================================================
            1 â€” NOMINEE INFORMATION
        ================================================= */}

        <div
          style={
            nomineeFormStyle
          }
        >

          <NomineeForm

            value={
              nominee
            }

            onChange={
              handleChange
            }

            isCustomerLinked={
              isCustomerLinked
            }

            customerNumberLocked={
              manualNomineeEntryActive
            }

          />

        </div>


        {/* =================================================
            2 â€” NOMINEE PREVIEW
        ================================================= */}

        <div
          style={
            nomineePreviewStyle
          }
        >

          <NomineePreviewCard

            value={{

              customerName:
                wizardData.fullName,

              nomineeCustomerId:
                nominee.nomineeCustomerId,

              nomineeName:
                nominee.nomineeName,

              relationship:
                nominee.relationship,

              phoneNumber:
                nominee.phoneNumber,

            }}

            isCustomerLinked={
              isCustomerLinked
            }/>

        </div>


        {/* =================================================
            3 â€” CUSTOMER SUMMARY
        ================================================= */}

        <div
          style={
            customerSummaryStyle
          }
        >

          <CustomerSummary

            customerId={
              wizardData.customerId ||
              "AUTO-GENERATED"
            }

            customerName={
              wizardData.fullName ||
              "--"
            }

            phoneNumber={
              wizardData.mobileNumber ||
              "--"
            }

            kycVerified={
              Boolean(
                wizardData.aadhaar?.trim() &&
                (
                  nominee.nomineeCustomerId.trim() ||
                  nominee.nomineeName.trim()
                )
              )
            }

          />

        </div>

      </div>

    </div>

  );

}


/* ===========================================================
   END
=========================================================== */
