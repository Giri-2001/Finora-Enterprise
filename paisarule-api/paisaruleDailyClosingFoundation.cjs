"use strict";

const {
    dateOnly
}=require("./paisaruleCollectionDateHelper.D521.cjs");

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
        "INVALID_CLOSING_MONEY"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "INVALID_CLOSING_PRECISION"
    );

    return n;
}

function calendarDays(start,end){

    start=dateOnly(start);
    end=dateOnly(end);

    check(
        end>=start,
        "CLOSING_DATE_ORDER_INVALID"
    );

    const days=(
        Date.parse(end)-Date.parse(start)
    )/86400000;

    check(
        Number.isSafeInteger(days) &&
        days>=0,
        "INVALID_CLOSING_DAYS"
    );

    return days;
}

/*
 * Calculation foundation only.
 *
 * Caller must provide verified unpaid balances
 * and non-overlapping principal accrual periods.
 *
 * No database access.
 * No invented penalties.
 * No interest on penalties.
 */

function quoteDailyClosing(input){

    check(
        input && typeof input==="object",
        "CLOSING_INPUT_REQUIRED"
    );

    const date=dateOnly(input.collectionDate);

    check(
        date<=dateOnly(input.serverDate),
        "CLOSING_FUTURE_DATE"
    );

    const principal=cents(input.principal);
    const interest=cents(input.unpaidInterest);
    const penalty=cents(input.unpaidPenalty);

    const rate=input.monthlyRatePercent;

    check(
        typeof rate==="number" &&
        Number.isFinite(rate) &&
        rate>=0,
        "CLOSING_RATE_INVALID"
    );

    const days=calendarDays(
        input.accrualStartDate,
        date
    );

    /*
     * Monthly simple interest / 30 days.
     * Round cumulative interest to paise once.
     * Do not round every individual day.
     */

    const accrued=Math.round(
        principal*rate*days/3000
    );

    check(
        Number.isSafeInteger(accrued) &&
        accrued>=0,
        "CLOSING_INTEREST_OVERFLOW"
    );

    const payable=
        principal+interest+penalty+accrued;

    check(
        Number.isSafeInteger(payable),
        "CLOSING_AMOUNT_OVERFLOW"
    );

    return Object.freeze({

        collectionDate:date,

        accrualStartDate:
            dateOnly(input.accrualStartDate),

        accrualDays:days,

        principal:principal/100,

        unpaidInterest:interest/100,

        unpaidPenalty:penalty/100,

        monthlyRatePercent:rate,

        dailyInterest:
            principal*rate/300000,

        additionalInterest:accrued/100,

        totalPayable:payable/100,

        calculationBasis:
            "SIMPLE_DAILY_30_DAY_MONTH"

    });
}

module.exports=Object.freeze({
    calendarDays,
    quoteDailyClosing
});