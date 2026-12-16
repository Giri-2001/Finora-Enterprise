
"use strict";

const root=
    "./financial-engine/app/renderer/v2/";

const {
    getPersistedSchedule
}=require(
    root+"repositories/loan/existingLoanProjection.js"
);

const {
    projectManualPenaltyScheduleSettlement
}=require(
    root+"repositories/loan/manualPenaltyScheduleSettlement.js"
);

const {
    projectCollectionForPersistence
}=require(
    "./paisaruleCollectionPersistenceAdapter.D521.cjs"
);

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

function check(value,message){

    if(!value){
        throw Error(message);
    }
}

function cents(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "MANUAL_AMOUNT_INVALID"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "MANUAL_PRECISION_INVALID"
    );

    return n;
}

function scheduleEvidence(loan,date){

    const persisted=getPersistedSchedule(loan);

    check(
        persisted.field &&
        persisted.schedule?.length,
        "MANUAL_SCHEDULE_REQUIRED"
    );

    let debt=0;
    let penalty=0;

    const seen=new Set();

    for(const row of persisted.schedule){

        const number=row.installmentNumber;

        check(
            Number.isSafeInteger(number) &&
            number>0 &&
            !seen.has(number),
            "MANUAL_EMI_IDENTITY_INVALID"
        );

        seen.add(number);

        const amount=cents(row.installmentAmount);
        const paid=cents(row.paidAmount ?? 0);
        const waived=cents(row.waivedAmount ?? 0);
        const interest=cents(row.interestAmount);
        const principal=cents(row.principalAmount ?? 0);

        check(
            amount===interest+principal &&
            paid+waived<=amount &&
            waived<=interest,
            "MANUAL_EMI_ACCOUNTING_INVALID"
        );

        const remaining=amount-paid-waived;

        debt+=remaining;

        const existing=cents(row.penaltyAmount ?? 0);

        if(existing>0){

            check(
                row.penaltyPaidAmount!==undefined &&
                row.penaltyWaivedAmount!==undefined,
                "MANUAL_PENALTY_EVIDENCE_REQUIRED"
            );
        }

        const penaltyPaid=cents(
            row.penaltyPaidAmount ?? 0
        );

        const penaltyWaived=cents(
            row.penaltyWaivedAmount ?? 0
        );

        check(
            penaltyPaid+penaltyWaived<=existing,
            "MANUAL_PENALTY_ACCOUNTING_INVALID"
        );

        const settled=[
            "paid","overdue paid","preclosed"
        ].includes(
            String(row.status).trim().toLowerCase()
        );

        if(settled){

            check(
                remaining===0 &&
                existing===penaltyPaid+penaltyWaived,
                "MANUAL_SETTLED_HISTORY_INVALID"
            );
        }

        const assessed=
            !settled &&
            remaining>0 &&
            dateOnly(row.dueDate)<date &&
            existing===0

            ? cents(loan.lateFee ?? 0)

            : existing;

        penalty+=assessed-penaltyPaid-penaltyWaived;

        check(
            Number.isSafeInteger(debt) &&
            Number.isSafeInteger(penalty),
            "MANUAL_SCHEDULE_SUM_OVERFLOW"
        );
    }

    check(
        debt===cents(loan.outstanding),
        "MANUAL_OUTSTANDING_RECONCILIATION_REQUIRED"
    );

    return {
        schedule:persisted.schedule,
        debt,
        penalty
    };
}

