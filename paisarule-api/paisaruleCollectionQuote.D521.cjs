
"use strict";

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

const {
    getEligibleDiscount
}=require(
    "./paisaruleExpandedEmiDiscount.D521.cjs"
);

const {quoteFullPreclosePolicy,calculateFullPreclosePolicy}=require(
    "./paisaruleEditablePreclose.D521.cjs"
);

const {
    quoteMaturitySettlement
}=require(
    "./paisaruleMaturitySettlement.D521.cjs"
);

const {
    isMatured
}=require(
    "./paisaruleMaturityPersistence.D521.cjs"
);

function check(value,message){

    if(!value){
        throw Error(message);
    }
}

function uuid(value){

    return typeof value==="string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
            .test(value);
}

function cents(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "QUOTE_AMOUNT_INVALID"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "QUOTE_AMOUNT_PRECISION_INVALID"
    );

    return n;
}

function validateInput(input){

    check(
        input &&
        typeof input==="object" &&
        !Array.isArray(input),
        "QUOTE_INPUT_REQUIRED"
    );

    const fields=[
        "loanId",
        "receiptDate",
        "mode",
        "selectedEmiNumbers",
        "discountAmount"
    ];

    if(input.mode==="MANUAL"){

        fields.push(
            "cashReceived",
            "manualPrincipalAmount"
        );
    }

    if(input.mode==="PRECLOSE" &&
        Object.prototype.hasOwnProperty.call(
            input,"cashReceived"
        )){

        fields.push("cashReceived");

        cents(input.cashReceived);
    }

    check(
        Object.keys(input).length===fields.length &&
        fields.every(key=>
            Object.prototype.hasOwnProperty.call(
                input,key
            )
        ),
        "QUOTE_FIELDS_INVALID"
    );

    check(
        uuid(input.loanId),
        "QUOTE_LOAN_ID_INVALID"
    );

    check(
        dateOnly(input.receiptDate)
            ===input.receiptDate,
        "QUOTE_DATE_INVALID"
    );

    check(
        ["EMI","WAIVER","PRECLOSE","MATURITY","MANUAL","DAILY_CLOSING"]
            .includes(input.mode),
        "QUOTE_MODE_INVALID"
    );

    const selected=input.selectedEmiNumbers;

    check(
        Array.isArray(selected) &&
        selected.length<=999 &&
        selected.every(n=>
            Number.isSafeInteger(n) && n>0
        ) &&
        new Set(selected).size===selected.length,
        "QUOTE_SELECTION_INVALID"
    );

    cents(input.discountAmount);

    if(input.mode==="MANUAL"){

        check(
            selected.length===0 &&
            cents(input.discountAmount)>=0 &&
            cents(input.cashReceived)>0 &&
            cents(input.manualPrincipalAmount)<=
                cents(input.cashReceived),
            "MANUAL_QUOTE_INPUT_INVALID"
        );

    }else if(input.mode==="DAILY_CLOSING"){

        check(
            selected.length===0 &&
            input.discountAmount===0,
            "DAILY_CLOSE_REQUEST_INVALID"
        );

    }else if(input.mode==="PRECLOSE"){

        check(
            selected.length===0,
            "QUOTE_PRECLOSE_SELECTION_INVALID"
        );

    }else{

        check(
            selected.length>0,
            "QUOTE_EMI_REQUIRED"
        );
    }

    if(
        input.mode==="WAIVER" ||
        input.mode==="MATURITY"
    ){

        check(
            selected.length===1,
            "QUOTE_SINGLE_EMI_REQUIRED"
        );
    }

    if(input.mode==="EMI"){

        check(
            input.discountAmount===0,
            "QUOTE_EMI_DISCOUNT_INVALID"
        );
    }

    return {
        ...input,
        selectedEmiNumbers:[...selected]
    };
}

function finishQuote(base,financials){

    const payable=cents(
        financials.totalPayable
    );

    const eligible=cents(
        financials.maximumDiscount
    );

    const discount=cents(
        base.requestedDiscount
    );

    const principal=cents(
        financials.protectedPrincipal
    );

    check(
        eligible<=payable &&
        discount<=eligible,
        "QUOTE_DISCOUNT_EXCEEDS_ELIGIBLE"
    );

    const cash=payable-discount;

    check(
        cash>=principal,
        "QUOTE_PRINCIPAL_PROTECTION_FAILED"
    );

    return {

        ...base,
        ...financials,

        cashReceived:cash/100,

        minimumCash:
            (payable-eligible)/100,

        principalWaiver:0
    };
}

