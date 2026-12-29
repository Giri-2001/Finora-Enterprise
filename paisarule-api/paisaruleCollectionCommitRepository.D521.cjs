
"use strict";

const {
    randomUUID,
    createHash
} = require("node:crypto");

const {
    formatCollectionReceiptPair
} = require(
    "./financial-engine/app/renderer/v2/utils/numbering/numbering.formatter.js"
);

// PAISARULE_R199B_R88F4C
const {
    deriveManualAllocationEvidence
}=require(
    "./paisaruleCollectionAllocationEvidence.D521.cjs"
);

function requireValue(condition,message){

    if(!condition){
        throw new Error(message);
    }
}

function uuid(value){

    return typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
            .test(value);
}

function money(value){

    requireValue(
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0,
        "INVALID_MONEY"
    );

    const cents = Math.round(value*100);

    requireValue(
        Number.isSafeInteger(cents) &&
        Math.abs(value*100-cents)<0.000001,
        "INVALID_MONEY_PRECISION"
    );

    return cents;
}

/*
 * Immutable display evidence only.
 * Does not calculate or alter any financial settlement.
 * Uses the actual before/after server-projected schedules.
 */
function deriveNextEmiAdjustment(before,after,request){

    if(request.mode!=="MANUAL"){
        return null;
    }

    const fields=[
        "schedule",
        "emiSchedule",
        "installments"
    ];

    const beforeFields=fields.filter(
        key=>Array.isArray(before[key])
    );

    const afterFields=fields.filter(
        key=>Array.isArray(after[key])
    );

    if(
        beforeFields.length!==1 ||
        afterFields.length!==1 ||
        beforeFields[0]!==afterFields[0]
    ){
        return null;
    }

    const previous=before[beforeFields[0]];
    const committed=after[afterFields[0]];

    if(previous.length!==committed.length){
        return null;
    }

    function readRow(row){

        if(
            !row ||
            !Number.isSafeInteger(
                row.installmentNumber
            ) ||
            row.installmentNumber<=0
        ){
            return null;
        }

        try{

            return {

                number:row.installmentNumber,

                amount:money(
                    row.installmentAmount
                ),

                paid:money(
                    row.paidAmount ?? 0
                ),

                waived:money(
                    row.waivedAmount ?? 0
                ),

                penalty:money(
                    row.penaltyAmount ?? 0
                ),

                penaltyPaid:money(
                    row.penaltyPaidAmount ?? 0
                ),

                penaltyWaived:money(
                    row.penaltyWaivedAmount ?? 0
                ),

                status:String(
                    row.status ?? ""
                ).trim().toLowerCase()
            };

        }catch{

            return null;
        }
    }

    const originalRows=new Map();

    for(const row of previous){

        const item=readRow(row);

        if(
            !item ||
            originalRows.has(item.number)
        ){
            return null;
        }

        originalRows.set(
            item.number,item
        );
    }

    const changed=[];
    const seen=new Set();

    for(const row of committed){

        const item=readRow(row);

        if(
            !item ||
            seen.has(item.number)
        ){
            return null;
        }

        seen.add(item.number);

        const prior=originalRows.get(
            item.number
        );

        if(
            !prior ||
            prior.amount!==item.amount ||
            item.paid<prior.paid ||
            item.waived<prior.waived ||
            item.penaltyPaid<prior.penaltyPaid ||
            item.penaltyWaived<prior.penaltyWaived ||
            item.paid+item.waived>item.amount ||
            item.penaltyPaid+item.penaltyWaived>
                item.penalty
        ){
            return null;
        }

        const cashDelta=item.paid-prior.paid;

        if(cashDelta>0){

            changed.push({

                ...item,

                cashDelta,

                previousPaid:prior.paid,

                previousWaived:prior.waived
            });
        }
    }

    if(changed.length!==2){
        return null;
    }

    changed.sort(
        (a,b)=>a.number-b.number
    );

    const [first,next]=changed;

    const settled=[
        "paid",
        "overdue paid",
        "preclosed"
    ];

    if(
        next.number!==first.number+1 ||
        first.previousPaid+
            first.previousWaived>=first.amount ||
        first.paid+first.waived!==first.amount ||
        first.penaltyPaid+
            first.penaltyWaived!==first.penalty ||
        !settled.includes(first.status) ||
        next.paid+next.waived>=next.amount ||
        settled.includes(next.status) ||
        next.cashDelta<=0
    ){
        return null;
    }

    return Object.freeze({

        emiNumber:next.number,

        amount:next.cashDelta/100
    });
}

