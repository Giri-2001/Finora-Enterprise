import { subscribePaisaruleBusinessFocusRefresh } from "../../../utils/paisaruleBusinessFocusRefresh";
import { notifyCommittedCollection } from "../../../storage/adapters/paisaruleCollectionRefresh.D521";
import { createVerifiedCollectionTransport } from "../../../storage/adapters/paisaruleCloudCollectionTransport.D521";
import { getPaisaruleVerifiedNumberingScope as getManualQuoteScope } from "../../../services/business/businessContextService";
import {
  saveCloudCollection,
  discoverCloudCollectionRecovery,
  resumeCloudCollectionRecovery,
  cancelCloudCollectionRecovery,
  acknowledgeCloudCollectionRecovery,
  getCloudCollectionRecoveryScopeKey,
  type CollectionRecoveryState,
} from "../../../storage/adapters/paisaruleCollectionSaveCoordinator.D521";
import { useRef as useCollectionSaveRef } from "react";
// ============================================================
// FINORA ENTERPRISE OS™
//
// COLLECTION STUDIO™
//
// PAYMENT DETAILS + COLLECTION ACTIONS
//
// RESPONSIBILITY
//
// - Display the session-locked Collection Business Date
// - Capture payment mode
// - Capture reference number
// - Capture remarks
// - Save the current collection
// - Apply approved discount / waiver to Loan settlement
// - Generate a unique receipt for every transaction
// - Save collection and open a printable receipt
// - Reset transaction-entry fields after successful save
//
// IMPORTANT
//
// - Controller remains the source of truth.
// - Persistence remains behind LoanService / CollectionService.
// - No direct repository access.
// - No localStorage access.
// - No financial calculation engine here.
// - Collection amount comes from Step 4 / controller.
// - Discount and manual principal remain editable in Step 4.
//
// SETTLEMENT CONTRACT
//
// Actual Payment:
//
//   reviewData.paymentAmount
//
// Discount:
//
//   reviewData.discountAmount
//
// Total Liability Reduction:
//
//   paymentAmount + discountAmount
//
// Example:
//
//   Current outstanding = ₹9,250
//   Customer pays       = ₹9,100
//   Discount            = ₹  150
//
//   Settlement reduction = ₹9,250
//   Final outstanding    = ₹0
//
// IMPORTANT:
//
// - Collection History records ₹9,100 as Collected.
// - ₹150 is a discount / waiver, NOT received cash.
// - LoanRepository receives discount separately.
// - EMI paidAmount receives actual payment only.
// - Discount never becomes fake EMI payment.
// - If payment + discount closes the Loan, repository finalizes
//   the remaining contractual EMI liability as Preclosed.
//
// RECEIPT RULE
//
// Every new collection gets:
//
// - Fresh receipt number
// - Fresh createdAt
// - Fresh updatedAt
//
// Previous receipt numbers are never reused.
//
// POST-SAVE RESET
//
// A successful collection starts a fresh transaction form.
//
// Reset:
//
// - paymentAmount
// - advanceAdjustment
// - discountAmount
// - selectedEmiNumbers
// - selectedEmiAmount
// - paymentReference
// - remarks
// - collectionNumber
// - receiptNumber
//
// Defaults:
//
// - receiptDate   = active Login Business Date
// - paymentMethod = cash
//
// CollectionEntry receives:
//
//   FINORA_COLLECTION_FORM_RESET
//
// and resets local presentation state:
//
// - mode -> EMI COLLECTION
// - EMI selection -> empty
// - dropdown -> closed
//
// Customer / Loan identity is NOT manually cleared here.
//
// VERSION : 2.6
// STATUS  : Production
// ============================================================

// ============================================================
// IMPORTS
// ============================================================


import {
  finoraError,
  finoraWarning,
} from "../../common/dialog/finoraDialog.service";

import { FinoraCalendar } from "../../common/calendar";

import {
  useEffect,
  useState,
} from "react";

import { WalletCards } from "lucide-react";

import { useCollectionController } from "../controller";

import {
  startFinoraProcessing,
  stopFinoraProcessing,
} from "../../common/feedback/finoraProcessing.service";


import {
  getBusinessContext,
} from "../../../services/business/businessContextService";



import { collectionPaymentDetailsStyles } from "./PaymentDetails.styles";

import { useResponsive } from "../../../utils/responsive";

import {
  createPaymentDetailsBodyStyle,
  createPaymentDetailsFieldStyle,
  createPaymentDetailsRemarksStyle,
  createPaymentDetailsTotalStyle,
  createPaymentDetailsActionsStyle,
  createPaymentDetailsInputStyle,
  createPaymentDetailsTextareaStyle,
  createPaymentDetailsButtonStyle,
} from "../../../utils/responsive/collections/collectionStudio.layout";

// ============================================================
// HELPERS
// ============================================================

function safeNumber(value: unknown): number {
  const parsed = Number(value ?? 0);

  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}


// ============================================================
// CURRENCY
// ============================================================