async function createQuote(
    loan,
    request,
    server,
    resolveVerifiedContract
){

    check(
        loan &&
        loan.id===request.loanId &&
        loan.status==="ACTIVE",
        "QUOTE_ACTIVE_LOAN_REQUIRED"
    );

    check(
        request.receiptDate>=dateOnly(loan.loanDate) &&
        request.receiptDate<=server.serverDate &&
        request.receiptDate>=server.minimumDate,
        "QUOTE_DATE_OUT_OF_RANGE"
    );

    const base={

        loanId:loan.id,

        revision:server.revision,

        mode:request.mode,

        receiptDate:request.receiptDate,

        serverDate:server.serverDate,

        minimumCollectionDate:
            server.minimumDate,

        outstanding:loan.outstanding,

        requestedDiscount:
            request.discountAmount,

        selectedEmiNumbers:
            [...request.selectedEmiNumbers]
    };

    if(isMatured(loan,request.receiptDate)){

        check(
            request.mode==="MATURITY",
            "MATURITY_SETTLEMENT_REQUIRED"
        );

        check(
            typeof resolveVerifiedContract
                ==="function",
            "MATURITY_CONTRACT_RESOLVER_REQUIRED"
        );

        const contract=
            await resolveVerifiedContract(
                loan,request.receiptDate
            );

        const quote=quoteMaturitySettlement(
            loan,
            request.receiptDate,
            server.serverDate,
            contract
        );

        check(
            request.selectedEmiNumbers[0]
                ===quote.finalEmiNumber,
            "MATURITY_FINAL_EMI_SELECTION_REQUIRED"
        );

        const penaltyWaiver=Math.min(
            quote.totalPenalty,
            request.discountAmount
        );

        return finishQuote(base,{

            totalPayable:
                quote.totalPayable,

            maximumDiscount:
                quote.maximumDiscount,

            protectedPrincipal:
                quote.principal,

            penaltyAmount:
                quote.totalPenalty,

            penaltyReceived:
                (cents(quote.totalPenalty)-
                    cents(penaltyWaiver))/100,

            additionalInterest:
                quote.additionalInterest,

            additionalPenalty:
                quote.additionalPenalty
        });
    }

    check(
        request.mode!=="MATURITY",
        "MATURITY_NOT_EXPIRED"
    );


    if(request.mode==="MANUAL"){

        const projected=require(
            "./paisaruleManualCollectionAuthority.D521.cjs"
        ).projectVerifiedManual(

            loan,

            {
                ...request,
                penaltyReceived:0
            },

            {
                serverDate:server.serverDate,

                timestamp:
                    server.serverDate+"T00:00:00.000Z",

                receiptNumber:"QUOTE-ONLY"
            },

            false
        );

        const q=projected.manualQuote;

        return {

            ...base,

            ...q,

            totalPayable:
                (cents(q.cashReceived)+
                    cents(request.discountAmount))/100,

            emiWaiver:
                projected.collection.emiWaiverAmount,

            penaltyWaiver:
                projected.collection.penaltyWaiverAmount,

            penaltyAmount:q.penaltyReceived,

            protectedPrincipal:
                q.manualPrincipalAmount,

            minimumCash:q.minimumCash
        };
    }

    if(request.mode==="PRECLOSE"){

        const quote=quoteFullPreclosePolicy(

            loan,

            request.receiptDate,

            server.serverDate
        );

        const requestedDiscount=
            cents(request.discountAmount);

        check(
            requestedDiscount<=
                cents(quote.maximumDiscount),
            "PRECLOSE_DISCOUNT_EXCEEDS_ELIGIBLE"
        );

        const normalCash=
            cents(quote.totalPayable)-
            requestedDiscount;

        const requestedCash=
            request.cashReceived===undefined
                ? normalCash/100
                : request.cashReceived;

        const settlement=
            calculateFullPreclosePolicy(

                quote,

                request.discountAmount,

                requestedCash
            );

        return {

            ...base,

            ...quote,

            ...settlement,

            normalTotalPayable:
                quote.totalPayable,

            totalPayable:
                (
                    cents(quote.totalPayable)+
                    cents(settlement.extraAmount)
                )/100,

            maximumCash:
                (
                    normalCash+
                    cents(quote.maximumExtraAmount)
                )/100,

            requiredCash:
                normalCash/100,

            emiWaiver:
                settlement.interestWaiver,

            penaltyWaiver:
                settlement.penaltyWaiver,

            principalWaiver:0
        };
    }

    let emi=0;
    let penalty=0;
    let principal=0;
    let eligible=0;

    for(const number of request.selectedEmiNumbers){

        const row=getEligibleDiscount(
            loan,
            number,
            request.receiptDate
        );

        emi+=row.emiCents;

        penalty+=row.penaltyCents;

        principal+=row.protectedPrincipalCents;

        eligible+=row.eligibleDiscountCents;
    }

    check(
        [emi,penalty,principal,eligible]
            .every(Number.isSafeInteger),
        "QUOTE_AMOUNT_OVERFLOW"
    );

    const maximumDiscount=
        request.selectedEmiNumbers.length===1
            ? eligible/100
            : 0;

    const penaltyWaiver=Math.min(
        penalty,
        cents(request.discountAmount)
    );

    return finishQuote(base,{

        emiAmount:emi/100,

        penaltyAmount:penalty/100,

        penaltyReceived:
            (penalty-penaltyWaiver)/100,

        protectedPrincipal:
            principal/100,

        maximumDiscount,

        totalPayable:
            (emi+penalty)/100
    });
}

