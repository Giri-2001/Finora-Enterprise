
"use strict";

function check(value,message){

    if(!value){
        throw Error(message);
    }
}

function moneyCents(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "PRINCIPAL_INVALID_MONEY"
    );

    const cents=Math.round(value*100);

    check(
        Number.isSafeInteger(cents) &&
        Math.abs(value*100-cents)<0.000001,
        "PRINCIPAL_INVALID_PRECISION"
    );

    return cents;
}

function calculateProtectedEligibility(input){

    const interest=moneyCents(
        input.interestAmount
    );

    const principal=moneyCents(
        input.principalAmount
    );

    const amount=moneyCents(
        input.installmentAmount
    );

    const paid=moneyCents(
        input.paidAmount ?? 0
    );

    const waived=moneyCents(
        input.waivedAmount ?? 0
    );

    const penalty=moneyCents(
        input.remainingPenalty
    );

    check(
        interest+principal===amount,
        "PRINCIPAL_COMPONENT_MISMATCH"
    );

    check(
        paid+waived<=amount,
        "PRINCIPAL_HISTORY_INVALID"
    );

    check(
        waived<=interest,
        "EXISTING_PRINCIPAL_WAIVER_DETECTED"
    );

    // Conservative allocation:
    // Previously satisfied interest is not
    // eligible for another discount.

    const remainingInterest=Math.max(
        0,
        interest-paid-waived
    );

    const remainingEmi=amount-paid-waived;

    const protectedPrincipal=
        remainingEmi-remainingInterest;

    check(
        protectedPrincipal>=0 &&
        protectedPrincipal<=principal,
        "PRINCIPAL_RECONCILIATION_FAILED"
    );

    const actualEligible=
        remainingInterest+penalty;

    // Final principal-bearing EMI:
    // Interest discount capped at 70%; penalty separately eligible.
    // Do not create additional interest here.

    const interestLimit=Number(
        BigInt(interest)*70n/100n
    );

    const unusedInterestLimit=Math.max(
        0,
        interestLimit-waived
    );

    const ceiling=
        Math.min(
            remainingInterest,
            unusedInterestLimit
        )+penalty;

    check(
        Number.isSafeInteger(actualEligible) &&
        Number.isSafeInteger(ceiling),
        "DISCOUNT_CEILING_OVERFLOW"
    );

    return {

        principalCents:
            protectedPrincipal,

        interestCents:
            remainingInterest,

        penaltyCents:
            penalty,

        maximumDiscountCents:
            Math.min(actualEligible,ceiling),

        maximumDiscount:
            Math.min(actualEligible,ceiling)/100
    };
}

module.exports={
    calculateProtectedEligibility
};
