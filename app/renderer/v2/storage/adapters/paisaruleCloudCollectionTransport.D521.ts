
import {
  getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

const ORIGIN="https://paisarule.com";
const PREFIX="/owner/storage/collections/";

const UUID=
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const MAX_REQUEST_BYTES=32768;
const MAX_RESPONSE_BYTES=2162688;

type Scope=Readonly<{
  ownerId:string;
  businessId:string;
  branchId:string;
  binding:string;
  revision:number;
}>;

type JsonObject=Record<string,unknown>;

export type CollectionSaveInput=Readonly<{
  requestId:string;
  loanId:string;
  expectedRevision:string;
  mode:"EMI"|"MANUAL"|"WAIVER"|"PRECLOSE"|"MATURITY";
  receiptDate:string;
  selectedEmiNumbers:number[];
  cashReceived:number;
  penaltyReceived:number;
  discountAmount:number;
  manualPrincipalAmount:number;
  paymentMethod:string;
  paymentReference:string;
  remarks:string;
}>;

type Operation="save"|"list"|"recover"|"quote";

export type CollectionRecoveryCommand=
  | {operation:"DISCOVER"}
  | {
      operation:"PREPARE";
      request:CollectionSaveInput;
    }
  | {
      operation:"CANCEL";
      requestId:string;
    }
  | {
      operation:"ACKNOWLEDGE";
      requestId:string;
      collectionId:string;
    };

function recoveryRequest(value:unknown):JsonObject{

  const request=object(value);

  check(
    typeof request.requestId==="string" &&
    UUID.test(request.requestId) &&
    typeof request.loanId==="string" &&
    UUID.test(request.loanId) &&
    typeof request.expectedRevision==="string" &&
    /^[1-9][0-9]*$/.test(request.expectedRevision) &&
    validDate(request.receiptDate) &&
    ["EMI","MANUAL","WAIVER","PRECLOSE","MATURITY"]
      .includes(String(request.mode)) &&
    Array.isArray(request.selectedEmiNumbers) &&
    request.selectedEmiNumbers.length<=999 &&
    request.selectedEmiNumbers.every(
      n=>Number.isSafeInteger(n) && n>0
    ) &&
    new Set(request.selectedEmiNumbers).size===
      request.selectedEmiNumbers.length &&
    validMoney(request.cashReceived) &&
    validMoney(request.penaltyReceived) &&
    validMoney(request.discountAmount) &&
    validMoney(request.manualPrincipalAmount) &&
    ["cash","upi","bank","cheque"]
      .includes(String(request.paymentMethod)) &&
    typeof request.paymentReference==="string" &&
    request.paymentReference.length<=200 &&
    typeof request.remarks==="string" &&
    request.remarks.length<=2000,
    "COLLECTION_RECOVERY_REQUEST_INVALID"
  );

  return request;
}

function recoveryIntent(value:unknown):JsonObject{

  const intent=object(value);
  const request=recoveryRequest(intent.request);

  check(
    intent.requestId===request.requestId &&
    intent.loanId===request.loanId &&
    ["PREPARED","COMMITTED","CANCELLED"]
      .includes(String(intent.state)) &&
    (
      intent.state==="COMMITTED"
        ? typeof intent.collectionId==="string" &&
          UUID.test(intent.collectionId)
        : intent.collectionId===null
    ),
    "COLLECTION_RECOVERY_INTENT_INVALID"
  );

  return intent;
}

function sameRecoveryRequest(
  actual:JsonObject,
  expected:JsonObject
):boolean{

  const keys=Object.keys(expected);

  return Object.keys(actual).length===keys.length &&
    keys.every(key=>
      JSON.stringify(actual[key])===
      JSON.stringify(expected[key])
    );
}

function validateRecoveryResponse(
  data:JsonObject,
  input:JsonObject
){

  check(
    data.operation===input.operation,
    "COLLECTION_RECOVERY_COMMAND_MISMATCH"
  );

  switch(input.operation){

    case "DISCOVER": {

      check(
        typeof data.found==="boolean",
        "COLLECTION_DISCOVERY_INVALID"
      );

      if(!data.found){

        check(
          data.intent===null &&
          data.collection===null,
          "COLLECTION_DISCOVERY_EMPTY_INVALID"
        );

        return;
      }

      const intent=recoveryIntent(data.intent);

      if(intent.state==="PREPARED"){

        check(
          data.collection===null,
          "PREPARED_COLLECTION_RECEIPT_INVALID"
        );

      }else{

        check(
          intent.state==="COMMITTED",
          "COLLECTION_DISCOVERY_STATE_INVALID"
        );

        const row=validateCollection(data.collection);

        check(
          row.id===intent.collectionId &&
          row.loanId===intent.loanId,
          "COLLECTION_DISCOVERY_RECEIPT_MISMATCH"
        );
      }

      return;
    }

    case "PREPARE": {

      const intent=recoveryIntent(data.intent);

      check(
        typeof data.alreadyPrepared==="boolean" &&
        sameRecoveryRequest(
          recoveryRequest(intent.request),
          recoveryRequest(input.request)
        ),
        "COLLECTION_PREPARE_MISMATCH"
      );

      return;
    }

    case "CANCEL": {

      const intent=recoveryIntent(data.intent);

      check(
        intent.requestId===input.requestId &&
        intent.state==="CANCELLED",
        "COLLECTION_CANCEL_MISMATCH"
      );

      return;
    }

    case "ACKNOWLEDGE":

      check(
        data.acknowledged===true &&
        data.requestId===input.requestId &&
        data.collectionId===input.collectionId &&
        typeof data.acknowledgedAt==="string" &&
        Number.isFinite(
          Date.parse(data.acknowledgedAt)
        ),
        "COLLECTION_ACKNOWLEDGEMENT_MISMATCH"
      );

      return;

    default:

      throw Error(
        "COLLECTION_RECOVERY_COMMAND_INVALID"
      );
  }
}

type Dependencies={
  getScope():Scope|null;
  getOrigin():string;
  fetchRequest:typeof fetch;
  timeoutMs?:number;
};

function check(value:unknown,message:string):asserts value{

  if(!value){
    throw Error(message);
  }
}

function object(value:unknown):JsonObject{

  check(
    value!==null &&
    typeof value==="object" &&
    !Array.isArray(value),
    "COLLECTION_RESPONSE_OBJECT_REQUIRED"
  );

  return value as JsonObject;
}

function validMoney(value:unknown):value is number{

  if(
    typeof value!=="number" ||
    !Number.isFinite(value) ||
    value<0
  ){
    return false;
  }

  const cents=Math.round(value*100);

  return Number.isSafeInteger(cents) &&
    Math.abs(value*100-cents)<0.000001;
}

function sameScope(
  before:Scope,
  after:Scope|null
):boolean{

  return !!after &&
    before.ownerId===after.ownerId &&
    before.businessId===after.businessId &&
    before.branchId===after.branchId &&
    before.binding===after.binding &&
    before.revision===after.revision;
}

function validDate(value:unknown):boolean{

  if(
    typeof value!=="string" ||
    !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)
  ){
    return false;
  }

  const date=new Date(value+"T00:00:00.000Z");

  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0,10)===value;
}

