"use strict";

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

const {
    formatCollectionReceiptPair
}=require(
    "./financial-engine/app/renderer/v2/utils/numbering/numbering.formatter.js"
);

function check(condition,code){

    if(!condition){
        throw Error(code);
    }
}

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function readCollectionContext(
    client,
    scope,
    input
){

    check(
        client &&
        typeof client.query==="function" &&
        scope?.role==="OWNER" &&
        [
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ].every(value=>
            typeof value==="string" &&
            UUID.test(value)
        ),
        "COLLECTION_CONTEXT_AUTHORITY_REQUIRED"
    );

    check(
        input &&
        typeof input==="object" &&
        !Array.isArray(input) &&
        Object.keys(input).length===2 &&
        input.mode==="CONTEXT" &&
        typeof input.loanId==="string" &&
        UUID.test(input.loanId),
        "COLLECTION_CONTEXT_INPUT_INVALID"
    );

    const ids=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    const authority=await client.query(
        "SELECT "+
        "current_setting('paisarule.owner_id',true) AS owner_id,"+
        "current_setting('paisarule.business_id',true) AS business_id,"+
        "current_setting('paisarule.branch_id',true) AS branch_id"
    );

    const identity=authority.rows[0];

    check(
        authority.rowCount===1 &&
        identity.owner_id===ids[0] &&
        identity.business_id===ids[1] &&
        identity.branch_id===ids[2],
        "COLLECTION_CONTEXT_SCOPE_MISMATCH"
    );

    // Read-only query.
    // Loan, collection history and clock
    // are obtained from one statement snapshot.

    const result=await client.query(

        "SELECT l.loan_payload,"+
        "l.revision::text AS revision,"+
        "to_char(clock_timestamp() AT TIME ZONE "+
        "'Asia/Kolkata','YYYY-MM-DD') AS server_date,"+
        "COALESCE((SELECT jsonb_agg("+
        "jsonb_build_object("+
        "'collectionNumber',c.collection_number,"+
        "'receiptNumber',c.receipt_number,"+
        "'receiptDate',c.collection_payload->>'receiptDate'"+
        ")) FROM public.paisarule_collections c "+
        "WHERE c.owner_id=l.owner_id "+
        "AND c.business_id=l.business_id "+
        "AND c.branch_id=l.branch_id "+
        "AND c.loan_id=l.loan_id),"+
        "'[]'::jsonb) AS history "+
        "FROM public.paisarule_loans l "+
        "WHERE l.owner_id=$1 "+
        "AND l.business_id=$2 "+
        "AND l.branch_id=$3 "+
        "AND l.loan_id=$4",

        [...ids,input.loanId]
    );

    check(
        result.rowCount===1,
        "COLLECTION_CONTEXT_LOAN_NOT_FOUND"
    );

    const row=result.rows[0];

    const loan=row.loan_payload;

    check(
        loan?.id===input.loanId &&
        loan.status==="ACTIVE" &&
        typeof loan.outstanding==="number" &&
        Number.isFinite(loan.outstanding) &&
        loan.outstanding>0 &&
        typeof row.revision==="string" &&
        /^[1-9][0-9]*$/.test(row.revision) &&
        Array.isArray(row.history),
        "COLLECTION_CONTEXT_LOAN_INVALID"
    );

    const loanDate=dateOnly(loan.loanDate);

    const serverDate=dateOnly(row.server_date);

    let minimumDate=loanDate;

    let latestCollectionDate=null;

    const loanNumber=
        /^PAISA-LOAN-(\d{6})-(\d{3})$/
            .exec(String(loan.loanNumber ?? ""));

    check(
        loanNumber,
        "CANONICAL_LOAN_NUMBER_REQUIRED"
    );

    const prefix=
        "PAISA-RCP-"+
        loanNumber[1]+"-"+
        loanNumber[2]+"-";

    const sequences=new Set();

    let maximum=0;

    for(const item of row.history){

        const receiptDate=dateOnly(
            item.receiptDate
        );

        check(
            receiptDate>=loanDate &&
            receiptDate<=serverDate,
            "COLLECTION_CONTEXT_HISTORY_DATE_INVALID"
        );

        if(
            latestCollectionDate===null ||
            receiptDate>latestCollectionDate
        ){
            latestCollectionDate=receiptDate;
        }

        if(receiptDate>minimumDate){
            minimumDate=receiptDate;
        }

        check(
            typeof item.receiptNumber==="string" &&
            item.receiptNumber.startsWith(prefix),
            "COLLECTION_CONTEXT_RECEIPT_INVALID"
        );

        const suffix=
            item.receiptNumber.slice(prefix.length);

        check(
            /^\d{3}$/.test(suffix),
            "COLLECTION_CONTEXT_SEQUENCE_INVALID"
        );

        const sequence=Number(suffix);

        check(
            sequence>0 &&
            !sequences.has(sequence) &&
            item.collectionNumber===
                item.receiptNumber.replace(
                    "PAISA-RCP-",
                    "PAISA-COL-"
                ),
            "COLLECTION_CONTEXT_SEQUENCE_CONFLICT"
        );

        sequences.add(sequence);

        maximum=Math.max(maximum,sequence);
    }

    check(
        maximum===sequences.size &&
        maximum<999,
        "COLLECTION_CONTEXT_SEQUENCE_UNAVAILABLE"
    );

    check(
        minimumDate<=serverDate,
        "COLLECTION_CONTEXT_DATE_RANGE_INVALID"
    );

    // Same formatter as the actual commit repository.
    // No sequence reservation or allocation write.

    const numbers=formatCollectionReceiptPair(
        scope.businessCode ?? "",
        scope.branchCode ?? "",
        Number(loanNumber[1]),
        Number(loanNumber[2]),
        maximum+1
    );

    return {

        mode:"CONTEXT",

        loanId:loan.id,

        loanNumber:loan.loanNumber,

        customerId:loan.customerId,

        revision:row.revision,

        serverDate,

        loanDate,

        latestCollectionDate,

        minimumCollectionDate:minimumDate,

        maximumCollectionDate:serverDate,

        collectionNumber:numbers.collectionNumber,

        receiptNumber:numbers.receiptNumber,

        previewOnly:true
    };
}

module.exports=Object.freeze({
    readCollectionContext
});