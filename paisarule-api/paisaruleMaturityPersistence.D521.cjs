
"use strict";

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

const {
    quoteMaturitySettlement,
    calculateMaturitySettlement
}=require(
    "./paisaruleMaturitySettlement.D521.cjs"
);

function check(condition,message){

    if(!condition){
        throw Error(message);
    }
}

function cents(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "MATURITY_SAVE_INVALID_MONEY"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "MATURITY_SAVE_INVALID_PRECISION"
    );

    return n;
}

function scheduleOf(loan){

    const fields=[
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(
        key=>Array.isArray(loan[key])
    );

    check(
        fields.length===1 &&
        loan[fields[0]].length>0,
        "MATURITY_SAVE_SCHEDULE_REQUIRED"
    );

    return {
        field:fields[0],
        schedule:loan[fields[0]]
    };
}

function isMatured(loan,date){

    // Maturity Settlement is an interest-only contract path.
    // Standard EMI loans retain their existing overdue
    // collection rules after the final scheduled due date.

    check(
        loan && typeof loan==="object",
        "MATURITY_LOAN_REQUIRED"
    );

    if(loan.interestType!=="interestOnly"){
        return false;
    }

    const {schedule}=scheduleOf(loan);

    const maturity=schedule
        .map(row=>dateOnly(row.dueDate))
        .sort()
        .at(-1);

    return dateOnly(date)>maturity;
}

function projectMaturityForPersistence(
    loan,
    request,
    server,
    verifiedContract
){

    check(
        request.mode==="MATURITY" &&
        request.loanId===loan.id &&
        Array.isArray(
            request.selectedEmiNumbers
        ) &&
        request.selectedEmiNumbers.length===1 &&
        cents(
            request.manualPrincipalAmount ?? 0
        )===0,
        "MATURITY_SAVE_REQUEST_INVALID"
    );

    check(
        server &&
        typeof server.receiptNumber==="string" &&
        server.receiptNumber.length>0 &&
        Number.isFinite(
            Date.parse(server.timestamp)
        ),
        "MATURITY_SERVER_CONTEXT_INVALID"
    );

    const before=JSON.stringify(loan);

    const quote=quoteMaturitySettlement(
        loan,
        request.receiptDate,
        server.serverDate,
        verifiedContract
    );

    check(
        request.selectedEmiNumbers[0]
            ===quote.finalEmiNumber,
        "MATURITY_FINAL_EMI_SELECTION_REQUIRED"
    );

    const settlement=
        calculateMaturitySettlement(
            quote,
            request.discountAmount,
            request.cashReceived
        );

    check(
        cents(request.penaltyReceived)
            ===cents(settlement.penaltyReceived),
        "MATURITY_PENALTY_CASH_MISMATCH"
    );

    const originalInterest=
        cents(quote.originalInterest);

    const accruedInterest=
        cents(quote.additionalInterest);

    const waiver=
        cents(settlement.interestWaiver);

    // Waive accrued interest first.
    // Any remaining interest waiver may reduce
    // original interest, but never principal.

    const accruedInterestWaiver=
        Math.min(
            accruedInterest,
            waiver
        );

    const originalInterestWaiver=
        waiver-accruedInterestWaiver;

    check(
        originalInterestWaiver
            <=originalInterest,
        "MATURITY_PRINCIPAL_WAIVER_FORBIDDEN"
    );

    const accruedInterestCash=
        accruedInterest-
        accruedInterestWaiver;

    const originalDebtCash=
        cents(quote.principal)+
        originalInterest-
        originalInterestWaiver;

    const {field,schedule}=
        scheduleOf(loan);

    const evidence={

        version:1,

        policyId:
            verifiedContract.policyId,

        maturityDate:
            quote.maturityDate,

        settlementDate:
            quote.settlementDate,

        completedMonths:
            quote.completedMonths,

        protectedPrincipal:
            quote.principal,

        additionalInterest:
            quote.additionalInterest,

        additionalPenalty:
            quote.additionalPenalty,

        originalInterestWaiver:
            originalInterestWaiver/100,

        accruedInterestWaiver:
            accruedInterestWaiver/100,

        accruedInterestReceived:
            accruedInterestCash/100,

        totalInterestReceived:
            settlement.interestReceived,

        penaltyReceived:
            settlement.penaltyReceived,

        penaltyWaiver:
            settlement.penaltyWaiver,

        principalWaiver:0,

        maximumDiscount:
            quote.maximumDiscount,

        totalPayable:
            quote.totalPayable,

        cashReceived:
            settlement.cashReceived,

        receiptNumber:
            server.receiptNumber,

        capturedAt:
            server.timestamp
    };

    const nextSchedule=schedule.map(row=>{

        if(row.installmentNumber
            !==quote.finalEmiNumber){

            return row;
        }

        check(
            originalDebtCash+
            originalInterestWaiver
                ===cents(row.installmentAmount),
            "MATURITY_ORIGINAL_EMI_MISMATCH"
        );

        const updatedPenalty=
            cents(row.penaltyAmount ?? 0)+
            cents(quote.additionalPenalty);

        const updatedPenaltyPaid=
            cents(row.penaltyPaidAmount ?? 0)+
            cents(settlement.penaltyReceived);

        const updatedPenaltyWaived=
            cents(row.penaltyWaivedAmount ?? 0)+
            cents(settlement.penaltyWaiver);

        check(
            updatedPenaltyPaid+
            updatedPenaltyWaived
                ===updatedPenalty,
            "MATURITY_PENALTY_RECONCILIATION_FAILED"
        );

        return {

            ...row,

            paidAmount:
                originalDebtCash/100,

            waivedAmount:
                originalInterestWaiver/100,

            penaltyAmount:
                updatedPenalty/100,

            penaltyPaidAmount:
                updatedPenaltyPaid/100,

            penaltyWaivedAmount:
                updatedPenaltyWaived/100,

            status:"Overdue Paid",

            paidDate:
                request.receiptDate,

            receiptNumber:
                server.receiptNumber,

            ...(row.outstandingBalance===undefined
                ? {}
                : {outstandingBalance:0}),

            maturitySettlement:evidence
        };
    });

    check(
        originalDebtCash+
        accruedInterestCash+
        cents(settlement.penaltyReceived)
            ===cents(request.cashReceived),
        "MATURITY_TOTAL_CASH_MISMATCH"
    );

    const installments=nextSchedule.map(row=>({

        number:
            row.installmentNumber,

        dueDate:
            row.dueDate,

        amount:
            row.installmentAmount,

        paidAmount:
            row.paidAmount ?? 0,

        waivedAmount:
            row.waivedAmount ?? 0,

        penaltyAmount:
            row.penaltyAmount ?? 0,

        penaltyPaidAmount:
            row.penaltyPaidAmount ?? 0,

        penaltyWaivedAmount:
            row.penaltyWaivedAmount ?? 0,

        status:
            row.status
    }));

    check(
        JSON.stringify(loan)===before,
        "MATURITY_ORIGINAL_LOAN_MUTATED"
    );

    return {

        loan:{
            ...loan,

            [field]:nextSchedule,

            outstanding:0,

            status:"CLOSED",

            updatedAt:server.timestamp,

            maturitySettlement:evidence
        },

        collection:{

            paymentAmount:
                settlement.cashReceived,

            penaltyAmount:
                settlement.penaltyReceived,

            discountAmount:
                settlement.discountAmount,

            emiWaiverAmount:
                settlement.interestWaiver,

            penaltyWaiverAmount:
                settlement.penaltyWaiver,

            principalReceived:
                settlement.principalReceived,

            additionalInterestReceived:
                accruedInterestCash/100,

            advanceAdjustment:0,

            outstandingBalance:0,

            selectedEmiNumbers:
                [...request.selectedEmiNumbers],

            maturitySettlement:evidence,

            receiptSnapshot:{

                version:1,

                previousOutstanding:
                    loan.outstanding,

                amountReceived:
                    settlement.cashReceived,

                penaltyReceived:
                    settlement.penaltyReceived,

                discountAmount:
                    settlement.discountAmount,

                remainingOutstanding:0,

                selectedEmiNumbers:
                    [...request.selectedEmiNumbers],

                totalEmis:
                    installments.length,

                remainingEmis:0,

                scheduleAvailable:true,

                capturedAt:
                    server.timestamp,

                installments,

                maturitySettlement:evidence
            }
        }
    };
}

module.exports={
    isMatured,
    projectMaturityForPersistence
};