function minimumManualCash(schedule){

    const pending=schedule
        .map(row=>({

            number:row.installmentNumber,

            amount:cents(row.installmentAmount),

            remaining:
                cents(row.installmentAmount)-
                cents(row.paidAmount ?? 0)-
                cents(row.waivedAmount ?? 0)

        }))
        .filter(row=>row.remaining>0)
        .sort((a,b)=>a.number-b.number);

    if(pending.length===0){
        return 0;
    }

    const next=pending[0];

    const minimum=Number(
        (BigInt(next.amount)*30n+99n)/100n
    );

    return Math.min(
        next.remaining,
        minimum
    );
}
function projectVerifiedManualCashOnly(
    loan,
    request,
    server,
    verifySuppliedPenalty=true
){

    check(
        request.mode==="MANUAL" &&
        loan.id===request.loanId &&
        loan.status==="ACTIVE" &&
        Array.isArray(request.selectedEmiNumbers) &&
        request.selectedEmiNumbers.length===0 &&
        request.discountAmount===0,
        "MANUAL_MODE_INVALID"
    );

    const date=dateOnly(request.receiptDate);

    check(
        date>=dateOnly(loan.loanDate) &&
        date<=server.serverDate,
        "MANUAL_DATE_INVALID"
    );

    const cash=cents(request.cashReceived);

    const principal=cents(
        request.manualPrincipalAmount
    );

    check(
        cash>0 &&
        principal<=cash,
        "MANUAL_CASH_INVALID"
    );

    const before=JSON.stringify(loan);

    const evidence=scheduleEvidence(
        loan,date
    );
    const minimumCash=minimumManualCash(
        evidence.schedule
    );

    // Principal-only payments retain the
    // existing curtailment validation.
    // Apply minimum to the regular cash component.

    const regularCash=cash-principal;

    if(regularCash>0){

        check(
            regularCash>=minimumCash,
            "MANUAL_MINIMUM_30_PERCENT_REQUIRED"
        );
    }


    // Do not allow excess cash to create an
    // undocumented penalty in the legacy engine.

    check(
        cash<=evidence.debt+evidence.penalty,
        "MANUAL_UNVERIFIED_EXCESS_CASH"
    );

    const plan=
        projectManualPenaltyScheduleSettlement(

            structuredClone(evidence.schedule),

            cash/100,

            principal/100,

            server.receiptNumber,

            date,

            Number(loan.lateFee ?? 0),

            loan.outstanding
        );

    check(
        cents(plan.cashReceived)===cash &&
        cents(plan.principalReceived)===principal &&
        cents(plan.unallocatedCash)===0 &&
        cents(plan.emiReceived)+
        cents(plan.penaltyReceived)+principal===cash &&
        cents(plan.penaltyReceived)<=evidence.penalty,
        "MANUAL_ALLOCATION_RECONCILIATION_FAILED"
    );

    if(verifySuppliedPenalty){

        check(
            cents(request.penaltyReceived)===
            cents(plan.penaltyReceived),
            "MANUAL_PENALTY_QUOTE_CHANGED"
        );
    }

    const authoritativeRequest={

        ...request,

        penaltyReceived:plan.penaltyReceived
    };

    const projected=projectCollectionForPersistence(

        loan,

        authoritativeRequest,

        server
    );

    const after=scheduleEvidence(
        projected.loan,date
    );

    const cashDebt=cash-cents(plan.penaltyReceived);

    const reduction=evidence.debt-after.debt;

    check(
        reduction>=cashDebt,
        "MANUAL_BALANCE_REDUCTION_INVALID"
    );

    const interestSaving=reduction-cashDebt;

    if(principal===0){

        check(
            interestSaving===0,
            "MANUAL_UNEXPECTED_INTEREST_SAVING"
        );
    }

    if(projected.loan.status==="CLOSED"){

        check(
            after.debt===0 &&
            after.penalty===0,
            "MANUAL_CLOSURE_RECONCILIATION_REQUIRED"
        );
    }

    const oldRows=new Map(
        evidence.schedule.map(
            row=>[row.installmentNumber,row]
        )
    );

    for(const row of after.schedule){

        const old=oldRows.get(row.installmentNumber);

        check(
            old,
            "MANUAL_ORIGINAL_EMI_REQUIRED"
        );

        check(
            cents(row.waivedAmount ?? 0)===
                cents(old.waivedAmount ?? 0) &&
            cents(row.penaltyWaivedAmount ?? 0)===
                cents(old.penaltyWaivedAmount ?? 0),
            "MANUAL_UNAUTHORIZED_WAIVER"
        );

        if([
            "paid","overdue paid","preclosed"
        ].includes(
            String(old.status).trim().toLowerCase()
        )){

            check(
                JSON.stringify(row)===
                    JSON.stringify(old),
                "MANUAL_SETTLED_HISTORY_CHANGED"
            );
        }
    }

    check(
        JSON.stringify(loan)===before,
        "MANUAL_ORIGINAL_LOAN_MUTATED"
    );

    return {

        ...projected,

        collection:{

            ...projected.collection,

            futureInterestSaving:
                interestSaving/100,

            manualPrincipalReceived:
                principal/100
        },

        manualQuote:{

            cashReceived:cash/100,

            penaltyReceived:
                plan.penaltyReceived,

            emiReceived:
                plan.emiReceived,

            manualPrincipalAmount:
                principal/100,

            previousOutstanding:
                evidence.debt/100,

            remainingOutstanding:
                after.debt/100,

            futureInterestSaving:
                interestSaving/100,

            minimumCash:minimumCash/100,

            maximumDiscount:0,

            principalWaiver:0
        }
    };
}


