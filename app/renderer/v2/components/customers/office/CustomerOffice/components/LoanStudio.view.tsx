// ============================================================
// FINORA ENTERPRISE OS™
// LOAN STUDIO™
// PRESENTATION VIEW
//
// RESPONSIBILITY:
// - Render Loan Studio UI only.
// - Consume state/business view-model from useLoanStudio.
// - Consume the active FINORA Theme Engine theme.
// - Resolve shared presentation styles from Responsive Engine + Theme.
// - Step 1 geometry is resolved by step1Details Responsive Engine.
// - Step 5 geometry is resolved by Loan Studio Responsive Engine.
// - Step 6 geometry is resolved by Loan Studio Responsive Engine.
// - No business calculations.
// - No storage/service access.
// - No inline responsive logic.
// ============================================================

import {
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

import { formatIndianDate } from "./LoanStudio.helpers";

import { useResponsive } from "../../../../../utils/responsive";

import { useTheme } from "../../../../../themes/provider/ThemeProvider";

import { createLoanStudioStyles } from "./LoanStudio.styles";

import {
  createLoanStudioStep2Layout,
  createLoanStudioStep5Layout,
  createLoanStudioStep6Layout,
} from "./LoanStudio.layout";

/* ============================================================
   STEP 1 RESPONSIVE ENGINE
============================================================ */

import { getStep1DetailsTokens } from "../../../../../utils/responsive/step1Details/step1Details.tokens";

import {
  createStep1DetailsWorkspaceStyle,
  createStep1DetailsTopStyle,
  createStep1DetailsCustomerStyle,
  createStep1DetailsOverviewStyle,
  createStep1DetailsMainStyle,
  createStep1DetailsFormStyle,
  createStep1DetailsPreviewStyle,
} from "../../../../../utils/responsive/step1Details/step1Details.layout";

/* ============================================================
   LOAN MODULES
============================================================ */

import LoanCustomerCard from "../../../../loans/details/LoanCustomerCard";

import LoanPreviewCard from "../../../../loans/details/LoanPreviewCard";

import LoanForm from "../../../../loans/details/LoanForm";

import LoanStatistics from "../../../../loans/details/LoanStatistics";

import DocumentsStudio from "../../../../loans/documents/DocumentsStudio";

import GuarantorHeader from "../../../../loans/guarantor/GuarantorHeader";

import GuarantorForm from "../../../../loans/guarantor/GuarantorForm";

import GuarantorVerification from "../../../../loans/guarantor/GuarantorVerification";

import GuarantorPreviewCard from "../../../../loans/guarantor/GuarantorPreviewCard";

import RepaymentSummary from "../../../../loans/repayment/RepaymentSummary";

import RepaymentPreviewCard from "../../../../loans/repayment/RepaymentPreviewCard";

import LoanScheduleTable from "../../../../loans/schedule/LoanScheduleTable";

import DisbursementHeader from "../../../../loans/disbursement/DisbursementHeader";

import DisbursementForm from "../../../../loans/disbursement/DisbursementForm";

import PaymentModeCard from "../../../../loans/disbursement/PaymentModeCard";

import DisbursementReceipt from "../../../../loans/disbursement/DisbursementReceipt";

import DisbursementPreviewCard from "../../../../loans/disbursement/DisbursementPreviewCard";

import ReviewHeader from "../../../../loans/review/ReviewHeader";

import ValidationChecklist from "../../../../loans/review/ValidationChecklist";

import ApprovalActions from "../../../../loans/review/ApprovalActions";

import {
  finoraSuccess,
  finoraWarning,
} from "../../../../common/dialog/finoraDialog.service";

import ReviewPreviewCard from "../../../../loans/review/ReviewPreviewCard";

import { useLoanStudio } from "./useLoanStudio";

type LoanStudioViewModel = ReturnType<typeof useLoanStudio>;

/* ============================================================
   WIZARD STEPS
============================================================ */

const STEP_ITEMS = [
  {
    title: "Details",
    subtitle: "Basic Information",
  },

  {
    title: "Repayment",
    subtitle: "Repayment Setup",
  },

  {
    title: "Documents",
    subtitle: "Upload & Verify",
  },

  {
    title: "Guarantor",
    subtitle: "Guarantor Details",
  },

  {
    title: "Review",
    subtitle: "Review & Approve",
  },

  {
    title: "Disbursement",
    subtitle: "Disburse Loan",
  },
] as const;

/* ============================================================
   HELPERS
============================================================ */


function getDisbursementAmount(value: number): number {
  return Math.max(
    0,

    Number.isFinite(value) ? value : 0,
  );
}

/* ============================================================
   VIEW
============================================================ */

export default function LoanStudioView(props: LoanStudioViewModel) {
  /* ==========================================================
     FINORA RESPONSIVE ENGINE
  ========================================================== */

  const { tokens } = useResponsive();

  const isMobile = tokens.meta.viewport === "mobile";

  const [mobileStepMenuOpen, setMobileStepMenuOpen] = useState(false);

  /* ==========================================================
     FINORA THEME ENGINE
  ========================================================== */

  const { theme } = useTheme();

  /* ==========================================================
     STEP 2 RESPONSIVE LAYOUT
  ========================================================== */

  const step2Layout = createLoanStudioStep2Layout(tokens);

  const {
    step2WorkspaceStyle,
    step2GridStyle,
    step2LeftColumnStyle,
    step2SummaryWrapperStyle,
    step2PreviewDraftStackStyle,
    step2PreviewWrapperStyle,
    step2ScheduleWrapperStyle,
  } = step2Layout;

  /* ==========================================================
     STEP 5 RESPONSIVE LAYOUT
  ========================================================== */

  const step5Layout = createLoanStudioStep5Layout(tokens);

  const {
    step5WorkspaceStyle,
    step5BottomStyle,
    step5ChecklistColumnStyle,
    step5PreviewColumnStyle,
  } = step5Layout;

  /* ==========================================================
     STEP 6 RESPONSIVE LAYOUT
  ========================================================== */

  const step6Layout = createLoanStudioStep6Layout(tokens);

  const {
    step6WorkspaceStyle,
    step6BottomStyle,
    step6FormStyle,
    step6DisbursementWrapperStyle,
    step6PaymentModeWrapperStyle,
    step6ApprovalActionsWrapperStyle,
    step6PreviewColumnStyle,
    step6ReceiptWrapperStyle,
    step6PreviewCardWrapperStyle,
  } = step6Layout;

  /* ==========================================================
     SHARED LOAN STUDIO PRESENTATION STYLES
  ========================================================== */

  const {
    shellStyle,
    contentStyle,
    footerStyle,
    stepListStyle,
    stepItemStyle,
    activeStepNumberStyle,
    activeStepTitleStyle,
    completedStepNumberStyle,
    completedStepTitleStyle,
    pendingStepNumberStyle,
    pendingStepTitleStyle,
    stepSubtitleStyle,
    stepTextStyle,
    navigationStyle,
    navigationButtonStyle,
    disabledNavigationButtonStyle,
    primaryNavigationButtonStyle,
    step6FormStyle: baseStep6FormStyle,
  } = createLoanStudioStyles(tokens, theme);

  /*
   * Step 6 uses CSS Grid Areas.
   *
   * The outer responsive grid must receive each card as a direct
   * grid participant. Therefore the legacy form/preview wrappers
   * are converted to display: contents by the responsive layout.
   *
   * Keep the shared style available, but let the responsive engine
   * own the actual Step 6 geometry.
   */
  const resolvedStep6FormStyle = {
    ...baseStep6FormStyle,
    ...step6FormStyle,
  };

  /* ==========================================================
     STEP 1 RESPONSIVE TOKENS
  ========================================================== */

  const step1DetailsTokens = getStep1DetailsTokens(tokens.meta.viewport);

  /* ==========================================================
     STEP 1 RESPONSIVE STYLES
  ========================================================== */

  const step1WorkspaceStyle =
    createStep1DetailsWorkspaceStyle(step1DetailsTokens);

  const step1TopStyle = createStep1DetailsTopStyle(step1DetailsTokens);

  const step1CustomerStyle =
    createStep1DetailsCustomerStyle(step1DetailsTokens);

  const step1OverviewStyle =
    createStep1DetailsOverviewStyle(step1DetailsTokens);

  const step1BottomStyle = createStep1DetailsMainStyle(step1DetailsTokens);

  const step1FormStyle = createStep1DetailsFormStyle(step1DetailsTokens);

  const step1PreviewStyle = createStep1DetailsPreviewStyle(step1DetailsTokens);

  /* ==========================================================
     BUSINESS / VIEW MODEL
  ========================================================== */

  const {
    cloudFinalRecoveryRequired,
    cloudFinalEditingLocked,
    isGoldLoan,
    customerName,
    selectedCustomer,
    setSelectedCustomer,
    selectedCustomerPhoto,
    documents,
    setDocuments,
    loanCustomerOptions,

    activeCustomerId,
    activeCustomerName,
    activeCustomerPhone,

    loanNumberPreview,

    step,
    setStep,

    loanAmount,
    setLoanAmount,
    interest,
    setInterest,
    processingFee,
    setProcessingFee,
    advanceDeduction,
    setAdvanceDeduction,
    lateFee,
    setLateFee,

    emiCalculation,
    setEMICalculation,


    firstInstallmentDate,
    setFirstInstallmentDate,
    repaymentType,
    setRepaymentType,
    duration,
    setDuration,
    durationType,
    setDurationType,

    purpose,
    setPurpose,
    remarks,
    setRemarks,

    guarantorName,
    setGuarantorName,
    guarantorPhone,
    setGuarantorPhone,
    guarantorOccupation,
    setGuarantorOccupation,
    guarantorAddress,
    setGuarantorAddress,

    guarantorVerificationStatus,
    setGuarantorVerificationStatus,

    guarantorIdentityVerification,
    setGuarantorIdentityVerification,

    loanApproved,

    disbursementDate,
    paymentMode,
    setPaymentMode,
    transactionStatus,
    setTransactionStatus,
    disbursementReceiptNumber,

    loanStatistics,
    cloudStatisticsStatus,
    refreshLoanStatistics,

    principal,
    totalInstallments,
    loanDate,
    loanBusinessDate,
    handleLoanBusinessDateChange,
    cloudLoanDateMode,
    trustedLoanToday,
    maturityDate,
    schedule,
    totalInterest,
    totalPayable,
    installmentAmount,
    loanTypeLabel,
    netDisbursement,

    reviewData,

    handleSaveDraft,
    handleRejectLoan,
    handleApproveLoan,
    checkCloudFinalConfirmation,

    isLoanProcessing,
    resetLoanWorkspace,
  } = props;

  const safeDisbursementAmount = getDisbursementAmount(netDisbursement);

  const previousNavigationDisabled = step === 1 || (isGoldLoan && step === 2);

  const handleLoanFormFocusCapture = (
    event: ReactFocusEvent<HTMLElement>,
  ): void => {
    const target = event.target;

    if (
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
      )
    ) {
      return;
    }

    const compactViewport =
      window.matchMedia("(max-width: 768px)").matches ||
      window.matchMedia("(pointer: coarse)").matches;

    if (!compactViewport) {
      return;
    }

    const revealFocusedControl = (): void => {
      target.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
    };

    revealFocusedControl();

    window.requestAnimationFrame(revealFocusedControl);
    window.setTimeout(revealFocusedControl, 180);
    window.setTimeout(revealFocusedControl, 420);
  };

  const activeStepItem = STEP_ITEMS[step - 1] ?? STEP_ITEMS[0];

  /*
   * A newly rendered Loan Wizard step must start at the top.
   * This runs only after the authoritative step value changes,
   * so failed validation keeps the current scroll position.
   */
  const previousRenderedStepRef = useRef(step);

  useEffect(() => {
    if (previousRenderedStepRef.current === step) {
      return;
    }

    previousRenderedStepRef.current = step;

    const revealStepTop = (): void => {
      window.scrollTo({
        top: 0,
        left: 0,
        behavior: "auto",
      });

      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    revealStepTop();

    const frameId = window.requestAnimationFrame(revealStepTop);
    const timeoutId = window.setTimeout(revealStepTop, 120);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
    };
  }, [step]);

  const goldNavigationBusyRef = useRef(false);

  const [goldNavigationBusy, setGoldNavigationBusy] =
    useState(false);

  const goldCloudNavigation =
    isGoldLoan && cloudLoanDateMode;

  const goldNavigationMountedRef = useRef(false);

  useEffect(() => {
    goldNavigationMountedRef.current = true;

    return () => {
      goldNavigationMountedRef.current = false;
    };
  }, []);

  const handleStepSelection = async (
    current: number
  ): Promise<void> => {

    if (
      goldCloudNavigation &&
      (
        goldNavigationBusyRef.current ||
        !props.goldCloudPersistence.ready ||
        !props.goldRecoveryHydrated
      )
    ) {
      return;
    }

    if (cloudFinalEditingLocked) {
      return;
    }
    if (goldCloudNavigation) {
      if (
        !Number.isInteger(current) ||
        current < 2 ||
        current > 6 ||
        current > step + 1
      ) {
        void finoraWarning(
          "Please complete Gold Loan steps in sequence."
        );
        return;
      }

      if (current < step) {
        const confirmed =
          props.goldCloudPersistence.confirmed;

        if (
          !confirmed ||
          confirmed.blocked ||
          confirmed.busy ||
          current > confirmed.currentStep ||
          current !== step - 1
        ) {
          return;
        }

        // Previous changes UI position only.
        setStep(current);
        return;
      }

      if (current === step) {
        return;
      }
    }

    if (isGoldLoan && current === 1) {
      props.onGoldStepOneDetails?.();

      return;
    }

    /*
     * Backward navigation remains free.
     * Forward navigation must pass the same required gates
     * used by the primary Next button.
     */
    if (current <= step) {
      setStep(current);

      return;
    }

    if (
      (!isGoldLoan && step === 1) ||
      (goldCloudNavigation && step >= 2 && step < 6)
    ) {
      if (!activeCustomerId.trim()) {
        void finoraWarning("Please select a customer before continuing.");

        return;
      }

      const safeLoanAmount =
        Number(String(loanAmount).replace(/,/g, "").trim());

      if (
        !Number.isFinite(safeLoanAmount) ||
        safeLoanAmount <= 0
      ) {
        void finoraWarning("Please enter a valid Loan Amount.");

        return;
      }

      const safeInterest =
        Number(String(interest).trim());

      if (
        !Number.isFinite(safeInterest) ||
        safeInterest <= 0
      ) {
        void finoraWarning("Please enter a valid Interest percentage.");

        return;
      }

      const safeDuration =
        Number(String(duration).trim());

      if (
        !Number.isFinite(safeDuration) ||
        safeDuration <= 0
      ) {
        void finoraWarning("Please enter a valid Loan Duration.");

        return;
      }

      if (
        durationType !== "months" &&
        durationType !== "years"
      ) {
        void finoraWarning("Please select a valid Loan Duration unit.");

        return;
      }
    }


    if (goldCloudNavigation) {
      // PAISARULE T4R19-G2X-R1
      // Revalidate financial inputs before forward navigation.

      const principalValue = Number(
        String(loanAmount).replace(/,/g, "").trim()
      );

      const durationValue = Number(
        String(duration).trim()
      );

      const processingValue = Number(
        String(processingFee).trim()
      );

      const advanceValue = Number(
        String(advanceDeduction).trim()
      );

      const lateFeeValue = Number(
        String(lateFee).trim()
      );

      const confirmed =
        props.goldCloudPersistence.confirmed;

      if (
        !confirmed ||
        confirmed.blocked ||
        confirmed.busy ||
        confirmed.payload.customerId !== activeCustomerId
      ) {
        void finoraWarning(
          "Please recover the verified Gold Loan draft."
        );
        return;
      }

      if (
        !Number.isSafeInteger(principalValue) ||
        principalValue <= 0 ||
        !Number.isSafeInteger(durationValue) ||
        durationValue < 1 ||
        durationValue > 999
      ) {
        void finoraWarning(
          "Please enter a valid Loan Amount and Duration."
        );
        return;
      }

      if (
        !["fixed", "reducing", "interestOnly"]
          .includes(String(emiCalculation))
      ) {
        void finoraWarning(
          "Please select a valid EMI calculation method."
        );
        return;
      }

      const expectedRepayment =
        durationType === "months"
          ? "MONTHLY"
          : "YEARLY";

      if (
        String(repaymentType).toUpperCase() !==
          expectedRepayment
      ) {
        void finoraWarning(
          "Repayment Type must match Loan Duration."
        );
        return;
      }

      if (
        !Number.isFinite(processingValue) ||
        processingValue < 0 ||
        !Number.isSafeInteger(advanceValue) ||
        advanceValue < 0 ||
        !Number.isFinite(lateFeeValue) ||
        lateFeeValue < 0
      ) {
        void finoraWarning(
          "Please review Processing Fee, Advance Deduction and Late Fee."
        );
        return;
      }

      if (
        emiCalculation === "reducing" &&
        advanceValue !== 0
      ) {
        void finoraWarning(
          "Advance Deduction is not allowed for Reducing EMI."
        );
        return;
      }

      const expectedNet =
        principalValue -
        processingValue -
        advanceValue;

      if (
        !Number.isFinite(expectedNet) ||
        expectedNet <= 0 ||
        !Number.isFinite(netDisbursement) ||
        netDisbursement <= 0 ||
        Math.abs(netDisbursement - expectedNet) > 0.000001
      ) {
        void finoraWarning(
          "Please review Net Disbursement."
        );
        return;
      }
    }

    if (current > 4 && (step <= 4 || goldCloudNavigation)) {

      if (!guarantorName.trim()) {

        void finoraWarning(
          "Please enter Guarantor Name.",
        );

        return;
      }

      if (!/^[0-9]{10}$/.test(guarantorPhone.trim())) {

        void finoraWarning(
          "Please enter a valid 10-digit Guarantor Mobile Number.",
        );

        return;
      }
    }

    if (
      current > 4 &&
      guarantorVerificationStatus.trim().toLowerCase() !== "verified"
    ) {
      void finoraWarning(
        "Please complete Guarantor Verification before proceeding to Review.",
      );

      return;
    }

    if (goldCloudNavigation) {
      const confirmed = props.goldCloudPersistence.confirmed;

      if (
        !confirmed ||
        (
          confirmed.currentStep < step &&
          !(
            confirmed.currentStep === 1 &&
            step === 2 &&
            current === 3
          )
        )
      ) {
        void finoraWarning(
          "Please save the current Gold Loan draft before continuing."
        );
        return;
      }

      if (
        current !== 3 &&
        current !== 4 &&
        current !== 5 &&
        current !== 6
      ) {
        return;
      }

      goldNavigationBusyRef.current = true;
      setGoldNavigationBusy(true);

      try {
        const saved =
          await props.confirmGoldFinancialTransition(current);

        if (!goldNavigationMountedRef.current) {
          return;
        }

        if (!saved) {
          void finoraWarning(
            "Gold Loan draft save was not confirmed. Please recover the verified draft."
          );
          return;
        }

        setStep(current);
      } finally {
        goldNavigationBusyRef.current = false;

        if (goldNavigationMountedRef.current) {
          setGoldNavigationBusy(false);
        }
      }

      return;
    }

    setStep(current);
  };

  /* ==========================================================
     RENDER
  ========================================================== */

  return (
    <section style={shellStyle} onFocusCapture={handleLoanFormFocusCapture}>
      <div style={contentStyle}>
        {/* ====================================================
            STEP 1 — LOAN DETAILS
        ==================================================== */}

        {step === 1 && (
          <section style={step1WorkspaceStyle}>
            <div style={step1TopStyle}>
              <div style={step1CustomerStyle}>
                <LoanCustomerCard
                  customerName={activeCustomerName}
                  customerId={activeCustomerId}
                  phoneNumber={activeCustomerPhone}
                  photo={selectedCustomerPhoto}
                  customers={loanCustomerOptions}
                  onCustomerSelect={setSelectedCustomer}
                  onCustomerClear={() => setSelectedCustomer(undefined)}
                />
              </div>

              <div style={step1OverviewStyle}>
                {cloudStatisticsStatus === "NO_CUSTOMER" ? (
                  <LoanStatistics
                    singleColumn={isMobile}
                    totalLoans={0}
                    activeLoans={0}
                    totalDisbursed={0}
                  />
                ) : cloudStatisticsStatus === "READY" ? (
                  <LoanStatistics
                    singleColumn={isMobile}
                    totalLoans={loanStatistics.totalLoans}
                    activeLoans={loanStatistics.activeLoans}
                    totalDisbursed={loanStatistics.totalDisbursed}
                  />
                ) : (
                  <section
                    role="status"
                    aria-live="polite"
                  >
                    {cloudStatisticsStatus === "ERROR"
                        ? "Cloud Loan Statistics are unavailable."
                        : "Loading verified Loan Statistics..."}

                    {cloudStatisticsStatus === "ERROR" && (
                      <button
                        type="button"
                        style={navigationButtonStyle}
                        onClick={() => {
                          void refreshLoanStatistics();
                        }}
                      >
                        Retry
                      </button>
                    )}
                  </section>
                )}
              </div>
            </div>

            <div style={step1BottomStyle}>
              <div style={step1FormStyle}>
                <LoanForm
                  loanNumberPreview={loanNumberPreview}
                  loanAmount={loanAmount}
                  emiCalculation={emiCalculation}
                  interest={interest}
                  processingFee={processingFee}
                  advanceDeduction={advanceDeduction}
                  lateFee={lateFee}

                  loanDate={loanBusinessDate}
                  trustedServerDateRequired={cloudLoanDateMode}
                  trustedServerDate={trustedLoanToday}

                  onLoanDateChange={handleLoanBusinessDateChange}

                  collectionDate={firstInstallmentDate}
                  repaymentType={repaymentType}
                  duration={duration}
                  durationType={durationType}
                  purpose={purpose}
                  remarks={remarks}
                  onLoanAmountChange={setLoanAmount}
                  onEMICalculationChange={setEMICalculation}
                  onInterestChange={setInterest}
                  onProcessingFeeChange={setProcessingFee}
                  onAdvanceDeductionChange={setAdvanceDeduction}
                  onLateFeeChange={setLateFee}

                  onCollectionDateChange={setFirstInstallmentDate}
                  onRepaymentTypeChange={setRepaymentType}
                  onDurationChange={setDuration}
                  onDurationTypeChange={setDurationType}
                  onPurposeChange={setPurpose}
                  onRemarksChange={setRemarks}
                />
              </div>

              <div style={step1PreviewStyle}>
                <LoanPreviewCard
                  customerName={activeCustomerName}
                  loanAmount={Number(loanAmount || 0)}
                  loanType={loanTypeLabel}
                  loanStatus="--"
                  interest={Number(interest || 0)}
                  totalInterest={totalInterest}
                  totalPayable={totalPayable}
                  installmentAmount={installmentAmount}
                  loanDate={formatIndianDate(loanDate)}
                  maturityDate={formatIndianDate(maturityDate)}
                  processingFee={Number(processingFee || 0)}
                  advanceDeduction={Number(advanceDeduction || 0)}
                  netDisbursement={
                    Number(loanAmount || 0) -
                    Number(processingFee || 0) -
                    Number(advanceDeduction || 0)
                  }
                  lateFee={Number(lateFee || 0)}
                  repaymentType={
                    repaymentType ? repaymentType.toUpperCase() : "--"
                  }
                />
              </div>
            </div>
          </section>
        )}

        {/* ====================================================
            STEP 2 — REPAYMENT
        ==================================================== */}

        {step === 2 && (
          <section style={step2WorkspaceStyle}>
            {/* ==================================================
        GOLD LOAN — REPAYMENT TERMS

        Gold Step 1 already owns:
        - Customer
        - Gold valuation
        - Eligible amount
        - Requested amount
        - Sanctioned principal
        - Custody location

        Shared Step 2 owns:
        - EMI method
        - Interest
        - Fees
        - Advance deduction
        - Duration
        - Purpose / remarks

        Sanctioned principal remains read-only.
    ================================================== */}

            {isGoldLoan && (
              <LoanForm
                loanNumberPreview={loanNumberPreview}
                loanAmount={loanAmount}
                loanAmountReadOnly
                emiCalculation={emiCalculation}
                interest={interest}
                processingFee={processingFee}
                advanceDeduction={advanceDeduction}
                lateFee={lateFee}

                  loanDate={loanBusinessDate}
                  trustedServerDateRequired={cloudLoanDateMode}
                  trustedServerDate={trustedLoanToday}

                  onLoanDateChange={handleLoanBusinessDateChange}

                  collectionDate={firstInstallmentDate}
                repaymentType={repaymentType}
                duration={duration}
                durationType={durationType}
                purpose={purpose}
                remarks={remarks}
                onLoanAmountChange={setLoanAmount}
                onEMICalculationChange={setEMICalculation}
                onInterestChange={setInterest}
                onProcessingFeeChange={setProcessingFee}
                onAdvanceDeductionChange={setAdvanceDeduction}
                onLateFeeChange={setLateFee}

                  onCollectionDateChange={setFirstInstallmentDate}
                onRepaymentTypeChange={setRepaymentType}
                onDurationChange={setDuration}
                onDurationTypeChange={setDurationType}
                onPurposeChange={setPurpose}
                onRemarksChange={setRemarks}
              />
            )}

            {/* ==================================================
        REPAYMENT PREVIEW / SCHEDULE

        STANDARD:
        Terms were entered in Standard Step 1.

        GOLD:
        Terms are entered immediately above in Gold Step 2.
    ================================================== */}

            <div style={step2GridStyle}>
              <div style={step2LeftColumnStyle}>
                <div style={step2SummaryWrapperStyle}>
                  <RepaymentSummary
                    loanAmount={principal}
                    totalInterest={totalInterest}
                    installmentAmount={installmentAmount}
                    totalInstallments={totalInstallments}
                    totalRepayable={totalPayable}
                    repaymentMethod={emiCalculation}
                    repaymentFrequency={repaymentType.toLowerCase()}
                  />
                </div>

                <div style={step2PreviewDraftStackStyle}>
                  <div style={step2PreviewWrapperStyle}>
                    <RepaymentPreviewCard
                      frequency={
                        repaymentType ? repaymentType.toUpperCase() : "--"
                      }
                      repaymentMethod={emiCalculation}
                      installmentAmount={installmentAmount}
                      totalInstallments={totalInstallments}
                      totalRepayable={totalPayable}
                      firstInstallmentDate={
                        schedule.length
                          ? formatIndianDate(new Date(schedule[0].dueDate))
                          : "--"
                      }
                      lastInstallmentDate={
                        schedule.length
                          ? formatIndianDate(
                              new Date(schedule[schedule.length - 1].dueDate),
                            )
                          : "--"
                      }
                    />
                  </div>
                </div>
              </div>

              <div style={step2ScheduleWrapperStyle}>
                <LoanScheduleTable schedule={schedule} />
              </div>
            </div>
          </section>
        )}

        {/* ====================================================
            STEP 3 — DOCUMENTS
        ==================================================== */}

        {step === 3 && (
          <section style={step1WorkspaceStyle}>
            <DocumentsStudio
              customerName={
                activeCustomerName ||
                selectedCustomer?.customerName ||
                customerName ||
                "Customer"
              }
              customerPhoto={selectedCustomer?.photo}
              items={documents}
              onDocumentsChange={setDocuments}
            />
          </section>
        )}

        {/* ====================================================
            STEP 4 — GUARANTOR
        ==================================================== */}

        {step === 4 && (
          <section style={step1WorkspaceStyle}>
            <GuarantorHeader />

            <div style={step1BottomStyle}>
              <div style={step1FormStyle}>
                <GuarantorForm
                  guarantorName={guarantorName}
                  guarantorPhone={guarantorPhone}
                  occupation={guarantorOccupation}
                  address={guarantorAddress}
                  onGuarantorNameChange={setGuarantorName}
                  onGuarantorPhoneChange={setGuarantorPhone}
                  onOccupationChange={setGuarantorOccupation}
                  onAddressChange={setGuarantorAddress}
                />

                <GuarantorVerification
                  verificationStatus={guarantorVerificationStatus}
                  identityVerification={guarantorIdentityVerification}
                  onVerificationStatusChange={setGuarantorVerificationStatus}
                  onIdentityVerificationChange={
                    setGuarantorIdentityVerification
                  }
                />
              </div>

              <div style={step1PreviewStyle}>
                <GuarantorPreviewCard
                  guarantorName={guarantorName}
                  mobileNumber={guarantorPhone}
                  occupation={guarantorOccupation}
                  address={guarantorAddress}
                />
              </div>
            </div>
          </section>
        )}

        {/* ====================================================
            STEP 5 — REVIEW
        ==================================================== */}

        {step === 5 && (
          <section style={step5WorkspaceStyle}>
            <ReviewHeader />

            <div style={step5BottomStyle}>
              <div style={step5ChecklistColumnStyle}>
                <ValidationChecklist review={reviewData} />
              </div>

              <div style={step5PreviewColumnStyle}>
                <ReviewPreviewCard review={reviewData} />
              </div>
            </div>
          </section>
        )}

        {/* ====================================================
            STEP 6 — DISBURSEMENT

            MOBILE:
              1. Disbursement Mode
              2. Payment Mode
              3. Receipt
              4. Preview
              5. Approval Actions

            TABLET / LAPTOP / DESKTOP:
              Mode      | Receipt
              Payment   | Preview
              Approval Actions — full width

            IMPORTANT:
            Approval Actions are intentionally rendered LAST
            in the grid contract.
        ==================================================== */}

        {step === 6 && (
          <section style={step6WorkspaceStyle}>
            <DisbursementHeader />

            <div style={step6BottomStyle}>
              {/* =================================================
                  FORM GROUP

                  Responsive Engine converts this wrapper to
                  display: contents so each card participates
                  directly in the Step 6 grid.
              ================================================= */}

              <div style={resolvedStep6FormStyle}>
                {/* =================================================
                    1. DISBURSEMENT MODE
                ================================================= */}

                <div style={step6DisbursementWrapperStyle}>
                  <DisbursementForm
                    disbursementDate={disbursementDate}
                    netDisbursement={netDisbursement}
                  />
                </div>

                {/* =================================================
                    2. PAYMENT MODE
                ================================================= */}

                <div style={step6PaymentModeWrapperStyle}>
                  <PaymentModeCard
                    paymentMode={paymentMode}
                    transactionStatus={transactionStatus}
                    onPaymentModeChange={(value) => {
                      if (!cloudFinalEditingLocked) {
                        setPaymentMode(value);
                      }
                    }}
                    onTransactionStatusChange={(value) => {
                      if (!cloudFinalEditingLocked) {
                        setTransactionStatus(value);
                      }
                    }}
                  />
                </div>

                {/* =================================================
                    5. APPROVAL ACTIONS — FINAL
                ================================================= */}

                <div style={step6ApprovalActionsWrapperStyle}>

                  {cloudFinalEditingLocked &&
       !cloudFinalRecoveryRequired ? null : (

                  <ApprovalActions
        onSaveDraft={handleSaveDraft}
        onApproveLoan={
            cloudFinalRecoveryRequired
                ? checkCloudFinalConfirmation
                : handleApproveLoan
        }
        recoveryPending={cloudFinalRecoveryRequired}
        busy={isLoanProcessing}
                      canRejectLoan={
                        transactionStatus ===
                        "pending"
                      }
                      onRejectLoan={handleRejectLoan}
                  />
                  )}
                </div>
              </div>

              {/* =================================================
                  RECEIPT + PREVIEW GROUP

                  Responsive Engine converts this wrapper to
                  display: contents.
              ================================================= */}

              <div style={step6PreviewColumnStyle}>
                {/* =================================================
                    3. DISBURSEMENT RECEIPT
                ================================================= */}

                <div style={step6ReceiptWrapperStyle}>
                  <DisbursementReceipt
                    receiptNumber={disbursementReceiptNumber}
                    customerName={activeCustomerName || "--"}
                    amount={safeDisbursementAmount}
                    paymentMode={paymentMode}
                  />
                </div>

                {/* =================================================
                    4. DISBURSEMENT PREVIEW
                ================================================= */}

                <div style={step6PreviewCardWrapperStyle}>
                  <DisbursementPreviewCard
                    disbursementDate={
                      disbursementDate
                        ? formatIndianDate(
                            new Date(`${disbursementDate}T00:00:00`),
                          )
                        : "--"
                    }
                    amount={safeDisbursementAmount}
                    paymentMode={paymentMode}
                    transactionStatus={transactionStatus}
                  />
                </div>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* ========================================================
          WIZARD FOOTER
      ======================================================== */}


      <footer style={footerStyle}>
        {isMobile || tokens.meta.viewport === "tablet" ? (
          <div
            style={{
              position: "relative",
              width: "100%",
              minWidth: 0,
              zIndex: 20,
            }}
          >
            {!isMobile && mobileStepMenuOpen ? (<div
                role="menu"
                aria-label="Loan workflow steps"
                style={{
                  position:
                    isMobile
                      ? "static"
                      : "absolute",
                  left: isMobile ? undefined : 0,
                  right: isMobile ? undefined : 0,
                  bottom: isMobile ? undefined : "calc(100% + 6px)",
                  zIndex: 40,
                  width: isMobile ? "100%" : undefined,
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: "4px",
                  padding: "6px",
                  boxSizing: "border-box",
                  border:
                    "1px solid var(--finora-theme-border-default, rgba(148,163,184,0.18))",
                  borderRadius: "10px",
                  background:
                    "var(--finora-theme-background-surface, #111C2E)",
                  boxShadow:
                    "0 -10px 28px var(--finora-theme-overlay-shadow, rgba(0,0,0,0.24))",
                }}
              >
                {STEP_ITEMS.map((item, index) => {
                  const current = index + 1;
                  const active = current === step;
                  const completed = current < step;

                  return (
                    <button
                      key={item.title}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMobileStepMenuOpen(false);
                        handleStepSelection(current);
                      }}
                      style={{
                        ...stepItemStyle,
                        cursor: "pointer",
                        textAlign: "left",
                        minHeight: isMobile ? "44px" : "58px",
                        flexDirection:
                          tokens.meta.viewport === "tablet"
                            ? "column"
                            : undefined,
                        alignItems:
                          tokens.meta.viewport === "tablet"
                            ? "flex-start"
                            : undefined,
                        justifyContent:
                          tokens.meta.viewport === "tablet"
                            ? "center"
                            : undefined,
                        gap:
                          tokens.meta.viewport === "tablet"
                            ? "3px"
                            : undefined,
                        border:
                          "1px solid var(--finora-theme-border-default, rgba(148,163,184,0.18))",
                        background: active
                          ? "var(--finora-theme-brand-accent-soft, rgba(37,99,235,0.14))"
                          : "var(--finora-theme-background-surface-muted, #142238)",
                      }}
                    >
                      <span
                        style={
                          active
                            ? activeStepTitleStyle
                            : completed
                              ? completedStepTitleStyle
                              : pendingStepTitleStyle
                        }
                      >
                        {item.title}
                      </span>

                      {tokens.meta.viewport === "tablet" ? (
                        <span style={stepSubtitleStyle}>
                          {item.subtitle}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}

            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={mobileStepMenuOpen}
              onClick={() => {
                setMobileStepMenuOpen((current) => !current);
              }}
              style={{
                ...stepItemStyle,
                display: "none",
                cursor: "pointer",
                justifyContent: "space-between",
                textAlign: "left",
                border:
                  "1px solid var(--finora-theme-border-default, rgba(148,163,184,0.18))",
              }}
            >
              <span style={activeStepTitleStyle}>
                {activeStepItem.title}
              </span>

              <span
                aria-hidden="true"
                style={{
                  flexShrink: 0,
                  fontSize: "14px",
                  fontWeight: 800,
                  lineHeight: 1,
                }}
              >
                {mobileStepMenuOpen ? (
                  <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
                ) : (
                  <ChevronUp size={16} strokeWidth={2.5} aria-hidden="true" />
                )}
              </span>
            </button>
          </div>
        ) : (
          <div style={stepListStyle}>
          {STEP_ITEMS.map((item, index) => {
            const current = index + 1;

            const active = current === step;

            const completed = current < step;

            return (
              <div
                key={item.title}
                style={stepItemStyle}
                onClick={() => {
                  handleStepSelection(current);
                }}
              >
                <div
                  style={
                    active
                      ? activeStepNumberStyle
                      : completed
                        ? completedStepNumberStyle
                        : pendingStepNumberStyle
                  }
                >
                  {current}
                </div>

                <div style={stepTextStyle}>
                  <span
                    style={
                      active
                        ? activeStepTitleStyle
                        : completed
                          ? completedStepTitleStyle
                          : pendingStepTitleStyle
                    }
                  >
                    {item.title}
                  </span>

                  <span style={stepSubtitleStyle}>{item.subtitle}</span>
                </div>
              </div>
            );
          })}
          </div>
        )}

        <div style={navigationStyle}>
          <button
            type="button"
            disabled={previousNavigationDisabled || cloudFinalEditingLocked || goldNavigationBusy || (goldCloudNavigation && (step <= 2 || !props.goldCloudPersistence.ready || !props.goldRecoveryHydrated))}
            onClick={() => {
              if (previousNavigationDisabled || cloudFinalEditingLocked || goldNavigationBusy) {
                return;
              }

              setMobileStepMenuOpen(false);

              if (step > 1) {
                if (goldCloudNavigation) {
                  void handleStepSelection(step - 1);
                  return;
                }

                setStep(step - 1);
              }
            }}
            style={
              previousNavigationDisabled
                ? disabledNavigationButtonStyle
                : navigationButtonStyle
            }
          >
            <ArrowLeft size={16} strokeWidth={2.5} aria-hidden="true" /> Previous
          </button>

          <button
            type="button"
            style={primaryNavigationButtonStyle}
            disabled={cloudFinalEditingLocked || goldNavigationBusy}
            onClick={async () => {

              if (cloudFinalEditingLocked) {
                return;
              }
              setMobileStepMenuOpen(false);

              if (step < 6) {
                await handleStepSelection(step + 1);

                return;
              }

              if (goldCloudNavigation) {
                return;
              }

              if (!loanApproved) {
                void finoraWarning("Please Approve Loan before completing Disbursement");

                return;
              }

              await refreshLoanStatistics();

              void finoraSuccess("Loan Disbursement Workflow Completed Successfully");

              resetLoanWorkspace();
            }}
          >
            {step === 6 ? (
              "Finish Review"
            ) : (
              <>
                Next <ArrowRight size={16} strokeWidth={2.5} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      </footer>
    </section>
  );
}

/* ============================================================
   END
============================================================ */