function validateCollection(value:unknown):JsonObject{

  const row=object(value);

  check(
    typeof row.id==="string" &&
    UUID.test(row.id) &&
    typeof row.loanId==="string" &&
    UUID.test(row.loanId) &&
    typeof row.receiptNumber==="string" &&
    /^PAISA-RCP-[0-9]{6}-[0-9]{3}-[0-9]{3}$/
      .test(row.receiptNumber) &&
    validDate(row.receiptDate) &&
    validMoney(row.paymentAmount) &&
    validMoney(row.discountAmount),
    "INVALID_CLOUD_COLLECTION_RECORD"
  );

  const receipt=object(row.receiptSnapshot);

  check(
    receipt.version===1 &&
    receipt.amountReceived===row.paymentAmount &&
    receipt.discountAmount===row.discountAmount &&
    validMoney(receipt.remainingOutstanding),
    "COLLECTION_RECEIPT_MISMATCH"
  );

  return row;
}

async function readResponse(
  response:Response
):Promise<JsonObject>{

  check(
    !response.redirected &&
    response.headers.get("content-type")
      ?.split(";")[0].trim().toLowerCase()
      ==="application/json" &&
    response.body,
    "INVALID_COLLECTION_HTTP_RESPONSE"
  );

  const length=response.headers.get("content-length");

  if(length!==null){

    check(
      /^[0-9]+$/.test(length) &&
      Number(length)<=MAX_RESPONSE_BYTES,
      "COLLECTION_RESPONSE_LIMIT"
    );
  }

  const reader=response.body.getReader();

  const decoder=new TextDecoder(
    "utf-8",{fatal:true}
  );

  let size=0;
  let text="";

  try{

    while(true){

      const item=await reader.read();

      if(item.done){
        break;
      }

      size+=item.value.byteLength;

      check(
        size<=MAX_RESPONSE_BYTES,
        "COLLECTION_RESPONSE_LIMIT"
      );

      text+=decoder.decode(
        item.value,{stream:true}
      );
    }

    text+=decoder.decode();

    return object(JSON.parse(text));

  }catch(error){

    void reader.cancel().catch(()=>{});

    throw error;

  }finally{

    reader.releaseLock();
  }
}