const {
    calculateProtectedEligibility
}=require(
    "./paisarulePrincipalProtection.D521.cjs"
);

function manualDiscountEvidence(loan,date){

    const evidence=scheduleEvidence(loan,date);

    const row=[...evidence.schedule]
        .sort((a,b)=>
            a.installmentNumber-b.installmentNumber
        )
        .find(item=>
            cents(item.installmentAmount)>
            cents(item.paidAmount ?? 0)+
            cents(item.waivedAmount ?? 0)
        );

    if(!row){

        return {
            row:null,
            maximum:0
        };
    }

    const existing=cents(
        row.penaltyAmount ?? 0
    );

    const assessed=
        dateOnly(row.dueDate)<date &&
        existing===0

        ? cents(loan.lateFee ?? 0)

        : existing;

    const penalty=
        assessed-
        cents(row.penaltyPaidAmount ?? 0)-
        cents(row.penaltyWaivedAmount ?? 0);

    const protection=
        calculateProtectedEligibility({

            installmentAmount:
                row.installmentAmount,

            principalAmount:
                row.principalAmount ?? 0,

            interestAmount:
                row.interestAmount,

            paidAmount:
                row.paidAmount ?? 0,

            waivedAmount:
                row.waivedAmount ?? 0,

            remainingPenalty:
                penalty/100
        });

    return {
        row,
        assessed,
        penalty,
        maximum:protection.maximumDiscountCents,
        interest:protection.interestCents
    };
}