function canonical(value){

    if(value === null ||
        typeof value !== "object"){

        return JSON.stringify(value);
    }

    if(Array.isArray(value)){

        return "["+
            value.map(canonical).join(",")+
            "]";
    }

    return "{"+
        Object.keys(value)
            .sort()
            .map(key=>
                JSON.stringify(key)+":"+
                canonical(value[key])
            )
            .join(",")+
        "}";
}

function requestHash(request){

    return createHash("sha256")
        .update(canonical(request))
        .digest("hex");
}

// INTERNAL REPOSITORY ONLY.
// Never expose this function directly as a public API.
//
// scope must originate from authenticated server authority.
// project must be a trusted server-side financial function.
// Client-provided Loan or Collection records are not authority.

async function persistCollectionInTransaction(
    client,
    scope,
    request,
    project
){

    requireValue(
        scope &&
        uuid(scope.ownerId) &&
        uuid(scope.businessId) &&
        uuid(scope.branchId),
        "VERIFIED_SCOPE_REQUIRED"
    );

    requireValue(
        request &&
        uuid(request.requestId) &&
        typeof request.loanId === "string" &&
        request.loanId.length > 0 &&
        typeof request.expectedRevision === "string" &&
        /^[0-9]+$/.test(request.expectedRevision),
        "INVALID_COLLECTION_REQUEST"
    );

    requireValue(
        typeof project === "function",
        "SERVER_PROJECTION_REQUIRED"
    );

    const ids = [
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    const hash = requestHash(request);

    await client.query(
        "SELECT set_config('paisarule.owner_id',$1,true)," +
        "set_config('paisarule.business_id',$2,true)," +
        "set_config('paisarule.branch_id',$3,true)",
        ids
    );

    // Serialize retries for the same scoped request.

    await client.query(
        "SELECT pg_advisory_xact_lock(" +
        "hashtextextended($1,0))",
        [
            ids.join(":")+":"+
            request.requestId
        ]
    );

    const replay = await client.query(
        "SELECT request_sha256,collection_payload " +
        "FROM public.paisarule_collections " +
        "WHERE owner_id=$1 AND business_id=$2 " +
        "AND branch_id=$3 AND request_id=$4",
        [...ids,request.requestId]
    );

    if(replay.rowCount > 0){

        requireValue(
            replay.rowCount===1 &&
            replay.rows[0].request_sha256===hash,
            "IDEMPOTENCY_REQUEST_CONFLICT"
        );

        return {
            committed:true,
            alreadyCommitted:true,
            collection:
                replay.rows[0].collection_payload
        };
    }

    // Lock the authoritative Loan before projection.

    const result = await client.query(
        "SELECT loan_payload,revision::text AS revision " +
        "FROM public.paisarule_loans " +
        "WHERE owner_id=$1 AND business_id=$2 " +
        "AND branch_id=$3 AND loan_id=$4 FOR UPDATE",
        [...ids,request.loanId]
    );

    requireValue(
        result.rowCount===1,
        "AUTHORITATIVE_LOAN_NOT_FOUND"
    );

    const row = result.rows[0];

    requireValue(
        row.revision===request.expectedRevision,
        "LOAN_REVISION_CHANGED"
    );

    const loan = row.loan_payload;

    requireValue(
        loan &&
        loan.id===request.loanId &&
        String(loan.status).toUpperCase()==="ACTIVE" &&
        money(loan.outstanding)>0,
        "LOAN_NOT_COLLECTIBLE"
    );

    // Allocate sequence under the Loan row lock.

    const loanNumber =
        /^PAISA-LOAN-(\d{6})-(\d{3})$/
            .exec(String(loan.loanNumber ?? ""));

    requireValue(
        loanNumber,
        "CANONICAL_LOAN_NUMBER_REQUIRED"
    );

    const history = await client.query(
        "SELECT collection_number,receipt_number " +
        "FROM public.paisarule_collections " +
        "WHERE owner_id=$1 AND business_id=$2 " +
        "AND branch_id=$3 AND loan_id=$4",
        [...ids,request.loanId]
    );

    const sequences = new Set();

    let maximum = 0;

    for(const item of history.rows){

        const prefix =
            "PAISA-RCP-"+loanNumber[1]+
            "-"+loanNumber[2]+"-";

        requireValue(
            item.receipt_number.startsWith(prefix),
            "RECEIPT_HISTORY_IDENTITY_MISMATCH"
        );

        const suffix =
            item.receipt_number.slice(prefix.length);

        requireValue(
            /^\d{3}$/.test(suffix),
            "RECEIPT_HISTORY_INVALID"
        );

        const sequence = Number(suffix);

        requireValue(
            sequence>0 &&
            !sequences.has(sequence) &&
            item.collection_number===
                item.receipt_number.replace(
                    "PAISA-RCP-",
                    "PAISA-COL-"
                ),
            "COLLECTION_SEQUENCE_CONFLICT"
        );

        sequences.add(sequence);

        maximum = Math.max(maximum,sequence);
    }

    requireValue(
        maximum===sequences.size,
        "COLLECTION_SEQUENCE_HISTORY_GAP"
    );

    const numbers = formatCollectionReceiptPair(
        scope.businessCode ?? "",
        scope.branchCode ?? "",
        Number(loanNumber[1]),
        Number(loanNumber[2]),
        maximum+1
    );

    const clock = (
        await client.query(
            "SELECT clock_timestamp() AS server_now"
        )
    ).rows[0].server_now;

    const timestamp = new Date(clock).toISOString();

    const today = new Intl.DateTimeFormat(
        "en-CA",
        {
            timeZone:"Asia/Kolkata",
            year:"numeric",
            month:"2-digit",
            day:"2-digit"
        }
    ).formatToParts(new Date(clock));

    const dateParts = Object.fromEntries(
        today.map(item=>[
            item.type,item.value
        ])
    );

    const serverDate =
        dateParts.year+"-"+
        dateParts.month+"-"+
        dateParts.day;

    const receiptDate = request.receiptDate;

    requireValue(
        typeof receiptDate==="string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(receiptDate) &&
        Number.isFinite(Date.parse(receiptDate)) &&
        new Date(receiptDate)
            .toISOString().slice(0,10)===receiptDate &&
        typeof loan.loanDate==="string" &&
        receiptDate>=loan.loanDate.slice(0,10) &&
        receiptDate<=serverDate,
        "COLLECTION_DATE_OUT_OF_RANGE"
    );

    // Use trusted server financial projection.
    // The existing engine will be connected in R10.

    
    const previousDates = await client.query(
        "SELECT collection_payload->>'receiptDate' AS receipt_date " +
        "FROM public.paisarule_collections " +
        "WHERE owner_id=$1 AND business_id=$2 " +
        "AND branch_id=$3 AND loan_id=$4",
        [...ids,request.loanId]
    );

    
for(const entry of previousDates.rows){

    const {dateOnly}=require(
        "./paisaruleCollectionDateHelper.D521.cjs"
    );

    let previousDate;

    try{

        previousDate=dateOnly(
            entry.receipt_date
        );

    }catch{

        throw Error(
            "COLLECTION_HISTORY_DATE_INVALID"
        );
    }

    requireValue(
        receiptDate>=previousDate,
        "COLLECTION_BEFORE_LATEST_RECEIPT"
    );
}

    const original = canonical(loan);

    const projected = await project(
        structuredClone(loan),
        structuredClone(request),
        {
            ...numbers,
            timestamp,
            serverDate
        }
    );

    requireValue(
        canonical(loan)===original,
        "ORIGINAL_LOAN_MUTATED"
    );

    requireValue(
        projected &&
        projected.loan &&
        projected.collection,
        "SERVER_PROJECTION_FAILED"
    );

    const nextLoan = {
        ...projected.loan,
        updatedAt:timestamp
    };

    requireValue(
        nextLoan.id===loan.id &&
        nextLoan.loanNumber===loan.loanNumber &&
        nextLoan.customerId===loan.customerId &&
        money(nextLoan.outstanding)<=
            money(loan.outstanding),
        "PROJECTED_LOAN_IDENTITY_OR_BALANCE_INVALID"
    );

    requireValue(
        nextLoan.status===(
            money(nextLoan.outstanding)===0
                ? "CLOSED"
                : "ACTIVE"
        ),
        "PROJECTED_LOAN_STATUS_INVALID"
    );

    const nextEmiAdjustment=
        deriveNextEmiAdjustment(
            loan,
            nextLoan,
            request
        );

    // Immutable transaction-specific display evidence.
    // Does not modify the financial projection.
    const allocationEvidence =
        deriveManualAllocationEvidence(
            loan,
            nextLoan,
            request,
            projected.collection
        );

    const collectionId = randomUUID();

    const collection = {
        ...projected.collection,

        nextEmiAdjustment,

        ...(allocationEvidence
            ? {allocationEvidence}
            : {}),

        id:collectionId,
        entity:"COLLECTION",

        ownerId:scope.ownerId,
        businessId:scope.businessId,
        branchId:scope.branchId,

        loanId:loan.id,
        loanNumber:loan.loanNumber,
        customerId:loan.customerId,

        collectionNumber:numbers.collectionNumber,
        receiptNumber:numbers.receiptNumber,
        receiptDate,

        status:"Approved",

        createdAt:timestamp,
        updatedAt:timestamp
    };

    requireValue(
        (money(collection.paymentAmount)>0 ||
            (
                request.mode==="WAIVER" &&
                money(collection.discountAmount)>0 &&
                money(collection.emiWaiverAmount ?? 0)+
                money(collection.penaltyWaiverAmount ?? 0)===
                    money(collection.discountAmount) &&
                money(loan.outstanding)-
                money(nextLoan.outstanding)===
                    money(collection.emiWaiverAmount ?? 0)
            )) &&
        money(collection.penaltyAmount)<=
            money(collection.paymentAmount) &&
        money(collection.outstandingBalance)===
            money(nextLoan.outstanding),
        "COLLECTION_FINANCIAL_EVIDENCE_INVALID"
    );

    const snapshot = collection.receiptSnapshot;

    requireValue(
        snapshot &&
        snapshot.version===1 &&
        snapshot.scheduleAvailable===true &&
        money(snapshot.previousOutstanding)===
            money(loan.outstanding) &&
        money(snapshot.remainingOutstanding)===
            money(nextLoan.outstanding) &&
        money(snapshot.amountReceived)===
            money(collection.paymentAmount) &&
        money(snapshot.penaltyReceived)===
            money(collection.penaltyAmount) &&
        money(snapshot.discountAmount)===
            money(collection.discountAmount),
        "RECEIPT_SNAPSHOT_RECONCILIATION_FAILED"
    );

    // Both writes belong to the same transaction.

    await client.query(
        "INSERT INTO public.paisarule_collections (" +
        "owner_id,business_id,branch_id,collection_id," +
        "loan_id,collection_number,receipt_number," +
        "request_id,request_sha256,collection_payload," +
        "created_at,updated_at" +
        ") VALUES (" +
        "$1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$11)",
        [
            ...ids,
            collectionId,
            loan.id,
            numbers.collectionNumber,
            numbers.receiptNumber,
            request.requestId,
            hash,
            JSON.stringify(collection),
            timestamp
        ]
    );

    const updated = await client.query(
        "UPDATE public.paisarule_loans SET " +
        "loan_payload=$5::jsonb," +
        "revision=revision+1,updated_at=$6 " +
        "WHERE owner_id=$1 AND business_id=$2 " +
        "AND branch_id=$3 AND loan_id=$4 " +
        "AND revision=$7::bigint",
        [
            ...ids,
            loan.id,
            JSON.stringify(nextLoan),
            timestamp,
            row.revision
        ]
    );

    requireValue(
        updated.rowCount===1,
        "ATOMIC_LOAN_UPDATE_FAILED"
    );

    // TASK7: Preserve the authoritative receipt.
    // A replay returns earlier and cannot enqueue again.
    await require(
        "./paisaruleNotificationFinancialHooks.T7.cjs"
    ).afterCollection(client,scope,collection);

    return {
        committed:false,
        alreadyCommitted:false,
        collection,
        loan:nextLoan
    };
}

async function commitCollection(
    pool,
    scope,
    request,
    project
){

    const client = await pool.connect();

    let discard = false;

    try{

        await client.query("BEGIN");

        const result =
            await persistCollectionInTransaction(
                client,
                scope,
                request,
                project
            );

        await client.query("COMMIT");

        return {
            ...result,
            committed:true
        };

    }catch(error){

        try{

            await client.query("ROLLBACK");

        }catch{

            discard = true;
        }

        throw error;

    }finally{

        client.release(discard);
    }
}

module.exports = {
    commitCollection,
    persistCollectionInTransaction,
    requestHash,
    deriveNextEmiAdjustment
};
