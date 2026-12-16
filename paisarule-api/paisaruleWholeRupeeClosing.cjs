"use strict";

const {
    quoteDailyClosing
}=require("./paisaruleDailyClosingFoundation.cjs");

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
        "CLOSING_INVALID_MONEY"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "CLOSING_INVALID_PRECISION"
    );

    return n;
}

function roundClosingQuote(quote){

    const principal=cents(quote.principal);

    const scheduledInterest=
        cents(quote.unpaidInterest);

    const accruedInterest=
        cents(quote.additionalInterest);

    const penalty=cents(quote.unpaidPenalty);

    const raw=cents(quote.totalPayable);

    const interest=
        scheduledInterest+accruedInterest;

    check(
        Number.isSafeInteger(interest) &&
        principal+interest+penalty===raw,
        "CLOSING_COMPONENT_MISMATCH"
    );

    // Nearest rupee, half-up.
    const payable=Math.round(raw/100)*100;

    check(
        Number.isSafeInteger(payable),
        "CLOSING_ROUNDING_OVERFLOW"
    );

    const adjustment=payable-raw;

    const settledInterest=interest+adjustment;

    // Principal and penalty are protected.
    // Do not silently waive either to round.
    check(
        settledInterest>=0,
        "CLOSING_ROUNDING_PRINCIPAL_PROTECTED"
    );

    check(
        principal+settledInterest+penalty===payable,
        "CLOSING_ROUNDING_RECONCILIATION_FAILED"
    );

    return Object.freeze({

        ...quote,

        rawTotalPayable:raw/100,

        rawInterest:interest/100,

        settlementInterest:settledInterest/100,

        roundingAdjustment:adjustment/100,

        totalPayable:payable/100,

        principalWaiver:0,

        roundingPolicy:"NEAREST_WHOLE_RUPEE_HALF_UP",

        displayAmount:
            new Intl.NumberFormat("en-IN",{
                minimumFractionDigits:0,
                maximumFractionDigits:0
            }).format(payable/100)
    });
}

function quoteWholeRupeeClosing(input){

    return roundClosingQuote(
        quoteDailyClosing(input)
    );
}

function validateClosingCash(quote,cashReceived){

    check(
        Number.isSafeInteger(cashReceived) &&
        cashReceived>=0,
        "CLOSING_WHOLE_RUPEE_CASH_REQUIRED"
    );

    check(
        cashReceived===quote.totalPayable,
        "CLOSING_CASH_MISMATCH"
    );

    check(
        cents(quote.principal)+
        cents(quote.settlementInterest)+
        cents(quote.unpaidPenalty)===
        cents(cashReceived),
        "CLOSING_CASH_RECONCILIATION_FAILED"
    );

    return Object.freeze({

        cashReceived,

        principalReceived:quote.principal,

        interestReceived:quote.settlementInterest,

        penaltyReceived:quote.unpaidPenalty,

        roundingAdjustment:quote.roundingAdjustment,

        principalWaiver:0,

        settlementBalance:0
    });
}

module.exports=Object.freeze({

    roundClosingQuote,

    quoteWholeRupeeClosing,

    validateClosingCash
});