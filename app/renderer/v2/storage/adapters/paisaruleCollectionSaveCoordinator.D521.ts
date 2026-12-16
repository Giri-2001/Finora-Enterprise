
import {
    createVerifiedCollectionTransport,
    type CollectionSaveInput
} from "./paisaruleCloudCollectionTransport.D521";

import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

type RecordData=Record<string,unknown>;

type FormInput=Omit<
    CollectionSaveInput,
    "requestId"|"expectedRevision"
> & {
    displayedOutstanding:number;
};

let busy=false;

export type CollectionRecoveryState=
    | {state:"EMPTY"}
    | {
        state:"PREPARED";
        request:CollectionSaveInput;
      }
    | {
        state:"COMMITTED";
        request:CollectionSaveInput;
        collection:RecordData;
      };

function assertScope(key:string){

    check(
        scopeKey()===key,
        "COLLECTION_SCOPE_CHANGED"
    );
}

function successful(
    result:{
        httpStatus:number;
        data:RecordData;
    }
){

    check(
        result.httpStatus===200 &&
        result.data.success===true,
        String(
            result.data.error ??
            "COLLECTION_RECOVERY_UNAVAILABLE"
        )
    );

    return result.data;
}

async function discover(
    transport:ReturnType<
        typeof createVerifiedCollectionTransport
    >,
    key:string
):Promise<CollectionRecoveryState>{

    assertScope(key);

    const data=successful(
        await transport.recoveryCommand({
            operation:"DISCOVER"
        })
    );

    assertScope(key);

    if(data.found===false){

        return {state:"EMPTY"};
    }

    check(
        data.found===true,
        "COLLECTION_DISCOVERY_INVALID"
    );

    const intent=object(data.intent);

    const request=object(
        intent.request
    ) as unknown as CollectionSaveInput;

    if(intent.state==="PREPARED"){

        return {
            state:"PREPARED",
            request
        };
    }

    check(
        intent.state==="COMMITTED",
        "COLLECTION_DISCOVERY_STATE_INVALID"
    );

    const collection=checkedRecord(
        data.collection,
        request
    );

    check(
        collection.id===intent.collectionId,
        "COLLECTION_DISCOVERY_RECEIPT_MISMATCH"
    );

    return {
        state:"COMMITTED",
        request,
        collection
    };
}

export async function discoverCloudCollectionRecovery()
    :Promise<CollectionRecoveryState>{

    const key=scopeKey();

    return discover(
        createVerifiedCollectionTransport(),
        key
    );
}

export async function resumeCloudCollectionRecovery(
    expectedRequestId:string,
    expectedScopeKey:string
):Promise<CollectionRecoveryState>{

    check(!busy,"COLLECTION_SAVE_ALREADY_RUNNING");

    busy=true;

    try{

        const key=scopeKey();

        const transport=
            createVerifiedCollectionTransport();

        const previous=await discover(
            transport,key
        );

        check(
            key===expectedScopeKey &&
            previous.state!=="EMPTY" &&
            previous.request.requestId===expectedRequestId,
            "COLLECTION_RESUME_IDENTITY_CHANGED"
        );

        if(previous.state!=="PREPARED"){

            return previous;
        }

        // Explicit Owner action only.
        // Reuse exact server-stored request.
        // No fresh UUID and no automatic retry.

        assertScope(key);

        const result=await transport.save(
            previous.request
        );

        assertScope(key);

        check(
            (
                result.httpStatus===200 ||
                result.httpStatus===201
            ) &&
            result.data.success===true,
            String(
                result.data.error ??
                "COLLECTION_SAVE_NOT_CONFIRMED"
            )
        );

        return {
            state:"COMMITTED",
            request:previous.request,
            collection:checkedRecord(
                result.data.collection,
                previous.request
            )
        };

    }finally{

        busy=false;
    }
}