function formatCurrency(value: number): string {
  return `₹ ${safeNumber(value).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
}

function escapeReceiptHtml(
  value:
    unknown,
): string {

  return String(
    value ??
    "",
  )
    .replace(
      /&/g,
      "&amp;",
    )
    .replace(
      /</g,
      "&lt;",
    )
    .replace(
      />/g,
      "&gt;",
    )
    .replace(
      /"/g,
      "&quot;",
    )
    .replace(
      /'/g,
      "&#039;",
    );
}

// ============================================================
// COMPONENT
// ============================================================

export default function PaymentDetails({
  refreshReady,
  maturityRequired
}: {
  refreshReady: boolean;
  maturityRequired: boolean;
}) {
  const { reviewData, updateField } = useCollectionController();

  // ==========================================================
  // ERP BUSINESS DATE
  // ==========================================================



  // FINORA RESPONSIVE ENGINE
  // ==========================================================

  const { viewport, tokens } = useResponsive();

  const responsiveBodyStyle = {
    ...collectionPaymentDetailsStyles.body,
    ...createPaymentDetailsBodyStyle(tokens, viewport),
    display: "grid" as const,
    gridTemplateColumns:
      viewport === "mobile"
        ? "minmax(0, 1fr)"
        : viewport === "tablet"
          ? "repeat(3, minmax(0, 1fr))"
          : "repeat(4, minmax(0, 1fr))",
    gap: "10px",
    alignItems: "end",
  };

  const responsiveFieldStyle = {
    ...collectionPaymentDetailsStyles.field,
    ...createPaymentDetailsFieldStyle(viewport),
    gridColumn: "auto",
    gridRow: "auto",
    minWidth: 0,
  };

  const responsiveRemarksStyle = {
    ...collectionPaymentDetailsStyles.remarksField,
    ...createPaymentDetailsRemarksStyle(viewport),
    gridColumn: "auto",
    gridRow: "auto",
    minWidth: 0,
  };

  const responsiveTotalStyle = {
    ...collectionPaymentDetailsStyles.totalBar,
    ...createPaymentDetailsTotalStyle(viewport),
    gridColumn: "auto",
    gridRow: "auto",
    minWidth: 0,
    width: "100%",
  };

  const responsiveActionsStyle = {
    ...collectionPaymentDetailsStyles.actions,
    display: "contents" as const,
  };

  const responsiveInputStyle = {
    ...collectionPaymentDetailsStyles.input,

    ...createPaymentDetailsInputStyle(tokens, viewport),
  };

  const responsiveTextareaStyle = {
    ...collectionPaymentDetailsStyles.textarea,

    ...createPaymentDetailsTextareaStyle(tokens, viewport),
  };

  const responsiveSaveButtonStyle = {
    ...collectionPaymentDetailsStyles.receiptButton,
    ...createPaymentDetailsButtonStyle(tokens, viewport),
    gridColumn: "auto",
    gridRow: "auto",
    width: "100%",
    minWidth: 0,
  };

  // ==========================================================
  // SAVING STATE
  // ==========================================================

  const [saving, setSaving] = useState(false);

  // PAISARULE T154-R144
  // PostgreSQL remains the recovery authority.

  const [recoveryView,setRecoveryView]=useState<{
    scopeKey:string;
    result:CollectionRecoveryState;
  }|null>(null);

  const [recoveryBusy,setRecoveryBusy]=useState(false);

  const [recoveryError,setRecoveryError]=useState("");

  const recoveryActionLock=useCollectionSaveRef(false);

  const recoverySequence=useCollectionSaveRef(0);

  const recoveryMounted=useCollectionSaveRef(false);

  const recoveryConfirmation=useCollectionSaveRef<{
    scopeKey:string;
    collectionId:string;
    requestId?:string;
  }|null>(null);

  function currentRecoveryScope():string{

    try{

      return getCloudCollectionRecoveryScopeKey();

    }catch{

      return "";
    }
  }

  const visibleRecoveryScope=currentRecoveryScope();

  const visibleRecovery=
    recoveryView?.scopeKey===visibleRecoveryScope
      ? recoveryView.result
      : null;

  const recoveryBlocksSave=
    recoveryBusy ||
    visibleRecovery?.state!=="EMPTY";

  async function refreshDurableRecovery(
    preserveError=false
  ):Promise<void>{

    if(recoveryActionLock.current){

      return;
    }

    const sequence=++recoverySequence.current;

    const key=currentRecoveryScope();

    setRecoveryView(null);

    if(!preserveError){

      setRecoveryError("");
    }

    if(!key){

      setRecoveryBusy(false);

      setRecoveryError(
        "Verified Owner session is required."
      );

      return;
    }

    setRecoveryBusy(true);

    try{

      const result=
        await discoverCloudCollectionRecovery();

      if(
        !recoveryMounted.current ||
        sequence!==recoverySequence.current ||
        currentRecoveryScope()!==key
      ){

        return;
      }

      setRecoveryView({

        scopeKey:key,

        result
      });

    }catch(error){

      if(
        recoveryMounted.current &&
        sequence===recoverySequence.current &&
        currentRecoveryScope()===key
      ){

        setRecoveryError(
          error instanceof Error
            ? error.message
            : "Collection recovery is unavailable."
        );
      }

    }finally{

      if(
        recoveryMounted.current &&
        sequence===recoverySequence.current
      ){

        setRecoveryBusy(false);
      }
    }
  }

  useEffect(()=>{

    recoveryMounted.current=true;

    if(
      recoveryConfirmation.current &&
      recoveryConfirmation.current.scopeKey!==
        visibleRecoveryScope
    ){

      recoveryConfirmation.current=null;

      setSavedCollectionPopup(null);
    }

    void refreshDurableRecovery();

    const refreshOnFocus=()=>{

      if(!collectionSaveLock.current){

        void refreshDurableRecovery();
      }
    };

    const disposeBusinessFocus_refreshOnFocus = subscribePaisaruleBusinessFocusRefresh(refreshOnFocus);

    window.addEventListener(
      "online",
      refreshOnFocus
    );

    return ()=>{

      recoveryMounted.current=false;

      recoverySequence.current++;

      disposeBusinessFocus_refreshOnFocus();

      window.removeEventListener(
        "online",
        refreshOnFocus
      );
    };

  },[visibleRecoveryScope]);

  async function executeRecoveryAction(
    action:"RESUME"|"CANCEL"|"ACKNOWLEDGE"
  ):Promise<void>{

    if(
      recoveryActionLock.current ||
      collectionSaveLock.current ||
      recoveryBusy ||
      !recoveryView
    ){

      return;
    }

    const key=currentRecoveryScope();

    if(
      !key ||
      recoveryView.scopeKey!==key
    ){

      setRecoveryView(null);

      setRecoveryError(
        "Owner session changed. Refresh recovery."
      );

      return;
    }

    const previous=recoveryView.result;

    if(previous.state==="EMPTY"){

      return;
    }

    if(
      action==="ACKNOWLEDGE"
        ? previous.state!=="COMMITTED"
        : previous.state!=="PREPARED"
    ){

      return;
    }

    const description=
      action==="RESUME"
        ? "Complete the previously prepared collection of "+
          formatCurrency(previous.request.cashReceived)+
          "? Confirm this payment was actually received."
        : action==="CANCEL"
          ? "Cancel this pending collection? This does not refund any money received."
          : "Acknowledge this saved receipt?";

    if(!window.confirm(description)){

      return;
    }

    recoveryActionLock.current=true;

    recoverySequence.current++;

    setRecoveryBusy(true);

    setRecoveryError("");

    try{

      if(currentRecoveryScope()!==key){

        throw Error(
          "COLLECTION_SCOPE_CHANGED"
        );
      }

      if(action==="RESUME"){

        const result=
          await resumeCloudCollectionRecovery(
            previous.request.requestId,
            key
          );

        if(
          result.state!=="COMMITTED" ||
          result.request.requestId!==
            previous.request.requestId
        ){

          throw Error(
            "COLLECTION_RESUME_NOT_CONFIRMED"
          );
        }

        if(currentRecoveryScope()!==key){

          throw Error(
            "COLLECTION_SCOPE_CHANGED"
          );
        }

        if(recoveryMounted.current){

          setRecoveryView({
            scopeKey:key,
            result
          });
        }

        notifyCommittedCollection();

      }else if(action==="CANCEL"){

        await cancelCloudCollectionRecovery(
          previous.request.requestId,
          key
        );

        if(currentRecoveryScope()!==key){

          throw Error(
            "COLLECTION_SCOPE_CHANGED"
          );
        }

        if(recoveryMounted.current){

          setRecoveryView(null);
        }

      }else{

        if(previous.state!=="COMMITTED"){

          throw Error(
            "COMMITTED_RECEIPT_REQUIRED"
          );
        }

        await acknowledgeCloudCollectionRecovery(
          previous.request.requestId,
          String(previous.collection.id),
          key
        );

        if(currentRecoveryScope()!==key){

          throw Error(
            "COLLECTION_SCOPE_CHANGED"
          );
        }

        if(recoveryMounted.current){

          setRecoveryView(null);

          setSavedCollectionPopup(null);

          resetTransactionForm();
        }

        notifyCommittedCollection();
      }

    }catch(error){

      if(recoveryMounted.current){

        setRecoveryError(
          error instanceof Error
            ? error.message
            : "Recovery action could not be confirmed."
        );
      }

    }finally{

      recoveryActionLock.current=false;

      if(recoveryMounted.current){

        setRecoveryBusy(false);

        // Discovery only. Never automatically
        // retry a financial mutation.

        await refreshDurableRecovery(true);
      }
    }
  }

  async function acknowledgeSavedPopup():Promise<void>{

    if(
      recoveryActionLock.current ||
      collectionSaveLock.current ||
      !recoveryConfirmation.current
    ){

      return;
    }

    const confirmation=recoveryConfirmation.current;

    recoveryActionLock.current=true;

    recoverySequence.current++;

    setRecoveryBusy(true);

    try{

      if(
        currentRecoveryScope()!==
          confirmation.scopeKey
      ){

        throw Error(
          "COLLECTION_ACK_SCOPE_CHANGED"
        );
      }

      if(!confirmation.requestId){

        const result=
          await discoverCloudCollectionRecovery();

        if(
          currentRecoveryScope()!==
            confirmation.scopeKey
        ){

          throw Error(
            "COLLECTION_ACK_SCOPE_CHANGED"
          );
        }

        if(
          result.state!=="COMMITTED" ||
          result.collection.id!==
            confirmation.collectionId
        ){

          throw Error(
            "RECEIPT_ACK_RECONCILIATION_REQUIRED"
          );
        }

        // Retain the exact request identity in memory
        // for an explicit acknowledgement retry.
        // PostgreSQL remains the durable authority.

        confirmation.requestId=
          result.request.requestId;
      }

      await acknowledgeCloudCollectionRecovery(

        confirmation.requestId,

        confirmation.collectionId,

        confirmation.scopeKey
      );

      if(
        currentRecoveryScope()!==
          confirmation.scopeKey
      ){

        throw Error(
          "COLLECTION_ACK_SCOPE_CHANGED"
        );
      }

      recoveryConfirmation.current=null;

      if(recoveryMounted.current){

        setSavedCollectionPopup(null);

        setRecoveryView(null);

        resetTransactionForm();
      }

      notifyCommittedCollection();

    }catch(error){

      if(recoveryMounted.current){

        // Leave committed receipt recoverable.
        // Never send another collection Save.

        void finoraError(
          error instanceof Error
            ? error.message
            : "Receipt acknowledgement could not be confirmed."
        );
      }

    }finally{

      recoveryActionLock.current=false;

      if(recoveryMounted.current){

        setRecoveryBusy(false);

        await refreshDurableRecovery();
      }
    }
  }
  const [savedCollectionPopup, setSavedCollectionPopup] = useState<{
    amount: number;
    penalty: number;
    discount: number;
    customer: string;
    number: string;
    paymentMode: string;
    closed: boolean;
    nextEmiAdjustment?: {
      emiNumber: number;
      amount: number;
    };
  } | null>(null);


  // ==========================================================
  // COLLECTION DATE LEDGER BOUNDARY
  // ==========================================================
  //
  // First Collection:
  //   Loan Date (same day allowed)
  //
  // Later Collections:
  //   Latest saved Collection Date
  //
  // Multiple Collections on the same operational date remain
  // valid. A new Collection cannot move the ledger backwards.
  // ==========================================================

  // PAISARULE T154-R162B
  // Server context is independent of a financial quote.

  type CollectionServerContext={
    key:string;
    serverDate:string;
    minimumCollectionDate:string;
    maximumCollectionDate:string;
    collectionNumber:string;
    receiptNumber:string;
  };

  const contextIdentity=JSON.stringify([
    visibleRecoveryScope,
    reviewData.customerId,
    reviewData.loanId,
    reviewData.loanNumber
  ]);

  const contextIdentityRef=
    useCollectionSaveRef(contextIdentity);

  contextIdentityRef.current=contextIdentity;

  const contextDateRef=
    useCollectionSaveRef(reviewData.receiptDate);

  contextDateRef.current=reviewData.receiptDate;

  const contextUpdateRef=
    useCollectionSaveRef(updateField);

  contextUpdateRef.current=updateField;

  const [
    serverContext,
    setServerContext
  ]=useState<CollectionServerContext|null>(null);

  const [
    contextRefresh,
    setContextRefresh
  ]=useState(0);

  const previousContextIdentity=
    useCollectionSaveRef("");

  const activeContext=
    serverContext?.key===contextIdentity
      ? serverContext
      : null;

  const minimumCollectionDate=
    activeContext?.minimumCollectionDate ?? "";

  const maximumCollectionDate=
    activeContext?.maximumCollectionDate ?? "";

  const numberingPreview={
    collectionNumber:
      activeContext?.collectionNumber ?? "",
    receiptNumber:
      activeContext?.receiptNumber ?? ""
  };

  const collectionDateLedgerReady=
    Boolean(
      activeContext &&
      reviewData.receiptDate &&
      reviewData.receiptDate>=minimumCollectionDate &&
      reviewData.receiptDate<=maximumCollectionDate
    );

  function handleCollectionBusinessDateChange(
    nextDate:string
  ):void{

    if(
      !activeContext ||
      !/^\d{4}-\d{2}-\d{2}$/.test(nextDate) ||
      !Number.isFinite(Date.parse(nextDate)) ||
      new Date(nextDate).toISOString().slice(0,10)!==nextDate ||
      nextDate<minimumCollectionDate ||
      nextDate>maximumCollectionDate
    ){

      void finoraWarning(
        "Collection Date is outside the allowed server date range."
      );

      return;
    }

    // Update Collection form only.
    // Never modify the Login Session Business Date.

    // PAISARULE_R199B_R85_DATE_INPUT_RESET
    // A new Collection Date requires fresh settlement inputs.
    // Preserve values when the same date is selected.
    if (nextDate === reviewData.receiptDate) {
      return;
    }

    updateField("paymentAmount", 0);
    updateField("advanceAdjustment", 0);
    updateField("discountAmount", 0);

    updateField("receiptDate",nextDate);
  }

  useEffect(()=>{

    let contextQueued=false;
    let contextDisposed=false;

    // PAISARULE_R88H13T18C
    const refresh=()=>{

      if(contextDisposed || contextQueued)return;

      setServerContext(null);
      contextQueued=true;

      queueMicrotask(()=>{
        contextQueued=false;

        if(!contextDisposed){
          setContextRefresh(value=>value+1);
        }
      });
    };

    window.addEventListener(
      "FINORA_COLLECTION_UPDATED",refresh
    );

    window.addEventListener(
      "FINORA_LOAN_UPDATED",refresh
    );

    const disposeBusinessFocus_refresh = subscribePaisaruleBusinessFocusRefresh(refresh);
    window.addEventListener("online",refresh);

    return ()=>{ contextDisposed=true;

      window.removeEventListener(
        "FINORA_COLLECTION_UPDATED",refresh
      );

      window.removeEventListener(
        "FINORA_LOAN_UPDATED",refresh
      );

      disposeBusinessFocus_refresh();
      window.removeEventListener("online",refresh);
    };
  },[]);

  useEffect(()=>{

    const controller=new AbortController();

    const key=contextIdentity;

    const scopeKey=visibleRecoveryScope;

    const loanId=String(reviewData.loanId ?? "");

    const loanNumber=String(reviewData.loanNumber ?? "");

    const customerId=String(reviewData.customerId ?? "");

    const loanChanged=
      previousContextIdentity.current!==key;

    previousContextIdentity.current=key;

    setServerContext(null);

    if(loanChanged){

      contextUpdateRef.current("receiptDate","");
    }

    if(!scopeKey || !loanId || !customerId){

      return ()=>controller.abort();
    }

    async function loadContext(){

      try{

        const result=await
          createVerifiedCollectionTransport().context(
            loanId,
            controller.signal
          );

        if(
          controller.signal.aborted ||
          contextIdentityRef.current!==key ||
          currentRecoveryScope()!==scopeKey
        ){

          return;
        }

        if(
          result.httpStatus!==200 ||
          result.data.success!==true
        ){

          throw Error("COLLECTION_CONTEXT_READ_FAILED");
        }

        const q=result.data.quote as Record<string,unknown>;

        if(
          q.loanId!==loanId ||
          q.loanNumber!==loanNumber ||
          q.customerId!==customerId ||
          q.previewOnly!==true
        ){

          throw Error("COLLECTION_CONTEXT_IDENTITY_MISMATCH");
        }

        const next:CollectionServerContext={

          key,

          serverDate:String(q.serverDate),

          minimumCollectionDate:
            String(q.minimumCollectionDate),

          maximumCollectionDate:
            String(q.maximumCollectionDate),

          collectionNumber:
            String(q.collectionNumber),

          receiptNumber:
            String(q.receiptNumber)
        };

        const selectedDate=contextDateRef.current;

        const validSelectedDate=
          selectedDate &&
          /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) &&
          selectedDate>=next.minimumCollectionDate &&
          selectedDate<=next.maximumCollectionDate;

        const nextDate=
          !loanChanged && validSelectedDate
            ? selectedDate
            : next.serverDate;

        contextUpdateRef.current(
          "receiptDate",nextDate
        );

        setServerContext(next);

        console.info(
          "PAISARULE_COLLECTION_SERVER_CONTEXT_PASS"
        );

      }catch{

        if(
          !controller.signal.aborted &&
          contextIdentityRef.current===key
        ){

          setServerContext(null);

          console.error(
            "PAISARULE_COLLECTION_SERVER_CONTEXT_FAILED"
          );
        }
      }
    }

    void loadContext();

    return ()=>controller.abort();

  },[
    contextIdentity,
    contextRefresh
  ]);

  // ==========================================================

  // CURRENT COLLECTION VALUES
  // ==========================================================

  const collectionAmount = safeNumber(reviewData.paymentAmount);

  const discountAmount = safeNumber(reviewData.discountAmount);
  const penaltyAmount = safeNumber(reviewData.penaltyAmount);

  const manualPrincipal = safeNumber(reviewData.advanceAdjustment);

  // ==========================================================
  // ACTUAL COLLECTION
  // ==========================================================

  const finalCollection = collectionAmount;

  // ==========================================================
  // TOTAL SETTLEMENT REDUCTION
  // ==========================================================

  const currentOutstanding =
    safeNumber(reviewData.outstandingBalance);

  // ==========================================================
  // FINAL SETTLEMENT EXCESS -> OVERDUE
  // ==========================================================

  // PAISARULE_C125_R231
  // Cash above contractual outstanding is NOT evidence of
  // an assessed or received overdue penalty.
  // Never fabricate penalty income from excess cash.
  const effectivePenaltyAmount = penaltyAmount;

  const debtPaymentAmount =
    Math.max(
      0,
      finalCollection - effectivePenaltyAmount,
    );

  const settlementReduction =
    debtPaymentAmount + discountAmount;

  // ==========================================================
  // SELECTED EMI STATE
  // ==========================================================

  const selectedEmiNumbers = Array.isArray(reviewData.selectedEmiNumbers)
    ? reviewData.selectedEmiNumbers
    : [];

  const selectedEmiAmount = safeNumber(reviewData.selectedEmiAmount);

  // PAISARULE R89-R1:
  // Manual Save button minimum validation.
  // No financial writes are performed by this effect.
  // R85 authoritative Save guard remains unchanged.


  const [confirmedPreclose,setConfirmedPreclose]=
    useState(false);

  useEffect(()=>{

    function receivePreclose(event:Event){

      const detail=(event as CustomEvent).detail;

      setConfirmedPreclose(
        detail?.stage==="confirmed"
      );
    }

    window.addEventListener(
      "PAISARULE_PRECLOSE_REMARKS",
      receivePreclose
    );

    return ()=>{
      window.removeEventListener(
        "PAISARULE_PRECLOSE_REMARKS",
        receivePreclose
      );
    };

  },[]);

  useEffect(()=>{
    setConfirmedPreclose(false);
  },[
    reviewData.loanId,
    reviewData.receiptDate
  ]);


  const manualQuoteScope=getManualQuoteScope();

  const manualScopeKey=manualQuoteScope
    ? JSON.stringify([
        manualQuoteScope.ownerId,
        manualQuoteScope.businessId,
        manualQuoteScope.branchId,
        manualQuoteScope.binding,
        manualQuoteScope.revision
      ])
    : "";

  const manualQuoteKey=JSON.stringify([
    manualScopeKey,
    reviewData.loanId,
    reviewData.receiptDate,
    currentOutstanding,
    finalCollection,
    manualPrincipal,
    discountAmount
  ]);

  const [manualCloudQuote,setManualCloudQuote]=useState<{
    key:string;
    penaltyReceived:number;
    remainingOutstanding:number;
    futureInterestSaving:number;
  } | null>(null);

  useEffect(()=>{

    let cancelled=false;

    const controller=new AbortController();

    setManualCloudQuote(null);

    if(
      maturityRequired ||
      confirmedPreclose ||
      selectedEmiNumbers.length!==0 ||
      !manualScopeKey ||
      !reviewData.loanId ||
      finalCollection<=0 || discountAmount<0 ||
      manualPrincipal<0 ||
      manualPrincipal>finalCollection
    ){

      return;
    }

    const loanId=reviewData.loanId;

    const receiptDate=reviewData.receiptDate;

    const timer=setTimeout(()=>{

      async function load(){

        try{

          const result=await
            createVerifiedCollectionTransport().quote({

              loanId,

              receiptDate,

              mode:"MANUAL", selectedEmiNumbers:[], discountAmount:discountAmount,

              cashReceived:finalCollection,

              manualPrincipalAmount:manualPrincipal

            },controller.signal);

          if(cancelled){
            return;
          }

          const live=getManualQuoteScope();

          const liveKey=live
            ? JSON.stringify([
                live.ownerId,
                live.businessId,
                live.branchId,
                live.binding,
                live.revision
              ])
            : "";

          if(liveKey!==manualScopeKey){
            return;
          }

          if(
            result.httpStatus!==200 ||
            result.data.success!==true
          ){
            return;
          }

          const quote=
            result.data.quote as Record<string,unknown>;

          if(
            quote.outstanding!==currentOutstanding ||
            quote.cashReceived!==finalCollection ||
            quote.manualPrincipalAmount!==manualPrincipal ||
            typeof quote.maximumDiscount!=="number" ||
            !Number.isFinite(quote.maximumDiscount) ||
            quote.maximumDiscount<discountAmount ||
            quote.requestedDiscount!==discountAmount ||
            quote.principalWaiver!==0 ||
            typeof quote.penaltyReceived!=="number" ||
            typeof quote.remainingOutstanding!=="number" ||
            typeof quote.futureInterestSaving!=="number" ||
            ![
              quote.penaltyReceived,
              quote.remainingOutstanding,
              quote.futureInterestSaving
            ].every(value=>
              Number.isFinite(value) && value>=0
            )
          ){

            return;
          }

          setManualCloudQuote({

            key:manualQuoteKey,

            penaltyReceived:
              quote.penaltyReceived,

            remainingOutstanding:
              quote.remainingOutstanding,

            futureInterestSaving:
              quote.futureInterestSaving
          });

          updateField(
            "penaltyAmount",
            quote.penaltyReceived
          );

        }catch{

          if(!cancelled){
            setManualCloudQuote(null);
          }
        }
      }

      void load();

    },300);

    return ()=>{

      cancelled=true;

      clearTimeout(timer);

      controller.abort();
    };

  },[
    manualQuoteKey,
    confirmedPreclose,
    selectedEmiNumbers.length,
    maturityRequired
  ]);

  const activeManualQuote=
    manualCloudQuote?.key===manualQuoteKey
      ? manualCloudQuote
      : null;

  const precloseFinalQuoteKey=JSON.stringify([

    manualScopeKey,

    reviewData.loanId,

    reviewData.receiptDate,

    currentOutstanding,

    finalCollection,

    discountAmount,

    manualPrincipal
  ]);

  const [precloseFinalQuote,setPrecloseFinalQuote]=
    useState<{

      key:string;

      penaltyReceived:number;

      futureInterestSaving:number;

      extraAmount:number;

      remainingOutstanding:number;

    } | null>(null);

  useEffect(()=>{

    let cancelled=false;

    const controller=new AbortController();

    setPrecloseFinalQuote(null);

    if(

      !confirmedPreclose ||

      maturityRequired ||

      selectedEmiNumbers.length!==0 ||

      !manualScopeKey ||

      !reviewData.loanId ||

      finalCollection<=0 ||

      discountAmount<0 ||

      manualPrincipal!==0

    ){

      return;
    }

    const loanId=reviewData.loanId;

    const receiptDate=reviewData.receiptDate;

    const timer=setTimeout(()=>{

      async function load(){

        try{

          const result=await
            createVerifiedCollectionTransport().quote({

              loanId,

              receiptDate,

              mode:"PRECLOSE",

              selectedEmiNumbers:[],

              discountAmount,

              cashReceived:finalCollection

            },controller.signal);

          if(cancelled){
            return;
          }

          const live=getManualQuoteScope();

          const liveKey=live
            ? JSON.stringify([

                live.ownerId,

                live.businessId,

                live.branchId,

                live.binding,

                live.revision

              ])
            : "";

          if(

            liveKey!==manualScopeKey ||

            result.httpStatus!==200 ||

            result.data.success!==true

          ){

            return;
          }

          const quote=
            result.data.quote as Record<string,unknown>;

          if(

            quote.mode!=="PRECLOSE" ||

            quote.loanId!==loanId ||

            quote.receiptDate!==receiptDate ||

            quote.outstanding!==currentOutstanding ||

            quote.cashReceived!==finalCollection ||

            quote.requestedDiscount!==discountAmount ||

            quote.principalWaiver!==0 ||

            quote.remainingOutstanding!==0 ||

            typeof quote.penaltyReceived!=="number" ||

            typeof quote.futureInterestSaving!=="number" ||

            typeof quote.extraAmount!=="number" ||

            ![

              quote.penaltyReceived,

              quote.futureInterestSaving,

              quote.extraAmount

            ].every(value=>

              Number.isFinite(value) && value>=0

            )

          ){

            return;
          }

          setPrecloseFinalQuote({

            key:precloseFinalQuoteKey,

            penaltyReceived:
              quote.penaltyReceived,

            futureInterestSaving:
              quote.futureInterestSaving,

            extraAmount:
              quote.extraAmount,

            remainingOutstanding:0

          });

          updateField(

            "penaltyAmount",

            quote.penaltyReceived

          );

        }catch{

          if(!cancelled){

            setPrecloseFinalQuote(null);
          }
        }
      }

      void load();

    },300);

    return ()=>{

      cancelled=true;

      clearTimeout(timer);

      controller.abort();
    };

  },[

    precloseFinalQuoteKey,

    confirmedPreclose,

    selectedEmiNumbers.length,

    maturityRequired

  ]);

  const activePrecloseFinalQuote=

    precloseFinalQuote?.key===
      precloseFinalQuoteKey

      ? precloseFinalQuote

      : null;

  const precloseQuoteBlocked=

    confirmedPreclose &&

    (

      !activePrecloseFinalQuote ||

      activePrecloseFinalQuote.penaltyReceived!==
        effectivePenaltyAmount

    );

  const manualMinimumBlocked=
    selectedEmiNumbers.length===0 &&
    !confirmedPreclose &&
    (
      !activeManualQuote ||
      activeManualQuote.penaltyReceived!==
        effectivePenaltyAmount
    );


  // ==========================================================
  // UPDATE FIELD
  // ==========================================================

  function handlePaymentMethodChange(value: string): void {
    updateField("paymentMethod", value);
  }

  function handleReferenceChange(value: string): void {
    updateField("paymentReference", value);
  }

    // PAISARULE_C137_R31_R2_REMARKS
  const [precloseRemarksLocked, setPrecloseRemarksLocked] =
    useState(false);

  useEffect(() => {
    function receivePrecloseRemarks(event: Event): void {
      const detail = (
        event as CustomEvent<{
          stage?: string;
          reason?: string;
          clear?: boolean;
        }>
      ).detail;

      if (detail?.stage === "off") {
        // PAISARULE_C137_R39_CLEAR_REMARKS
        if (detail.clear === true) {
          updateField("remarks", "");
        }
        setPrecloseRemarksLocked(false);
        return;
      }

      if (
        detail?.stage === "confirmed" &&
        typeof detail.reason === "string" &&
        detail.reason.replace(/\s/g, "").length >= 10
      ) {
        updateField("remarks", detail.reason.trim());
        setPrecloseRemarksLocked(true);
      }
    }

    window.addEventListener(
      "PAISARULE_PRECLOSE_REMARKS",
      receivePrecloseRemarks,
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_PRECLOSE_REMARKS",
        receivePrecloseRemarks,
      );
    };
  }, [updateField]);

  useEffect(() => {
    setPrecloseRemarksLocked(false);
  }, [reviewData.loanId, reviewData.receiptDate]);
function handleRemarksChange(value: string): void {
    updateField("remarks", value);
  }

  // ==========================================================
  // RESET TRANSACTION FORM
  // ==========================================================
  //
  // Called ONLY after:
  //
  // 1. Loan update succeeds.
  // 2. Collection record persistence succeeds.
  //
  // Therefore a failed transaction never destroys the user's
  // entered values.
  //
  // ==========================================================

  function resetTransactionForm(): void {
    // --------------------------------------------------------
    // COLLECTION VALUES
    // --------------------------------------------------------

    updateField("paymentAmount", 0);

    updateField("advanceAdjustment", 0);

    updateField("discountAmount", 0);
    updateField("penaltyAmount", 0);

    // --------------------------------------------------------
    // EMI SELECTION
    // --------------------------------------------------------

    updateField("selectedEmiNumbers", []);

    updateField("selectedEmiAmount", 0);

    // --------------------------------------------------------
    // PAYMENT DETAILS
    // --------------------------------------------------------

    updateField("paymentReference", "");

    updateField("remarks", "");

    // --------------------------------------------------------
    // PREVIOUS TRANSACTION IDENTITY
    // --------------------------------------------------------

    updateField("collectionNumber", "");

    updateField("receiptNumber", "");

    // --------------------------------------------------------
    // NEW TRANSACTION DEFAULTS
    // --------------------------------------------------------

    updateField("paymentMethod", "cash");

    updateField("receiptDate", "");
    setServerContext(null);
    setContextRefresh(value=>value+1);

    // --------------------------------------------------------
    // RESET COLLECTION ENTRY LOCAL UI
    // --------------------------------------------------------

    window.dispatchEvent(new Event("FINORA_COLLECTION_FORM_RESET"));
  }

  // ==========================================================
  // VALIDATE
  // ==========================================================

  function validateCollection(
    penaltyOverride?: number,
  ): boolean {
    // PAISARULE_C125_R235
    // Validate against USB schedule-derived Manual penalty.
    const verifiedDebtPayment =
      finalCollection - (penaltyOverride ?? effectivePenaltyAmount);

    const verifiedSettlementReduction =
      verifiedDebtPayment + discountAmount;

    if (
      !Number.isFinite(verifiedDebtPayment) ||
      verifiedDebtPayment < 0
    ) {
      void finoraWarning("Invalid penalty settlement amount.");
      return false;
    }
    // --------------------------------------------------------
    // LOAN
    // --------------------------------------------------------

    if (!reviewData.loanId) {
      void finoraWarning("Please select a loan.");

      return false;
    }

    // --------------------------------------------------------
    // ACTUAL PAYMENT
    // --------------------------------------------------------

    if (

      precloseQuoteBlocked

    ) {

      void finoraWarning(
        "Valid server Preclose quote required. Please verify the collection amount and discount."
      );

      return false;
    }

    if (finalCollection <= 0) {
      void finoraWarning("Please enter or select a collection amount.");

      return false;
    }

    // --------------------------------------------------------
    // AUTHORITATIVE OUTSTANDING
    // --------------------------------------------------------

    if (currentOutstanding <= 0) {
      void finoraWarning("This loan has no outstanding balance.");

      return false;
    }

    // --------------------------------------------------------
    // PAYMENT CANNOT EXCEED OUTSTANDING
    // --------------------------------------------------------

    // PAISARULE_C145_R5_MANUAL_OVERDUE_EXCESS_PREFLIGHT
    // Selected-EMI collections retain the strict outstanding ceiling.
    // Manual collections defer excess-cash authority to the existing
    // schedule preview + repository + native atomic verification.
    if (
      verifiedDebtPayment > currentOutstanding &&
      selectedEmiNumbers.length > 0
    ) {
      void finoraWarning(
        "Collection amount cannot be greater than the current outstanding balance.",
      );

      return false;
    }

    // --------------------------------------------------------
    // MANUAL PRINCIPAL MUST BE PART OF ACTUAL DEBT CASH
    // --------------------------------------------------------

    if (manualPrincipal > verifiedDebtPayment) {
      void finoraWarning(
        "Manual Principal cannot be greater than the collection amount available for loan repayment.",
      );

      return false;
    }

    // --------------------------------------------------------
    // PAYMENT + DISCOUNT CANNOT EXCEED OUTSTANDING
    // --------------------------------------------------------

    if (
      verifiedSettlementReduction > currentOutstanding &&
      selectedEmiNumbers.length > 0
    ) {
      void finoraWarning(
        "Collection amount plus discount cannot be greater than the current outstanding balance.",
      );

      return false;
    }

    // --------------------------------------------------------
    // PAYMENT METHOD
    // --------------------------------------------------------

    if (!reviewData.paymentMethod) {
      void finoraWarning("Please select a payment mode.");

      return false;
    }

    return true;
  }

  // ==========================================================
  // BUILD PERSISTENCE DATA
  // ==========================================================
  //
  // Every save is a NEW Collection transaction.
  //
  // ==========================================================

  function buildSaveData(
    collectionNumber: string,
    receiptNumber: string,
    verifiedPenalty?: number,
  ) {
    const now = new Date().toISOString();

    return {
      ...reviewData,

      // ------------------------------------------------------
      // ACTUAL CUSTOMER PAYMENT
      // ------------------------------------------------------

      paymentAmount: finalCollection,

      // ------------------------------------------------------
      // EMI METADATA
      // ------------------------------------------------------

      selectedEmiNumbers,

      selectedEmiAmount,

      // ------------------------------------------------------
      // DISCOUNT / WAIVER
      // ------------------------------------------------------

      discountAmount,

      // ------------------------------------------------------
        // OVERDUE / PENALTY
        // ------------------------------------------------------

        penaltyAmount: verifiedPenalty ?? effectivePenaltyAmount,

        // ------------------------------------------------------
        // ------------------------------------------------------
      // MANUAL PRINCIPAL METADATA
      // ------------------------------------------------------

      advanceAdjustment: manualPrincipal,

      // ------------------------------------------------------
      // AUTHORITATIVE COLLECTION / RECEIPT IDENTITY
      // ------------------------------------------------------

      collectionNumber,

      receiptNumber,

      // ------------------------------------------------------
      // COLLECTION DATE
      // ------------------------------------------------------

      receiptDate: reviewData.receiptDate,

      // ------------------------------------------------------
      // STATUS
      // ------------------------------------------------------

      status: "Approved" as const,

      // ------------------------------------------------------
      // TRANSACTION TIMESTAMPS
      // ------------------------------------------------------

      createdAt: now,

      updatedAt: now,
    };
  }

  // ==========================================================
  // SAVE COLLECTION
  // ==========================================================

  const collectionSaveLock = useCollectionSaveRef(false);


async function handleSaveCollection(
    printReceipt:boolean
):Promise<void>{

    if(
        saving ||
        collectionSaveLock.current ||
        recoveryActionLock.current ||
        recoveryBlocksSave ||
        savedCollectionPopup
    ){

        return;
    }

    if(!collectionDateLedgerReady){

        void finoraWarning(
            "Verified Collection Date is required."
        );

        return;
    }

    if(!refreshReady){

        void finoraWarning(
            "Loan details are refreshing."
        );

        return;
    }

    if(!reviewData.loanId){

        void finoraWarning(
            "Please select a loan."
        );

        return;
    }

    const precloseState=document
        .querySelector(
            "[data-paisarule-preclose-state]"
        )
        ?.getAttribute(
            "data-paisarule-preclose-state"
        );

    if(
        precloseState!=="off" &&
        precloseState!=="confirmed"
    ){

        void finoraWarning(
            "Complete Preclose confirmation before saving."
        );

        return;
    }

    const preclose=
        precloseState==="confirmed";

    if(
        finalCollection===0 &&
        discountAmount===0
    ){

        void finoraWarning(
            "Please enter a collection amount or eligible discount."
        );

        return;
    }

    collectionSaveLock.current=true;

    setSaving(true);

    const processingId=startFinoraProcessing(
        "Saving Collection..."
    );

    let receiptWindow:Window|null=null;

    let committed=false;

    const originalSaveScope=currentRecoveryScope();

    try{

        if(
            !originalSaveScope ||
            originalSaveScope!==visibleRecoveryScope
        ){

            throw Error(
                "COLLECTION_SCOPE_CHANGED"
            );
        }

        if(maturityRequired && (
            preclose ||
            selectedEmiNumbers.length!==1 ||
            manualPrincipal!==0
        )){
            throw Error(
                "Maturity settlement requires the final EMI and a verified server quote."
            );
        }

        const mode=
            maturityRequired
                ? "MATURITY"
                : preclose
                    ? "PRECLOSE"
                    : selectedEmiNumbers.length===0
                        ? "MANUAL"
                        : discountAmount>0
                            ? "WAIVER"
                            : "EMI";

        if(

            mode==="PRECLOSE" &&

            (

                precloseQuoteBlocked ||

                !activePrecloseFinalQuote

            )

        ){

            throw Error(
                "Valid server Preclose quote required."
            );
        }

        if(

            mode==="MANUAL" &&

            (

                manualMinimumBlocked ||

                !activeManualQuote

            )

        ){

            throw Error(
                "Valid server Manual Collection quote required."
            );
        }

        if(printReceipt){

            receiptWindow=window.open(
                "about:blank#finora-collection-receipt",
                "_blank",
                "width=760,height=900"
            );

            if(!receiptWindow){

                throw Error(
                    "Receipt window blocked. No collection was saved."
                );
            }
        }

        // Server is responsible for:
        // date validation, revision, discount,
        // protected principal and receipt numbers.

        const saved=await saveCloudCollection({

            loanId:reviewData.loanId,

            receiptDate:reviewData.receiptDate,

            mode,

            selectedEmiNumbers:
                preclose
                    ? []
                    : [...selectedEmiNumbers],

            cashReceived:finalCollection,

            discountAmount,

            penaltyReceived:
                effectivePenaltyAmount,

            manualPrincipalAmount:
                manualPrincipal,

            paymentMethod:
                reviewData.paymentMethod || "cash",

            paymentReference:
                reviewData.paymentReference || "",

            remarks:
                reviewData.remarks || "",

            displayedOutstanding:
                currentOutstanding
        });

        committed=true;

        if(
            currentRecoveryScope()!==originalSaveScope ||
            typeof saved.id!=="string" ||
            !recoveryMounted.current
        ){

            throw Error(
                "COMMITTED_RECEIPT_RELOAD_REQUIRED"
            );
        }

        recoveryConfirmation.current={

            scopeKey:originalSaveScope,

            collectionId:saved.id
        };

        notifyCommittedCollection();

        const outstanding=
            Number(saved.outstandingBalance);

        const collectionNumber=
            String(saved.collectionNumber);

        const receiptNumber=
            String(saved.receiptNumber);

        const savedDate=
            String(saved.receiptDate);

        setServerContext(null);
        setContextRefresh(value=>value+1);

        updateField(
            "outstandingBalance",
            outstanding
        );

        updateField(
            "collectionNumber",
            collectionNumber
        );

        updateField(
            "receiptNumber",
            receiptNumber
        );

        // Display-only evidence returned by the
        // authenticated, committed server transaction.
        // Never recalculate financial allocations here.

        const adjustmentEvidence =
            saved.nextEmiAdjustment;

        let nextEmiAdjustment: {
            emiNumber: number;
            amount: number;
        } | undefined;

        if(
            mode==="MANUAL" &&
            adjustmentEvidence!==null &&
            typeof adjustmentEvidence==="object" &&
            !Array.isArray(adjustmentEvidence)
        ){

            const evidence =
                adjustmentEvidence as Record<string, unknown>;

            const emiNumber=evidence.emiNumber;
            const amount=evidence.amount;

            if(
                typeof emiNumber==="number" &&
                Number.isSafeInteger(emiNumber) &&
                emiNumber>0 &&
                typeof amount==="number" &&
                Number.isFinite(amount) &&
                amount>0 &&
                amount<=Number(saved.paymentAmount) &&
                Number.isSafeInteger(
                    Math.round(amount*100)
                ) &&
                Math.abs(
                    amount*100-Math.round(amount*100)
                )<0.000001
            ){

                nextEmiAdjustment={
                    emiNumber,
                    amount
                };
            }
        }

        setSavedCollectionPopup({

            nextEmiAdjustment,

            amount:
                Number(saved.paymentAmount),

            penalty:
                Number(saved.penaltyAmount),

            discount:
                Number(saved.discountAmount),

            customer:
                String(
                    saved.customerName ??
                    reviewData.customerName ??
                    "--"
                ),

            number:
                collectionNumber,

            paymentMode:
                String(saved.paymentMethod),

            closed:
                outstanding===0
        });

        if(receiptWindow){

            const receiptData={

                ...buildSaveData(
                    collectionNumber,
                    receiptNumber
                ),

                receiptDate:savedDate,

                paymentAmount:
                    Number(saved.paymentAmount),

                discountAmount:
                    Number(saved.discountAmount),

                penaltyAmount:
                    Number(saved.penaltyAmount),

                advanceAdjustment:
                    Number(saved.advanceAdjustment),

                outstandingBalance:
                    outstanding,

                paymentMethod:
                    String(saved.paymentMethod),

                paymentReference:
                    String(saved.paymentReference),

                remarks:
                    String(saved.remarks),

                createdAt:
                    String(saved.createdAt),

                updatedAt:
                    String(saved.updatedAt),

                receiptSnapshot:
                    saved.receiptSnapshot
            };

            printCollectionReceipt(
                receiptData,
                receiptWindow
            );
        }

    }catch(error){

        if(
            receiptWindow &&
            !receiptWindow.closed
        ){

            receiptWindow.close();
        }

        void finoraError(
            committed
                ? "Collection saved. Receipt display failed. Do not save again."
                : error instanceof Error
                    ? error.message
                    : "Collection could not be confirmed."
        );

    }finally{

        stopFinoraProcessing(processingId);

        setSaving(false);

        collectionSaveLock.current=false;

        if(recoveryMounted.current){

            void refreshDurableRecovery();
        }
    }
}


  // ==========================================================
  // PRINT RECEIPT
  // ==========================================================

  function printCollectionReceipt(
    data: Omit<ReturnType<typeof buildSaveData>, "receiptSnapshot"> & {
      receiptSnapshot?: unknown;
    },
    receiptWindow: Window,
  ): void {

    // ========================================================
    // RECEIPT VALUES
    // ========================================================

    const customerName = data.customerName || "--";

    const loanNumber = data.loanNumber || "--";

    const paymentMode = data.paymentMethod || "--";

    const receiptDate = data.receiptDate || "--";

    const receiptBusinessName =
      escapeReceiptHtml(
        String(
          getBusinessContext()
            ?.businessProfile
            ?.businessName ??
          "",
        ).trim() ||
        "PAISARULE",
      );

    const legacySettlementValue = safeNumber(data.paymentAmount) + safeNumber(data.discountAmount);

    const snapshot =
      data.receiptSnapshot &&
      typeof data.receiptSnapshot === "object"
        ? data.receiptSnapshot as Record<string, unknown>
        : null;

    if (
      !snapshot ||
      snapshot.version !== 1 ||
      snapshot.amountReceived !== data.paymentAmount ||
      snapshot.discountAmount !== data.discountAmount ||
      typeof snapshot.remainingOutstanding !== "number" ||
      !Number.isFinite(snapshot.remainingOutstanding) ||
      snapshot.remainingOutstanding < 0
    ) {
      throw new Error("SERVER_RECEIPT_SNAPSHOT_INVALID");
    }

    const committedRemainingOutstanding =
      snapshot.remainingOutstanding;

    // New Preclose receipts contain immutable server
    // evidence. Historical receipts retain legacy layout.

    const isFullPrecloseReceipt=
      Object.prototype.hasOwnProperty.call(
        snapshot,"extraAmount"
      ) &&
      Object.prototype.hasOwnProperty.call(
        snapshot,"futureInterestSaving"
      ) &&
      Object.prototype.hasOwnProperty.call(
        snapshot,"principalReceived"
      );

    function receiptCents(
      value:unknown
    ):number{

      if(
        typeof value!=="number" ||
        !Number.isFinite(value) ||
        value<0 ||
        !Number.isSafeInteger(
          Math.round(value*100)
        ) ||
        Math.abs(
          value*100-Math.round(value*100)
        )>0.000001
      ){
        throw Error(
          "PRECLOSE_RECEIPT_INVALID_MONEY"
        );
      }

      return Math.round(value*100);
    }

    let settlementValue=
      legacySettlementValue;

    let precloseReceiptBreakdown="";

    if(isFullPrecloseReceipt){

      const principal=receiptCents(
        snapshot.principalReceived
      );

      const interest=receiptCents(
        snapshot.interestReceived
      );

      const penalty=receiptCents(
        snapshot.penaltyReceived
      );

      const extra=receiptCents(
        snapshot.extraAmount
      );

      const futureSaving=receiptCents(
        snapshot.futureInterestSaving
      );

      const maximumExtra=receiptCents(
        snapshot.maximumExtraAmount
      );

      const discount=receiptCents(
        snapshot.discountAmount
      );

      const cash=receiptCents(
        snapshot.amountReceived
      );

      const previous=receiptCents(
        snapshot.previousOutstanding
      );

      const remaining=receiptCents(
        snapshot.remainingOutstanding
      );

      const pendingInterestWaiver=
        previous-remaining-
        principal-interest-futureSaving;

      const penaltyWaiver=
        discount-pendingInterestWaiver;

      if(

        snapshot.principalWaiver!==0 ||

        remaining!==0 ||

        extra>maximumExtra ||

        principal+interest+penalty+extra!==cash ||

        pendingInterestWaiver<0 ||

        penaltyWaiver<0

      ){

        throw Error(
          "PRECLOSE_RECEIPT_RECONCILIATION_FAILED"
        );
      }

      // Loan settlement excludes penalty income
      // and additional collection.

      settlementValue=
        (previous-remaining)/100;

      precloseReceiptBreakdown=`

        <div style="
          margin-top:10px;
          margin-bottom:10px;
          font-size:12px;
          line-height:1.7;
        ">

          <strong>PRECLOSE BREAKDOWN</strong>

          <div>
            Principal received:
            ${formatCurrency(principal/100)}
          </div>

          <div>
            Interest received:
            ${formatCurrency(interest/100)}
          </div>

          <div>
            Penalty received:
            ${formatCurrency(penalty/100)}
          </div>

          <div>
            Interest discount:
            ${formatCurrency(pendingInterestWaiver/100)}
          </div>

          <div>
            Penalty discount:
            ${formatCurrency(penaltyWaiver/100)}
          </div>

          <div>
            Automatic interest saving:
            ${formatCurrency(futureSaving/100)}
          </div>

          <div>
            Extra collection:
            ${formatCurrency(extra/100)}
          </div>

          <div>
            <strong>Loan status: CLOSED</strong>
          </div>

        </div>
      `;
    }

    // ========================================================
    // RECEIPT DOCUMENT
    // ========================================================

    receiptWindow.document.open();

    receiptWindow.document.write(`
      <!doctype html>

      <html>

        <head>

          <title>
            PAISARULE Collection Receipt
          </title>

          <meta
            charset="utf-8"
          />

          <style>

            * {
              box-sizing: border-box;
            }

            body {
              margin: 0;
              padding: 32px;
              background: #f8fafc;
              color: #111827;
              font-family: Inter, ui-sans-serif, system-ui, sans-serif;
              line-height: 1.5;
            }

            .receipt-actions {
              max-width: 720px;
              margin: 0 auto 14px;
              display: flex;
              justify-content: flex-end;
            }

            .print-button {
              min-height: 40px;
              padding: 9px 16px;
              border: 1px solid #a56f00;
              border-radius: 9px;
              background: #a56f00;
              color: #ffffff;
              font: inherit;
              font-size: 12px;
              font-weight: 800;
              letter-spacing: .04em;
              cursor: pointer;
            }

            .receipt {
              max-width: 720px;
              margin: 0 auto;
              padding: 32px 34px;
              border: 1px solid #d8dee8;
              border-radius: 16px;
              background: #ffffff;
              box-shadow: 0 16px 42px rgba(15, 23, 42, .08);
            }

            .brand {
              color: #a56f00;
              font-size: 11px;
              font-weight: 850;
              line-height: 1.4;
              letter-spacing: .16em;
              text-transform: uppercase;
            }

            .business-name {
              margin-top: 7px;
              color: #111827;
              font-size: 18px;
              font-weight: 800;
              line-height: 1.35;
              letter-spacing: -.01em;
            }

            h1 {
              margin: 20px 0 5px;
              color: #111827;
              font-size: 24px;
              font-weight: 850;
              line-height: 1.2;
              letter-spacing: -.02em;
            }

            .receipt-subtitle {
              margin-top: 0;
            }

            .meta {
              margin: 24px 0 20px;
              padding: 18px;
              display: grid;
              grid-template-columns: 1fr 1fr;
              gap: 16px 24px;
              border: 1px solid #e2e8f0;
              border-radius: 12px;
              background: #f8fafc;
            }

            .meta > div {
              min-width: 0;
              color: #334155;
              font-size: 13px;
              line-height: 1.55;
              overflow-wrap: anywhere;
            }

            .meta strong {
              display: inline-block;
              margin-bottom: 4px;
              color: #64748b;
              font-size: 10.5px;
              font-weight: 800;
              line-height: 1.4;
              letter-spacing: .055em;
              text-transform: uppercase;
            }

            .row {
              display: flex;
              align-items: center;
              justify-content: space-between;
              gap: 24px;
              padding: 12px 2px;
              border-bottom: 1px solid #e5e7eb;
              color: #334155;
              font-size: 13px;
              line-height: 1.5;
            }

            .row strong {
              flex-shrink: 0;
              color: #111827;
              font-size: 13.5px;
              font-weight: 800;
            }

            .final {
              margin-top: 20px;
              padding: 17px 16px;
              display: flex;
              align-items: center;
              justify-content: space-between;
              gap: 20px;
              border: 1px solid #23865a;
              border-radius: 11px;
              background: #f0fdf4;
              color: #166534;
              font-size: 18px;
              font-weight: 850;
              line-height: 1.3;
            }

            .muted {
              margin: 14px 0 0;
              color: #64748b;
              font-size: 12px;
              line-height: 1.65;
            }

            @media (max-width: 620px) {

              body {
                padding: 16px;
              }

              .receipt {
                padding: 24px 20px;
              }

              .meta {
                grid-template-columns: 1fr;
              }

            }

            @media print {

              body {
                padding: 0;
                background: #ffffff;
              }

              .receipt-actions {
                display: none;
              }

              .receipt {
                max-width: none;
                border: 0;
                border-radius: 0;
                box-shadow: none;
              }

            }

          </style>

        </head>

        <body>

          <div class="receipt-actions">
            <button
              type="button"
              class="print-button"
              onclick="window.print()"
            >
              PRINT RECEIPT
            </button>
          </div>

          <div class="receipt">

            <div class="brand">
              PAISARULE
            </div>

            <div class="business-name">
              ${receiptBusinessName}
            </div>

            <h1>
              COLLECTION RECEIPT
            </h1>

            <div class="muted receipt-subtitle">
              Collection Studio™
            </div>

            <div class="meta">

              <div>
                <strong>
                  Receipt No
                </strong>

                <br>

                ${escapeReceiptHtml(data.receiptNumber)}
              </div>

              <div>
                <strong>
                  Date
                </strong>

                <br>

                ${escapeReceiptHtml(receiptDate)}
              </div>

              <div>
                <strong>
                  Customer
                </strong>

                <br>

                ${escapeReceiptHtml(customerName)}
              </div>

              <div>
                <strong>
                  Loan
                </strong>

                <br>

                ${escapeReceiptHtml(loanNumber)}
              </div>

              <div>
                <strong>
                  Payment Mode
                </strong>

                <br>

                ${escapeReceiptHtml(paymentMode)}
              </div>

              <div>
                <strong>
                  Reference
                </strong>

                <br>

                ${escapeReceiptHtml(data.paymentReference || "--")}
              </div>

            </div>

            <div class="row">

              <span>
                Collection Amount
              </span>

              <strong>
                ${formatCurrency(data.paymentAmount)}
              </strong>

            </div>

            <div class="row">

              <span>
                Discount / Waiver
              </span>

              <strong>
                ${formatCurrency(data.discountAmount)}
              </strong>

            </div>

            <div class="row">

              <span>
                Manual Principal
              </span>

              <strong>
                ${formatCurrency(data.advanceAdjustment)}
              </strong>

            </div>

            <div class="final">

              <span>
                TOTAL SETTLEMENT
              </span>

              <span>
                ${formatCurrency(settlementValue)}
              </span>

            </div>

            ${precloseReceiptBreakdown}

            <p class="muted">
              Actual amount received: ${formatCurrency(
                data.paymentAmount,
              )}. Discount / waiver is not treated as customer payment.
            </p>

            <p class="muted">
              Remaining Outstanding: ${formatCurrency(
                committedRemainingOutstanding
              )}.
            </p>

            <p class="muted">
              This receipt was generated by PAISARULE Collection Studio™.
            </p>

          </div>

        </body>

      </html>
    `);

    receiptWindow.document.close();

    receiptWindow.focus();
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <section
      aria-label="Payment Details"
      style={collectionPaymentDetailsStyles.section}
    >
      {/* ======================================================
          HEADER
      ====================================================== */}

      <header style={collectionPaymentDetailsStyles.header}>
        <WalletCards
          aria-hidden="true"
          style={collectionPaymentDetailsStyles.headerIcon}
        />

        <div style={collectionPaymentDetailsStyles.headerContent}>
          <h2 style={collectionPaymentDetailsStyles.title}>PAYMENT DETAILS</h2>

          <p style={collectionPaymentDetailsStyles.subtitle}>
            Record the collection payment information.
          </p>
        </div>
      </header>

      {/* ======================================================
          COMPACT PAYMENT GRID
      ====================================================== */}

      <div style={responsiveBodyStyle}>
        {/* ====================================================
            COLLECTION NUMBER
        ==================================================== */}

        <div style={responsiveFieldStyle}>
          <label
            htmlFor="finora-collection-number"
            style={collectionPaymentDetailsStyles.label}
          >
            Collection Number
          </label>

          <input
            id="finora-collection-number"
            type="text"
            value={
              numberingPreview.collectionNumber ||
              "Auto Generated"
            }
            readOnly
            style={responsiveInputStyle}
          />
        </div>

        {/* ====================================================
            RECEIPT NUMBER
        ==================================================== */}

        <div style={responsiveFieldStyle}>
          <label
            htmlFor="finora-receipt-number"
            style={collectionPaymentDetailsStyles.label}
          >
            Receipt Number
          </label>

          <input
            id="finora-receipt-number"
            type="text"
            value={
              numberingPreview.receiptNumber ||
              "Auto Generated"
            }
            readOnly
            style={responsiveInputStyle}
          />
        </div>

        {/* ====================================================
            COLLECTION DATE
        ==================================================== */}

        <div style={responsiveFieldStyle}>
          <label
            htmlFor="finora-collection-date"
            style={collectionPaymentDetailsStyles.label}
          >
            Collection Date *
          </label>

          {activeContext ? (
            <FinoraCalendar
              value={reviewData.receiptDate}
              onChange={handleCollectionBusinessDateChange}
              min={minimumCollectionDate}
              max={maximumCollectionDate}
              allowClear={false}
              showRelativeDay
              placeholder="DD/MM/YYYY"
              ariaLabel="Collection Date"
            />
          ) : (
            <input
              type="text"
              value=""
              placeholder="DD/MM/YYYY"
              aria-label="Collection Date"
              readOnly
              style={responsiveInputStyle}
            />
          )}
        </div>

        {/* ====================================================
            PAYMENT MODE
        ==================================================== */}

        <div style={responsiveFieldStyle}>
          <label
            htmlFor="finora-payment-mode"
            style={collectionPaymentDetailsStyles.label}
          >
            Payment Mode *
          </label>

          <select
            id="finora-payment-mode"
            value={reviewData.paymentMethod || "cash"}
            onChange={(event) => handlePaymentMethodChange(event.target.value)}
            style={collectionPaymentDetailsStyles.input}
          >
            <option value="cash">Cash</option>

            <option value="upi">UPI</option>

            <option value="bank">Bank Transfer</option>

            <option value="cheque">Cheque</option>
          </select>
        </div>

        {/* ====================================================
            REFERENCE NUMBER
        ==================================================== */}

        <div style={responsiveFieldStyle}>
          <label
            htmlFor="finora-payment-reference"
            style={collectionPaymentDetailsStyles.label}
          >
            Reference No
          </label>

          <input
            id="finora-payment-reference"
            type="text"
            value={reviewData.paymentReference || ""}
            onChange={(event) => handleReferenceChange(event.target.value)}
            placeholder="Enter reference number"
            style={collectionPaymentDetailsStyles.input}
          />
        </div>

        {/* ====================================================
            REMARKS
        ==================================================== */}

                {/* PAISARULE_C135_R14_PLACEHOLDERS */}
        <style>{`
          #finora-payment-reference::placeholder,
          #finora-payment-remarks::placeholder {
            color: var(
              --finora-theme-text-primary,
              var(--text, #111827)
            ) !important;
            opacity: 1;
          }
        `}</style>
        <div style={responsiveRemarksStyle}>
          <textarea
            id="finora-payment-remarks"
            readOnly={precloseRemarksLocked}
            value={reviewData.remarks || ""}
            onChange={(event) => handleRemarksChange(event.target.value)}
            placeholder="Enter remarks"
            rows={2}
            style={responsiveTextareaStyle}
          />
        </div>

        {/* ====================================================
            FINAL COLLECTION
        ==================================================== */}

        <div style={responsiveTotalStyle}>
          <div style={collectionPaymentDetailsStyles.totalContent}>
            <span style={collectionPaymentDetailsStyles.totalLabel}>
              FINAL COLLECTION
            </span>
          </div>

          <strong style={collectionPaymentDetailsStyles.totalValue}>
            {formatCurrency(finalCollection)}
          </strong>
        </div>

        {/* ====================================================
            ACTIONS
        ==================================================== */}

                {savedCollectionPopup &&
                  recoveryConfirmation.current?.scopeKey===
                    visibleRecoveryScope && (
          <div
            role="presentation"
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 2147483000,
              background: "rgba(4, 12, 27, 0.75)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Collection Received Successfully"
              style={{
                width: "100%",
                maxWidth: 410,
                maxHeight: "calc(100vh - 32px)",
                overflowY: "auto",
                boxSizing: "border-box",
                background: "#ffffff",
                color: "#192334",
                borderRadius: 20,
                padding: 24,
                boxShadow: "0 24px 80px rgba(0,0,0,0.35)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 13,
              }}
            >
              <div style={{
                color: "#b8860b",
                fontSize: 13,
                fontWeight: 750,
                letterSpacing: 3,
              }}>
                PAISARULE
              </div>

              <div style={{
                width: 48,
                height: 2,
                borderRadius: 2,
                background: "#b8860b",
              }} />

              <div style={{
                width: 68,
                height: 68,
                borderRadius: "50%",
                border: "2px solid #16a34a",
                color: "#16a34a",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 35,
                fontWeight: 700,
              }}>
                {"\u2713"}
              </div>

              <h2 style={{
                margin: 0,
                fontSize: 21,
                fontWeight: 700,
                textAlign: "center",
              }}>
                Collection Received Successfully
              </h2>

              <div style={{
                color: "#667085",
                fontSize: 13,
                textAlign: "center",
              }}>
                Payment recorded successfully
              </div>

              <div style={{
                width: "100%",
                boxSizing: "border-box",
                padding: 16,
                borderRadius: 12,
                background: "#f2f5f8",
                textAlign: "center",
              }}>
                <div style={{
                  color: "#667085",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: 1,
                }}>
                  AMOUNT RECEIVED
                </div>

                <div style={{
                  color: "#16a34a",
                  fontSize: 30,
                  fontWeight: 750,
                  marginTop: 5,
                }}>
                  {formatCurrency(savedCollectionPopup.amount)}
                </div>

                {savedCollectionPopup.nextEmiAdjustment && (
                  <div style={{
                    color: "#15803d",
                    fontSize: 12,
                    fontWeight: 700,
                    marginTop: 5,
                  }}>
                    {formatCurrency(
                      savedCollectionPopup.nextEmiAdjustment.amount,
                    )}{" "}
                    Adjusted to Next EMI{" "}
                    {String(
                      savedCollectionPopup.nextEmiAdjustment.emiNumber,
                    ).padStart(2, "0")}
                  </div>
                )}

                {savedCollectionPopup.penalty > 0 && (
                  <div style={{
                    color: "#667085",
                    fontSize: 12,
                    marginTop: 5,
                  }}>
                    Recorded Late Fee:{" "}
                    {formatCurrency(savedCollectionPopup.penalty)}
                  </div>
                )}

                {/* PAISARULE_C137_R99_SAVED_DISCOUNT */}
                {savedCollectionPopup.discount > 0 && (
                  <div style={{
                    color: "#15803d",
                    fontSize: 13,
                    fontWeight: 700,
                    marginTop: 7,
                  }}>
                    Discount Applied:{" "}
                    {formatCurrency(savedCollectionPopup.discount)}
                  </div>
                )}
              </div>

              <div style={{
                display: "grid",
                width: "100%",
                gap: 12,
                fontSize: 13,
              }}>
                <div style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                }}>
                  <span style={{ color: "#667085" }}>Customer</span>
                  <strong>{savedCollectionPopup.customer}</strong>
                </div>

                <div style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                }}>
                  <span style={{ color: "#667085" }}>
                    Collection Number
                  </span>
                  <strong style={{ overflowWrap: "anywhere", textAlign: "right", minWidth: 0 }}>
                    {String(savedCollectionPopup.number ?? "").replace(
                      /^FIN-COL-/i,
                      "PAISA-COL-",
                    )}
                  </strong>
                </div>

                <div style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                }}>
                  <span style={{ color: "#667085" }}>
                    Payment Mode
                  </span>
                  <strong style={{ textTransform: savedCollectionPopup.paymentMode.trim().toUpperCase() === "UPI" ? "none" : "capitalize" }}>
                    {savedCollectionPopup.paymentMode.trim().toUpperCase() === "UPI" ? "UPI" : savedCollectionPopup.paymentMode}
                  </strong>
                </div>
              </div>

              {savedCollectionPopup.closed && (
                <div style={{
                  fontSize: 12,
                  color: "#15803d",
                  fontWeight: 700,
                }}>
                  Loan Closed Successfully
                </div>
              )}

              <button
                type="button"
                autoFocus
                disabled={recoveryBusy}
                onClick={() => void acknowledgeSavedPopup()}
                style={{
                  width: "100%",
                  minHeight: 46,
                  border: 0,
                  borderRadius: 11,
                  background: "#b8860b",
                  color: "#ffffff",
                  cursor: "pointer",
                  fontSize: 14,
                  fontWeight: 700,
                }}
              >
                OK
              </button>
            </div>
          </div>
        )}
        {(!savedCollectionPopup ||
          recoveryConfirmation.current?.scopeKey!==
            visibleRecoveryScope) &&
          visibleRecovery?.state!=="EMPTY" &&
          (
            visibleRecovery?.state==="PREPARED" ||
            visibleRecovery?.state==="COMMITTED" ||
            (!recoveryBusy && Boolean(recoveryError))
          ) && (

          <div
            role="presentation"
            style={{
              position:"fixed",
              inset:0,
              zIndex:2147483000,
              background:"rgba(4, 12, 27, 0.75)",
              display:"flex",
              alignItems:"center",
              justifyContent:"center",
              padding:16,
            }}
          >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Collection Recovery"
            aria-live="polite"
            style={{
              width:"100%",
              maxWidth:410,
              maxHeight:"calc(100vh - 32px)",
              overflowY:"auto",
              boxSizing:"border-box",
              background:"var(--finora-theme-surface, #ffffff)",
              color:"var(--finora-theme-text-primary, #192334)",
              borderRadius:20,
              padding:24,
              boxShadow:"0 24px 80px rgba(0,0,0,0.35)",
              display:"grid",
              gap:10,
            }}
          >

            <strong>
              Collection Recovery
            </strong>

            {recoveryBusy && (
              <div>
                Checking server recovery status...
              </div>
            )}

            {recoveryError && (
              <div role="alert">
                {recoveryError}
              </div>
            )}

            {!visibleRecovery && !recoveryBusy && (
              <div>
                New collections are blocked until
                server recovery status is confirmed.
              </div>
            )}

            {visibleRecovery?.state==="PREPARED" && (
              <>
                <strong>
                  Pending Collection
                </strong>

                <div>
                  This payment has not been confirmed
                  as committed. Review it before
                  resuming or cancelling.
                </div>

                <div>
                  Loan ID: {visibleRecovery.request.loanId}
                </div>

                <div>
                  Receipt Date: {visibleRecovery.request.receiptDate}
                </div>

                <div>
                  Payment: {formatCurrency(
                    visibleRecovery.request.cashReceived
                  )}
                </div>

                <div>
                  Discount: {formatCurrency(
                    visibleRecovery.request.discountAmount
                  )}
                </div>

                <div>
                  Late Fee: {formatCurrency(
                    visibleRecovery.request.penaltyReceived
                  )}
                </div>

                <div>
                  Manual Principal: {formatCurrency(
                    visibleRecovery.request.manualPrincipalAmount
                  )}
                </div>

                <div>
                  EMI: {
                    visibleRecovery.request.selectedEmiNumbers.join(", ")
                    || "--"
                  }
                </div>

                <div>
                  Mode: {visibleRecovery.request.mode}
                </div>

                <button
                  type="button"
                  disabled={recoveryBusy || saving}
                  style={responsiveSaveButtonStyle}
                  onClick={() =>
                    void executeRecoveryAction("RESUME")
                  }
                >
                  RESUME COLLECTION
                </button>

                <button
                  type="button"
                  disabled={recoveryBusy || saving}
                  style={{
                    minHeight:40,
                    border:"1px solid currentColor",
                    borderRadius:8,
                    background:"transparent",
                    color:"inherit",
                    cursor:"pointer",
                  }}
                  onClick={() =>
                    void executeRecoveryAction("CANCEL")
                  }
                >
                  CANCEL PENDING COLLECTION
                </button>
              </>
            )}

            {visibleRecovery?.state==="COMMITTED" && (
              <>
                <strong>
                  Collection Recovered Successfully
                </strong>

                <div>
                  This collection is already saved.
                  Do not collect this payment again.
                </div>

                <div>
                  Customer: {
                    String(
                      visibleRecovery.collection.customerName
                      ?? "--"
                    )
                  }
                </div>

                <div>
                  Loan: {
                    String(
                      visibleRecovery.collection.loanNumber
                      ?? visibleRecovery.request.loanId
                    )
                  }
                </div>

                <div>
                  Collection No: {
                    String(
                      visibleRecovery.collection.collectionNumber
                    )
                  }
                </div>

                <div>
                  Receipt No: {
                    String(
                      visibleRecovery.collection.receiptNumber
                    )
                  }
                </div>

                <div>
                  Date: {visibleRecovery.request.receiptDate}
                </div>

                <div>
                  Amount Received: {formatCurrency(
                    visibleRecovery.request.cashReceived
                  )}
                </div>

                <div>
                  Discount: {formatCurrency(
                    visibleRecovery.request.discountAmount
                  )}
                </div>

                <div>
                  Outstanding: {formatCurrency(
                    Number(
                      visibleRecovery.collection.outstandingBalance
                    )
                  )}
                </div>


                <button
                  type="button"
                  disabled={recoveryBusy || saving}
                  style={responsiveSaveButtonStyle}
                  onClick={() =>
                    void executeRecoveryAction("ACKNOWLEDGE")
                  }
                >
                  ACKNOWLEDGE RECEIPT
                </button>
              </>
            )}

            <button
              type="button"
              disabled={recoveryBusy || saving}
              style={{
                minHeight:36,
                border:"1px solid currentColor",
                borderRadius:8,
                background:"transparent",
                color:"inherit",
                cursor:"pointer",
              }}
              onClick={() =>
                void refreshDurableRecovery()
              }
            >
              REFRESH RECOVERY STATUS
            </button>

          </section>
          </div>
        )}

        <div style={responsiveActionsStyle}>
          <button
            type="button"
            disabled={saving || recoveryBlocksSave || manualMinimumBlocked || precloseQuoteBlocked || !refreshReady || !collectionDateLedgerReady}
            aria-disabled={saving || recoveryBlocksSave || manualMinimumBlocked || precloseQuoteBlocked || !refreshReady || !collectionDateLedgerReady}
            title={
              manualMinimumBlocked
                ? "Minimum Collection Amount required"
                : precloseQuoteBlocked
                  ? "Waiting for verified Preclose quotation"
                  : undefined
            }
            onClick={() => void handleSaveCollection(false)}
            style={{
              ...responsiveSaveButtonStyle,
              ...((manualMinimumBlocked || precloseQuoteBlocked)
                ? {
                    opacity: 1,
                    cursor: "not-allowed",
                  }
                : {}),
            }}
          >
            {saving ? "SAVING..." : !refreshReady ? "REFRESHING..." : "SAVE COLLECTION"}
          </button>
        </div>
      </div>
    </section>
  );
}

// ============================================================
// END
// ============================================================