export function createCloudCollectionTransport(
  dependencies:Dependencies
){

  async function request(
    operation:Operation,
    input:JsonObject,
    externalSignal?:AbortSignal
  ){

    check(
      dependencies.getOrigin()===ORIGIN,
      "COLLECTION_ORIGIN_REQUIRED"
    );

    const scope=dependencies.getScope();

    check(
      scope &&
      UUID.test(scope.ownerId) &&
      UUID.test(scope.businessId) &&
      UUID.test(scope.branchId) &&
      /^[a-f0-9]{64}$/.test(scope.binding) &&
      Number.isSafeInteger(scope.revision) &&
      scope.revision>=0,
      "COLLECTION_SCOPE_REQUIRED"
    );

    const snapshot=Object.freeze({...scope});

    const body=JSON.stringify(input);

    check(
      new TextEncoder().encode(body).byteLength
        <=MAX_REQUEST_BYTES,
      "COLLECTION_REQUEST_LIMIT"
    );

    const controller=new AbortController();

    const abort=()=>controller.abort();

    externalSignal?.addEventListener(
      "abort",abort,{once:true}
    );

    if(externalSignal?.aborted){
      controller.abort();
    }

    const timer=setTimeout(
      abort,
      dependencies.timeoutMs ?? 45000
    );

    let dispatched=false;

    try{

      check(
        !controller.signal.aborted &&
        sameScope(snapshot,dependencies.getScope()) &&
        dependencies.getOrigin()===ORIGIN,
        "COLLECTION_CONTEXT_CHANGED"
      );

      dispatched=true;

      const response=await dependencies.fetchRequest(
        ORIGIN+PREFIX+operation,
        {
          method:"POST",
          credentials:"same-origin",
          cache:"no-store",
          redirect:"error",
          referrerPolicy:"no-referrer",
          headers:{
            "Content-Type":"application/json",
            "X-Paisarule-Session-Binding":
              snapshot.binding
          },
          body,
          signal:controller.signal
        }
      );

      check(
        [200,201,400,401,403,404,409,413,503]
          .includes(response.status),
        "UNEXPECTED_COLLECTION_STATUS"
      );

      const data=await readResponse(response);

      check(
        !controller.signal.aborted &&
        sameScope(snapshot,dependencies.getScope()) &&
        dependencies.getOrigin()===ORIGIN,
        "COLLECTION_CONTEXT_CHANGED"
      );

      if(operation==="save" && response.status===503){

        throw Error(
          "COLLECTION_RECONCILIATION_REQUIRED"
        );
      }

      if(response.status!==200 &&
         response.status!==201){

        check(
          data.success===false &&
          typeof data.error==="string" &&
          /^[A-Z0-9_]{1,100}$/.test(data.error),
          "INVALID_COLLECTION_ERROR_RESPONSE"
        );

        return {
          httpStatus:response.status,
          data
        };
      }

      check(
        data.success===true,
        "COLLECTION_SUCCESS_REQUIRED"
      );

      if(operation==="save"){

        check(
          data.status==="COMMITTED" &&
          data.requestId===input.requestId &&
          typeof data.replayed==="boolean" &&
          response.status===(data.replayed?200:201),
          "COLLECTION_COMMIT_CONFIRMATION_INVALID"
        );

        const row=validateCollection(
          data.collection
        );

        check(
          row.loanId===input.loanId &&
          row.receiptDate===input.receiptDate &&
          row.paymentAmount===input.cashReceived &&
          row.discountAmount===input.discountAmount &&
          row.paymentMethod===input.paymentMethod &&
          row.paymentReference===
            String(input.paymentReference).trim() &&
          row.remarks===
            String(input.remarks).trim(),
          "COLLECTION_COMMIT_RECONCILIATION_FAILED"
        );

      }else if(operation==="list"){

        check(
          response.status===200 &&
          data.page===input.page &&
          data.pageSize===input.pageSize &&
          typeof data.total==="number" &&
          Number.isSafeInteger(data.total) &&
          data.total>=0 &&
          Array.isArray(data.collections),
          "COLLECTION_LIST_INVALID"
        );

        const page=input.page as number;
        const pageSize=input.pageSize as number;

        check(
          data.collections.length===Math.min(
            pageSize,
            Math.max(
              0,
              data.total-(page-1)*pageSize
            )
          ),
          "COLLECTION_LIST_COUNT_MISMATCH"
        );

        const ids=new Set<unknown>();

        for(const item of data.collections){

          const row=validateCollection(item);

          check(
            !ids.has(row.id),
            "DUPLICATE_COLLECTION_RECORD"
          );

          ids.add(row.id);
        }

      }else if(
        operation==="quote" &&
        input.mode==="CONTEXT"
      ){

        const q=object(data.quote);

        const loanNumber=String(q.loanNumber ?? "");
        const match=/^PAISA-LOAN-(\d{6})-(\d{3})$/
          .exec(loanNumber);

        const receipt=String(q.receiptNumber ?? "");
        const collection=String(q.collectionNumber ?? "");

        const minimum=String(q.minimumCollectionDate ?? "");
        const maximum=String(q.maximumCollectionDate ?? "");
        const loanDate=String(q.loanDate ?? "");

        const prefix=match
          ? "PAISA-RCP-"+match[1]+"-"+match[2]+"-"
          : "";

        check(
          response.status===200 &&
          q.mode==="CONTEXT" &&
          q.loanId===input.loanId &&
          q.previewOnly===true &&
          typeof q.customerId==="string" &&
          q.customerId.length>0 &&
          typeof q.revision==="string" &&
          /^[1-9][0-9]*$/.test(q.revision) &&
          validDate(q.serverDate) &&
          validDate(q.loanDate) &&
          validDate(q.minimumCollectionDate) &&
          maximum===q.serverDate &&
          minimum>=loanDate &&
          minimum<=maximum &&
          (
            q.latestCollectionDate===null
              ? minimum===loanDate
              : validDate(q.latestCollectionDate) &&
                q.latestCollectionDate===minimum
          ) &&
          Boolean(match) &&
          receipt.startsWith(prefix) &&
          /^\d{3}$/.test(receipt.slice(prefix.length)) &&
          Number(receipt.slice(prefix.length))>0 &&
          collection===receipt.replace(
            "PAISA-RCP-","PAISA-COL-"
          ),
          "COLLECTION_CONTEXT_INVALID"
        );

      }else if(operation==="quote"){

        const quote=object(data.quote);

        check(
          response.status===200 &&
          quote.loanId===input.loanId &&
          quote.mode===input.mode &&
          quote.receiptDate===input.receiptDate &&
          quote.requestedDiscount===input.discountAmount &&
          JSON.stringify(quote.selectedEmiNumbers)===
            JSON.stringify(input.selectedEmiNumbers) &&
          typeof quote.revision==="string" &&
          /^[1-9][0-9]*$/.test(quote.revision) &&
          validDate(quote.serverDate) &&
          validDate(quote.minimumCollectionDate) &&
          quote.principalWaiver===0,
          "COLLECTION_QUOTE_INVALID"
        );

        for(const field of [
          "outstanding",
          "maximumDiscount",
          "protectedPrincipal",
          "cashReceived",
          "totalPayable",
          "penaltyAmount",
          "penaltyReceived"
        ]){

          check(
            validMoney(quote[field]),
            "COLLECTION_QUOTE_AMOUNT_INVALID"
          );
        }

        // PAISARULE_R88H13T3A_DAILY_CLOSING_RESPONSE
        if(input.mode==="DAILY_CLOSING"){
          check(
            quote.previewOnly===true &&
            quote.collectionDate===input.receiptDate &&
            typeof quote.totalPayable==="number" &&
            Number.isSafeInteger(quote.totalPayable) &&
            quote.totalPayable>0 &&
            quote.cashReceived===quote.totalPayable &&
            quote.minimumCash===quote.totalPayable &&
            quote.maximumCash===quote.totalPayable &&
            quote.requiredCash===quote.totalPayable &&
            quote.maximumDiscount===0 &&
            quote.requestedDiscount===0 &&
            quote.remainingOutstanding===0 &&
            quote.penaltyAmount===quote.penaltyReceived &&
            validMoney(quote.futureInterestSaving) &&
            validDate(quote.maximumCollectionDate) &&
            String(input.receiptDate)>=
              String(quote.minimumCollectionDate) &&
            String(input.receiptDate)<=
              String(quote.maximumCollectionDate),
            "DAILY_CLOSING_QUOTE_INVALID"
          );
        }

        if(input.mode==="MANUAL"){

          check(
            validMoney(quote.minimumCash) &&
            validMoney(quote.emiWaiver) &&
            validMoney(quote.penaltyWaiver) &&
            Number(quote.maximumDiscount)>=
              Number(input.discountAmount) &&
            Math.round(Number(quote.emiWaiver)*100)+
              Math.round(Number(quote.penaltyWaiver)*100)===
              Math.round(Number(input.discountAmount)*100) &&
            quote.cashReceived===input.cashReceived &&
            quote.manualPrincipalAmount===
              input.manualPrincipalAmount &&
            validMoney(quote.remainingOutstanding) &&
            validMoney(quote.futureInterestSaving) &&
            validMoney(quote.emiReceived) &&
            Math.round(Number(quote.cashReceived)*100)===
              Math.round(Number(quote.emiReceived)*100)+
              Math.round(Number(quote.penaltyReceived)*100)+
              Math.round(Number(quote.manualPrincipalAmount)*100) &&
            Math.round(Number(quote.outstanding)*100)-
              Math.round(Number(quote.remainingOutstanding)*100)===
              Math.round(Number(quote.cashReceived)*100)-
              Math.round(Number(quote.penaltyReceived)*100)+
              Math.round(Number(quote.futureInterestSaving)*100)+ Math.round(Number(quote.emiWaiver)*100),
            "MANUAL_QUOTE_RECONCILIATION_FAILED"
          );

        }else{

          check(
            validMoney(quote.minimumCash),
            "COLLECTION_MINIMUM_CASH_INVALID"
          );
        }

        if(input.mode==="PRECLOSE"){

          check(

            validMoney(quote.futureInterestSaving) &&
            validMoney(quote.maximumExtraAmount) &&
            validMoney(quote.extraAmount) &&
            validMoney(quote.normalTotalPayable) &&
            validMoney(quote.requiredCash) &&
            validMoney(quote.maximumCash) &&
            validMoney(quote.emiWaiver) &&
            validMoney(quote.penaltyWaiver) &&

            Number(quote.extraAmount)<=
              Number(quote.maximumExtraAmount) &&

            Number(quote.cashReceived)<=
              Number(quote.maximumCash) &&

            (
              input.cashReceived===undefined ||
              quote.cashReceived===input.cashReceived
            ) &&

            Math.round(Number(quote.requiredCash)*100)+
              Math.round(Number(quote.extraAmount)*100)===
              Math.round(Number(quote.cashReceived)*100) &&

            Math.round(Number(quote.emiWaiver)*100)+
              Math.round(Number(quote.penaltyWaiver)*100)===
              Math.round(Number(input.discountAmount)*100) &&

            quote.remainingOutstanding===0,

            "PRECLOSE_QUOTE_RECONCILIATION_FAILED"
          );
        }

        check(
          Math.round(Number(quote.totalPayable)*100)-
          Math.round(Number(input.discountAmount)*100)===
            Math.round(Number(quote.cashReceived)*100) &&
          Number(quote.maximumDiscount)>=
            Number(input.discountAmount) &&
          Number(quote.cashReceived)>=
            Number(quote.protectedPrincipal),
          "COLLECTION_QUOTE_RECONCILIATION_FAILED"
        );

      }else if(
        operation==="recover" &&
        typeof input.operation==="string"
      ){

        check(
          response.status===200,
          "COLLECTION_RECOVERY_STATUS_INVALID"
        );

        validateRecoveryResponse(data,input);

      }else{

        check(
          response.status===200 &&
          data.requestId===input.requestId &&
          typeof data.found==="boolean",
          "COLLECTION_RECOVERY_INVALID"
        );

        if(data.found){

          validateCollection(data.collection);

        }else{

          check(
            data.collection===null,
            "COLLECTION_RECOVERY_MISMATCH"
          );
        }
      }

      return {
        httpStatus:response.status,
        data
      };

    }catch(error){

      if(operation==="save" && dispatched){

        throw Error(
          "COLLECTION_SAVE_OUTCOME_UNKNOWN"
        );
      }

      throw error;

    }finally{

      clearTimeout(timer);

      externalSignal?.removeEventListener(
        "abort",abort
      );
    }
  }

  return Object.freeze({

    save(
      input:CollectionSaveInput,
      signal?:AbortSignal
    ){

      check(
        UUID.test(input.requestId) &&
        UUID.test(input.loanId) &&
        /^[1-9][0-9]*$/.test(input.expectedRevision) &&
        validDate(input.receiptDate) &&
        ["EMI","MANUAL","WAIVER","PRECLOSE","MATURITY"]
          .includes(input.mode) &&
        Array.isArray(input.selectedEmiNumbers) &&
        input.selectedEmiNumbers.length<=999 &&
        input.selectedEmiNumbers.every(
          n=>Number.isSafeInteger(n) && n>0
        ) &&
        new Set(input.selectedEmiNumbers).size===
          input.selectedEmiNumbers.length &&
        validMoney(input.cashReceived) &&
        validMoney(input.penaltyReceived) &&
        validMoney(input.discountAmount) &&
        validMoney(input.manualPrincipalAmount) &&
        ["cash","upi","bank","cheque"]
          .includes(input.paymentMethod) &&
        typeof input.paymentReference==="string" &&
        input.paymentReference.length<=200 &&
        typeof input.remarks==="string" &&
        input.remarks.length<=2000,
        "INVALID_COLLECTION_SAVE_INPUT"
      );

      return request(
        "save",
        {
          requestId:input.requestId,
          loanId:input.loanId,
          expectedRevision:input.expectedRevision,
          mode:input.mode,
          receiptDate:input.receiptDate,
          selectedEmiNumbers:[
            ...input.selectedEmiNumbers
          ],
          cashReceived:input.cashReceived,
          penaltyReceived:input.penaltyReceived,
          discountAmount:input.discountAmount,
          manualPrincipalAmount:
            input.manualPrincipalAmount,

          paymentMethod:input.paymentMethod,

          paymentReference:
            input.paymentReference,

          remarks:input.remarks
        },
        signal
      );
    },

    list(
      input:{page:number;pageSize:number},
      signal?:AbortSignal
    ){

      check(
        Number.isSafeInteger(input.page) &&
        input.page>=1 &&
        input.page<=100000 &&
        Number.isSafeInteger(input.pageSize) &&
        input.pageSize>=1 &&
        input.pageSize<=25,
        "INVALID_COLLECTION_PAGINATION"
      );

      return request(
        "list",
        {
          page:input.page,
          pageSize:input.pageSize
        },
        signal
      );
    },


    context(
      loanId:string,
      signal?:AbortSignal
    ){

      check(
        UUID.test(loanId),
        "INVALID_COLLECTION_CONTEXT_LOAN"
      );

      return request(
        "quote",
        {
          mode:"CONTEXT",
          loanId
        },
        signal
      );
    },

    quote(
      input:{
        loanId:string;
        receiptDate:string;
        mode:"EMI"|"WAIVER"|"PRECLOSE"|"MATURITY"|"MANUAL"|"DAILY_CLOSING";
        cashReceived?:number;
        manualPrincipalAmount?:number;
        selectedEmiNumbers:number[];
        discountAmount:number;
      },
      signal?:AbortSignal
    ){

      check(
        UUID.test(input.loanId) &&
        validDate(input.receiptDate) &&
        ["EMI","WAIVER","PRECLOSE","MATURITY","MANUAL","DAILY_CLOSING"]
          .includes(input.mode) &&
        Array.isArray(input.selectedEmiNumbers) &&
        input.selectedEmiNumbers.length<=999 &&
        input.selectedEmiNumbers.every(
          n=>Number.isSafeInteger(n) && n>0
        ) &&
        new Set(input.selectedEmiNumbers).size===
          input.selectedEmiNumbers.length &&
        validMoney(input.discountAmount),
        "INVALID_COLLECTION_QUOTE_INPUT"
      );

      // PAISARULE_R88H13T3A_DAILY_CLOSING_INPUT
      if(input.mode==="DAILY_CLOSING"){
        check(
          input.discountAmount===0 &&
          input.selectedEmiNumbers.length===0 &&
          input.cashReceived===undefined &&
          input.manualPrincipalAmount===undefined,
          "INVALID_DAILY_CLOSING_QUOTE_INPUT"
        );
      }

      if(input.mode==="MANUAL"){

        check(
          validMoney(input.cashReceived) &&
          input.cashReceived>0 &&
          validMoney(input.manualPrincipalAmount) &&
          input.manualPrincipalAmount<=input.cashReceived &&
          validMoney(input.discountAmount) && input.selectedEmiNumbers.length===0,
          "INVALID_MANUAL_QUOTE_INPUT"
        );

      }else if(input.mode==="PRECLOSE"){

        check(
          input.manualPrincipalAmount===undefined &&
          input.selectedEmiNumbers.length===0 &&
          (
            input.cashReceived===undefined ||
            validMoney(input.cashReceived)
          ),
          "INVALID_PRECLOSE_QUOTE_INPUT"
        );

      }else{

        check(
          input.cashReceived===undefined &&
          input.manualPrincipalAmount===undefined,
          "UNEXPECTED_MANUAL_QUOTE_FIELDS"
        );
      }

      return request(
        "quote",
        {
          loanId:input.loanId,
          receiptDate:input.receiptDate,
          mode:input.mode,
          selectedEmiNumbers:[
            ...input.selectedEmiNumbers
          ],
          discountAmount:input.discountAmount,

          ...(input.mode==="PRECLOSE" &&
              input.cashReceived!==undefined
            ? {cashReceived:input.cashReceived}
            : {}),

          ...(input.mode==="MANUAL"
            ? {
                cashReceived:input.cashReceived,
                manualPrincipalAmount:
                  input.manualPrincipalAmount
              }
            : {})
        },
        signal
      );
    },

    recoveryCommand(
      command:CollectionRecoveryCommand,
      signal?:AbortSignal
    ){

      switch(command.operation){

        case "DISCOVER":
          break;

        case "PREPARE":
          recoveryRequest(command.request);
          break;

        case "CANCEL":

          check(
            UUID.test(command.requestId),
            "INVALID_COLLECTION_REQUEST_ID"
          );

          break;

        case "ACKNOWLEDGE":

          check(
            UUID.test(command.requestId) &&
            UUID.test(command.collectionId),
            "INVALID_COLLECTION_ACK_IDENTITY"
          );

          break;

        default:

          throw Error(
            "INVALID_COLLECTION_RECOVERY_COMMAND"
          );
      }

      return request(
        "recover",
        {...command},
        signal
      );
    },

    recover(
      requestId:string,
      signal?:AbortSignal
    ){

      check(
        UUID.test(requestId),
        "INVALID_COLLECTION_REQUEST_ID"
      );

      return request(
        "recover",
        {requestId},
        signal
      );
    }
  });
}

export function createVerifiedCollectionTransport(){

  return createCloudCollectionTransport({

    getScope:
      getPaisaruleVerifiedNumberingScope,

    getOrigin:
      ()=>window.location.origin,

    fetchRequest:
      (input,init)=>globalThis.fetch(input,init),

    timeoutMs:45000
  });
}