export async function cancelCloudCollectionRecovery(
    requestId:string,
    expectedScopeKey:string
):Promise<void>{

    check(!busy,"COLLECTION_SAVE_ALREADY_RUNNING");

    busy=true;

    try{

        const key=scopeKey();

        const transport=
            createVerifiedCollectionTransport();

        const previous=await discover(
            transport,key
        );

        check(
            key===expectedScopeKey &&
            previous.state==="PREPARED" &&
            previous.request.requestId===requestId,
            "COLLECTION_CANCEL_STATE_CHANGED"
        );

        assertScope(key);

        successful(
            await transport.recoveryCommand({

                operation:"CANCEL",

                requestId
            })
        );

        assertScope(key);

    }finally{

        busy=false;
    }
}

export async function acknowledgeCloudCollectionRecovery(
    requestId:string,
    collectionId:string,
    expectedScopeKey:string
):Promise<void>{

    check(!busy,"COLLECTION_SAVE_ALREADY_RUNNING");

    busy=true;

    try{

        const key=scopeKey();

        const transport=
            createVerifiedCollectionTransport();

        check(
            key===expectedScopeKey,
            "COLLECTION_ACK_SCOPE_CHANGED"
        );

        assertScope(key);

        successful(
            await transport.recoveryCommand({

                operation:"ACKNOWLEDGE",

                requestId,

                collectionId
            })
        );

        assertScope(key);

    }finally{

        busy=false;
    }
}

function check(
    value:unknown,
    message:string
):asserts value{

    if(!value){
        throw Error(message);
    }
}

function object(
    value:unknown
):RecordData{

    check(
        value!==null &&
        typeof value==="object" &&
        !Array.isArray(value),
        "INVALID_COLLECTION_SERVER_RECORD"
    );

    return value as RecordData;
}

export function getCloudCollectionRecoveryScopeKey():string{

    return scopeKey();
}

function scopeKey():string{

    const scope=
        getPaisaruleVerifiedNumberingScope();

    check(
        scope,
        "AUTHENTICATED_COLLECTION_SCOPE_REQUIRED"
    );

    return JSON.stringify([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        scope.binding,
        scope.revision
    ]);
}

function matches(
    row:RecordData,
    request:CollectionSaveInput
):boolean{

    return (
        row.loanId===request.loanId &&
        row.receiptDate===request.receiptDate &&
        row.paymentAmount===request.cashReceived &&
        row.discountAmount===request.discountAmount &&
        row.penaltyAmount===request.penaltyReceived &&
        row.advanceAdjustment===request.manualPrincipalAmount &&
        row.paymentMethod===request.paymentMethod &&
        row.paymentReference===request.paymentReference &&
        row.remarks===request.remarks &&
        JSON.stringify(row.selectedEmiNumbers)===
            JSON.stringify(request.selectedEmiNumbers)
    );
}

function checkedRecord(
    value:unknown,
    request:CollectionSaveInput
){

    const row=object(value);

    check(
        matches(row,request),
        "COLLECTION_RECOVERY_RECONCILIATION_REQUIRED"
    );

    const snapshot=object(row.receiptSnapshot);

    check(
        snapshot.version===1 &&
        typeof row.outstandingBalance==="number" &&
        Number.isFinite(row.outstandingBalance) &&
        row.outstandingBalance>=0 &&
        row.outstandingBalance===
            snapshot.remainingOutstanding &&
        typeof row.collectionNumber==="string" &&
        typeof row.receiptNumber==="string",
        "COLLECTION_COMMITTED_RECORD_INVALID"
    );

    return row;
}