function projectVerifiedManual(
    loan,
    request,
    server,
    verifySuppliedPenalty=true
){

    const discount=cents(
        request.discountAmount
    );

    const date=dateOnly(
        request.receiptDate
    );

    const eligibility=
        manualDiscountEvidence(loan,date);

    if(discount===0){

        const result=
            projectVerifiedManualCashOnly(
                loan,
                request,
                server,
                verifySuppliedPenalty
            );

        return {
            ...result,

            manualQuote:{
                ...result.manualQuote,

                maximumDiscount:
                    eligibility.maximum/100
            }
        };
    }

    check(
        request.mode==="MANUAL" &&
        request.loanId===loan.id &&
        loan.status==="ACTIVE" &&
        Array.isArray(request.selectedEmiNumbers) &&
        request.selectedEmiNumbers.length===0 &&
        date>=dateOnly(loan.loanDate) &&
        date<=server.serverDate,
        "MANUAL_DISCOUNT_CONTEXT_INVALID"
    );

    check(
        cents(request.manualPrincipalAmount)===0,
        "MANUAL_DISCOUNT_PRINCIPAL_COMBINATION_PENDING"
    );

    check(
        eligibility.row &&
        discount<=eligibility.maximum,
        "MANUAL_DISCOUNT_EXCEEDS_ELIGIBLE"
    );

    const before=JSON.stringify(loan);

    const persisted=getPersistedSchedule(loan);

    const cash=cents(request.cashReceived);

    check(
        cash>=minimumManualCash(
            persisted.schedule
        ),
        "MANUAL_MINIMUM_30_PERCENT_REQUIRED"
    );

    const penaltyWaiver=Math.min(
        discount,
        eligibility.penalty
    );

    const emiWaiver=discount-penaltyWaiver;

    check(
        emiWaiver<=eligibility.interest,
        "MANUAL_PRINCIPAL_WAIVER_FORBIDDEN"
    );

    const target=eligibility.row;

    const targetNumber=
        target.installmentNumber;

    const schedule=persisted.schedule.map(row=>{

        if(row.installmentNumber!==targetNumber){
            return structuredClone(row);
        }

        return {

            ...row,

            waivedAmount:
                (
                    cents(row.waivedAmount ?? 0)+
                    emiWaiver
                )/100,

            penaltyAmount:
                eligibility.assessed/100,

            penaltyPaidAmount:
                row.penaltyPaidAmount ?? 0,

            penaltyWaivedAmount:
                (
                    cents(row.penaltyWaivedAmount ?? 0)+
                    penaltyWaiver
                )/100
        };
    });

    const revisedOutstanding=
        cents(loan.outstanding)-emiWaiver;

    check(
        revisedOutstanding>0,
        "MANUAL_DISCOUNT_CLOSURE_REQUIRES_CASH"
    );

    const adjustedLoan={

        ...structuredClone(loan),

        [persisted.field]:schedule,

        outstanding:
            revisedOutstanding/100
    };

    const result=
        projectVerifiedManualCashOnly(

            adjustedLoan,

            {
                ...request,
                discountAmount:0
            },

            server,

            verifySuppliedPenalty
        );

    const finalRow=
        getPersistedSchedule(result.loan)
            .schedule.find(row=>
                row.installmentNumber===
                    targetNumber
            );

    check(
        finalRow &&
        (
            cents(finalRow.paidAmount ?? 0)>
                cents(target.paidAmount ?? 0) ||
            cents(finalRow.penaltyPaidAmount ?? 0)>
                cents(target.penaltyPaidAmount ?? 0)
        ),
        "MANUAL_DISCOUNT_REQUIRES_TARGET_PAYMENT"
    );

    const debtReduction=
        cents(loan.outstanding)-
        cents(result.loan.outstanding);

    check(
        debtReduction===
            cash-
            cents(result.collection.penaltyAmount)+
            emiWaiver,
        "MANUAL_DISCOUNT_ACCOUNTING_MISMATCH"
    );

    check(
        JSON.stringify(loan)===before,
        "MANUAL_DISCOUNT_ORIGINAL_MUTATED"
    );

    return {

        ...result,

        collection:{

            ...result.collection,

            discountAmount:
                discount/100,

            emiWaiverAmount:
                emiWaiver/100,

            penaltyWaiverAmount:
                penaltyWaiver/100,

            receiptSnapshot:{

                ...result.collection.receiptSnapshot,

                previousOutstanding:
                    loan.outstanding,

                discountAmount:
                    discount/100
            }
        },

        manualQuote:{

            ...result.manualQuote,

            previousOutstanding:
                loan.outstanding,

            maximumDiscount:
                eligibility.maximum/100,

            minimumCash:
                minimumManualCash(
                    persisted.schedule
                )/100,

            discountAmount:
                discount/100,

            principalWaiver:0
        }
    };
}

module.exports=Object.freeze({
    projectVerifiedManual,
    minimumManualCash,
    scheduleEvidence
});