// ==================================================
// SCOPED DATABASE READ
// Caller must own authenticated transaction.
// ==================================================

function createCollectionQuoteAction({

    client,
    scope,
    resolveVerifiedContract

}={}){

    check(
        client &&
        typeof client.query==="function" &&
        scope &&
        scope.role==="OWNER" &&
        uuid(scope.ownerId) &&
        uuid(scope.businessId) &&
        uuid(scope.branchId),
        "QUOTE_AUTHENTICATED_SCOPE_REQUIRED"
    );

    const ids=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    return async function quote(input){

        // Read-only context is independent of settlement.
        // Existing financial quote path remains unchanged.
        if(input?.mode==="CONTEXT"){

            return require(
                "./paisaruleCollectionContext.D521.cjs"
            ).readCollectionContext(
                client,
                scope,
                input
            );
        }

        const request=validateInput(input);

        const scoped=await client.query(
            "SELECT "+
            "current_setting('paisarule.owner_id',true) AS owner_id,"+
            "current_setting('paisarule.business_id',true) AS business_id,"+
            "current_setting('paisarule.branch_id',true) AS branch_id"
        );

        const identity=scoped.rows[0];

        check(
            scoped.rowCount===1 &&
            identity.owner_id===ids[0] &&
            identity.business_id===ids[1] &&
            identity.branch_id===ids[2],
            "QUOTE_TRANSACTION_SCOPE_MISMATCH"
        );

        // Loan, revision, previous collection dates
        // and server time from one SQL statement.

        const result=await client.query(
            "SELECT l.loan_payload,"+
            "l.revision::text AS revision,"+
            "to_char(clock_timestamp() AT TIME ZONE "+
            "'Asia/Kolkata','YYYY-MM-DD') AS server_date,"+
            "COALESCE( (SELECT jsonb_agg("+
            "c.collection_payload->>'receiptDate') "+
            "FROM public.paisarule_collections c "+
            "WHERE c.owner_id=l.owner_id "+
            "AND c.business_id=l.business_id "+
            "AND c.branch_id=l.branch_id "+
            "AND c.loan_id=l.loan_id),"+
            "'[]'::jsonb) AS collection_dates "+
            "FROM public.paisarule_loans l "+
            "WHERE l.owner_id=$1 "+
            "AND l.business_id=$2 "+
            "AND l.branch_id=$3 "+
            "AND l.loan_id=$4",
            [...ids,request.loanId]
        );

        check(
            result.rowCount===1,
            "QUOTE_LOAN_NOT_FOUND"
        );

        const row=result.rows[0];

        check(
            typeof row.revision==="string" &&
            /^[1-9][0-9]*$/.test(row.revision) &&
            Array.isArray(row.collection_dates),
            "QUOTE_DATABASE_RESULT_INVALID"
        );

        let minimumDate=dateOnly(
            row.loan_payload.loanDate
        );

        for(const value of row.collection_dates){

            const date=dateOnly(value);

            if(date>minimumDate){
                minimumDate=date;
            }
        }

        if(request.mode==="DAILY_CLOSING"){

            const action=require(
                "./paisaruleDailyClosingAction.D521.cjs"
            ).createDailyClosingAction({

                client,
                scope,
                resolveVerifiedContract
            });

            return action.quote(

                row.loan_payload,
                request,
                {
                    revision:row.revision,
                    serverDate:dateOnly(row.server_date),
                    minimumDate
                }
            );
        }

        return createQuote(
            row.loan_payload,
            request,
            {
                revision:row.revision,
                serverDate:dateOnly(row.server_date),
                minimumDate
            },
            resolveVerifiedContract
        );
    };
}

module.exports=Object.freeze({

    validateInput,
    createQuote,
    createCollectionQuoteAction
});