export async function saveCloudCollection(
    input:FormInput
):Promise<RecordData>{

    check(
        !busy,
        "COLLECTION_SAVE_ALREADY_RUNNING"
    );

    busy=true;

    try{

        const key=scopeKey();

        const transport=
            createVerifiedCollectionTransport();

        const {
            displayedOutstanding,
            ...form
        }=input;

        const normalized={
            ...form,

            paymentReference:
                form.paymentReference.trim(),

            remarks:
                form.remarks.trim(),

            selectedEmiNumbers:[
                ...form.selectedEmiNumbers
            ]
        };

        // Server is the only durable recovery authority.
        // Never issue a fresh transaction while an
        // earlier prepared or committed intent exists.

        const previous=await discover(
            transport,key
        );

        check(
            previous.state==="EMPTY",
            previous.state==="COMMITTED"
                ? "PREVIOUS_COLLECTION_RECEIPT_ACK_REQUIRED"
                : "PREVIOUS_COLLECTION_INTENT_PENDING"
        );

        assertScope(key);


        if(normalized.mode==="MANUAL"){

            check(
                normalized.cashReceived>0 &&
                Number.isFinite(normalized.discountAmount) && normalized.discountAmount>=0 &&
                normalized.selectedEmiNumbers.length===0 &&
                normalized.manualPrincipalAmount>=0 &&
                normalized.manualPrincipalAmount<=
                    normalized.cashReceived,
                "MANUAL_COLLECTION_INPUT_INVALID"
            );
        }

        const quoteResult=await transport.quote({

            loanId:normalized.loanId,

            receiptDate:
                normalized.receiptDate,

            mode:normalized.mode,

            selectedEmiNumbers:
                normalized.selectedEmiNumbers,

            discountAmount:
                normalized.discountAmount,

            ...(normalized.mode==="PRECLOSE"
                ? {
                    cashReceived:
                        normalized.cashReceived
                }
                : {}),

            ...(normalized.mode==="MANUAL"
                ? {

                    cashReceived:
                        normalized.cashReceived,

                    manualPrincipalAmount:
                        normalized.manualPrincipalAmount

                }
                : {})
        });

        check(
            quoteResult.httpStatus===200 &&
            quoteResult.data.success===true,
            String(
                quoteResult.data.error ??
                "COLLECTION_QUOTE_UNAVAILABLE"
            )
        );

        const quote=object(
            quoteResult.data.quote
        );

        check(
            quote.outstanding===
                displayedOutstanding &&
            quote.cashReceived===
                normalized.cashReceived &&
            quote.penaltyReceived===
                normalized.penaltyReceived &&
            typeof quote.revision==="string" &&
            (
                normalized.mode==="MANUAL"
                    ? quote.manualPrincipalAmount===
                        normalized.manualPrincipalAmount &&
                      typeof quote.remainingOutstanding==="number" &&
                      typeof quote.futureInterestSaving==="number"
                    : normalized.manualPrincipalAmount===0
            ),
            "COLLECTION_VALUES_CHANGED_REFRESH_REQUIRED"
        );

        check(
            scopeKey()===key,
            "COLLECTION_SCOPE_CHANGED"
        );

        const request:CollectionSaveInput={

            ...normalized,

            requestId:crypto.randomUUID(),

            expectedRevision:quote.revision
        };

        const prepared=successful(
            await transport.recoveryCommand({

                operation:"PREPARE",

                request
            })
        );

        assertScope(key);

        const intent=object(prepared.intent);

        check(
            intent.state==="PREPARED" &&
            intent.requestId===request.requestId &&
            intent.loanId===request.loanId,
            "COLLECTION_PREPARE_NOT_CONFIRMED"
        );

        // Do not automatically retry an uncertain
        // prepare or save outcome.

        const saved=await transport.save(request);

        assertScope(key);

        if(
            saved.httpStatus!==200 &&
            saved.httpStatus!==201
        ){

            // Preserve durable intent until the server
            // outcome can be reconciled.

            throw Error(
                String(
                    saved.data.error ??
                    "COLLECTION_SAVE_NOT_CONFIRMED"
                )
            );
        }

        const row=checkedRecord(
            saved.data.collection,
            request
        );

        if(request.mode==="MANUAL"){

            check(
                row.outstandingBalance===
                    quote.remainingOutstanding &&

                row.futureInterestSaving===
                    quote.futureInterestSaving &&

                row.manualPrincipalReceived===
                    request.manualPrincipalAmount,

                "MANUAL_COMMIT_RECONCILIATION_REQUIRED"
            );
        }

        // The committed intent remains unresolved until
        // the Owner explicitly acknowledges its receipt.
        // No automatic acknowledgement on Save.

        assertScope(key);

        return row;

    }finally{

        busy=false;
    }
}
