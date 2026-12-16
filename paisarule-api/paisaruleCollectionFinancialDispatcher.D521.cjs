
"use strict";

const root =
    "./financial-engine/app/renderer/v2/";

const {
    getPersistedSchedule,
    prepareManualLoanForAtomicSettlement
} = require(
    root+"repositories/loan/existingLoanProjection.js"
);

const {
    projectSelectedEmiWithoutWaiver
} = require(
    root+"repositories/loan/selectedEmiCloudSettlement.js"
);

const {
    projectSelectedEmiWaiverLoan
} = require(
    root+"repositories/loan/selectedEmiWaiverLoanProjection.js"
);

const {
    preparePrecloseLoanProjection
} = require(
    root+"storage/precloseLoanProjection.js"
);

function requireValue(condition,message){

    if(!condition){
        throw Error(message);
    }
}

function cents(value){

    requireValue(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "INVALID_PAYMENT_AMOUNT"
    );

    const result = Math.round(value*100);

    requireValue(
        Number.isSafeInteger(result) &&
        Math.abs(value*100-result)<0.000001,
        "INVALID_PAYMENT_PRECISION"
    );

    return result;
}

function dateValid(value){

    return typeof value==="string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString()
            .slice(0,10)===value;
}

function projectCollectionFinancials(
    loan,
    request,
    server
){

    requireValue(
        loan &&
        loan.id===request.loanId &&
        String(loan.status).toUpperCase()==="ACTIVE" &&
        cents(loan.outstanding)>0,
        "COLLECTIBLE_LOAN_REQUIRED"
    );

    requireValue(
        server &&
        typeof server.receiptNumber==="string" &&
        dateValid(server.serverDate) &&
        Number.isFinite(Date.parse(server.timestamp)),
        "SERVER_SETTLEMENT_CONTEXT_REQUIRED"
    );

    const date = request.receiptDate;

    requireValue(
        dateValid(date) &&
        dateValid(String(loan.loanDate).slice(0,10)) &&
        date>=String(loan.loanDate).slice(0,10) &&
        date<=server.serverDate,
        "COLLECTION_DATE_INVALID"
    );

    const cash = cents(request.cashReceived);
    const penalty = cents(request.penaltyReceived);
    const discount = cents(request.discountAmount);
    const principal = cents(request.manualPrincipalAmount);

    requireValue(
        cash>0 &&
        penalty<=cash &&
        principal<=cash-penalty,
        "COLLECTION_CASH_INVALID"
    );

    const selection = request.selectedEmiNumbers;

    requireValue(
        Array.isArray(selection) &&
        selection.every(
            n=>Number.isSafeInteger(n) && n>0
        ) &&
        new Set(selection).size===selection.length,
        "INVALID_EMI_SELECTION"
    );

    const persisted = getPersistedSchedule(loan);

    requireValue(
        persisted.field &&
        persisted.schedule?.length,
        "PERSISTED_EMI_SCHEDULE_REQUIRED"
    );

    const original = JSON.stringify(loan);

    let next;

    switch(request.mode){

        case "EMI":

            requireValue(
                selection.length>0 &&
                discount===0 &&
                principal===0,
                "EMI_MODE_MISMATCH"
            );

            next = projectSelectedEmiWithoutWaiver(
                loan,
                {
                    selectedEmiNumbers:selection,
                    cashReceived:cash/100,
                    penaltyReceived:penalty/100,
                    discountAmount:0,
                    manualPrincipalAmount:0,
                    receiptNumber:server.receiptNumber,
                    receiptDate:date
                }
            ).loan;

            break;

        case "MANUAL":

            requireValue(
                selection.length===0 &&
                discount===0,
                "MANUAL_MODE_MISMATCH"
            );

            next = prepareManualLoanForAtomicSettlement(
                loan,
                cash/100,
                {
                    selectedEmiNumbers:[],
                    receiptNumber:server.receiptNumber,
                    paidDate:date,
                    penaltyAmount:penalty/100,
                    discountAmount:0,
                    manualPrincipalAmount:principal/100
                }
            );

            break;

        case "WAIVER":

            requireValue(
                selection.length===1 &&
                discount>0 &&
                principal===0,
                "WAIVER_MODE_MISMATCH"
            );

            const waiver =
                projectSelectedEmiWaiverLoan({
                    outstanding:loan.outstanding,
                    schedule:persisted.schedule,
                    selectedEmiNumbers:selection,
                    configuredLateFee:loan.lateFee ?? 0,
                    collectionDate:date,
                    receiptNumber:server.receiptNumber,
                    cashReceived:cash/100,
                    discountAmount:discount/100
                });

            requireValue(
                cents(waiver.penaltyReceived)===penalty &&
                cents(waiver.penaltyWaived)===discount &&
                cents(waiver.emiReceived)+penalty===cash,
                "WAIVER_CASH_MISMATCH"
            );

            next = {
                ...loan,
                [persisted.field]:waiver.schedule,
                outstanding:waiver.outstanding,
                status:waiver.outstanding===0
                    ? "CLOSED"
                    : "ACTIVE"
            };

            break;

        case "PRECLOSE":

            requireValue(
                selection.length===0 &&
                principal===0 &&
                dateValid(request.paidThroughDate),
                "PRECLOSE_MODE_MISMATCH"
            );

            next = preparePrecloseLoanProjection({
                loan,
                receiptDate:date,
                receiptNumber:server.receiptNumber,
                paidThroughDate:request.paidThroughDate,
                cashReceived:cash/100,
                penaltyReceived:penalty/100,
                futureInterestWaiver:discount/100
            });

            break;

        default:

            throw Error("UNSUPPORTED_COLLECTION_MODE");
    }

    requireValue(
        next &&
        next.id===loan.id &&
        next.customerId===loan.customerId &&
        next.loanNumber===loan.loanNumber,
        "LOAN_PROJECTION_FAILED"
    );

    requireValue(
        cents(next.outstanding)<=cents(loan.outstanding),
        "OUTSTANDING_INCREASE_REJECTED"
    );

    requireValue(
        JSON.stringify(loan)===original,
        "ORIGINAL_LOAN_MUTATED"
    );

    return {
        loan:{
            ...next,
            updatedAt:server.timestamp
        },

        financials:{
            cashReceived:cash/100,
            penaltyReceived:penalty/100,
            discountAmount:discount/100,
            manualPrincipalAmount:principal/100,
            previousOutstanding:loan.outstanding,
            remainingOutstanding:next.outstanding,
            selectedEmiNumbers:[...selection],
            receiptNumber:server.receiptNumber,
            receiptDate:date,
            generatedAt:server.timestamp
        }
    };
}

module.exports = {
    projectCollectionFinancials
};
