"use strict";

const {
    dateOnly
}=require("./paisaruleCollectionDateHelper.D521.cjs");

const {
    roundClosingQuote
}=require("./paisaruleWholeRupeeClosing.cjs");

function check(condition,message){

    if(!condition){
        throw Error(message);
    }
}

function cents(value){

    const n=Math.round(value*100);

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0 &&
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "CLOSING_INVALID_MONEY"
    );

    return n;
}

function days(start,end){

    const result=(
        Date.parse(dateOnly(end)+"T00:00:00Z")-
        Date.parse(dateOnly(start)+"T00:00:00Z")
    )/86400000;

    check(
        Number.isSafeInteger(result) &&
        result>=0,
        "CLOSING_INVALID_DAY_INTERVAL"
    );

    return result;
}

/*
 * Isolated integration candidate.
 *
 * The interest coverage evidence must be supplied
 * by a verified server history reader.
 *
 * Never accept these values from the browser.
 * No database access or financial persistence.
 */

function createDailyClosingCalculator(scheduleEvidence){

    check(
        typeof scheduleEvidence==="function",
        "CLOSING_SCHEDULE_AUTHORITY_REQUIRED"
    );

    return function quote(
        loan,
        collectionDate,
        serverDate,
        history,
        extraPenaltyEvidence
    ){

        check(
            loan &&
            loan.status==="ACTIVE" &&
            loan.interestType==="interestOnly",
            "CLOSING_ACTIVE_INTEREST_ONLY_REQUIRED"
        );

        const date=dateOnly(collectionDate);

        check(
            date>=dateOnly(loan.loanDate) &&
            date<=dateOnly(serverDate),
            "CLOSING_DATE_INVALID"
        );

        const evidence=scheduleEvidence(loan,date);

        const rows=[...evidence.schedule].sort(
            (a,b)=>dateOnly(a.dueDate)
                .localeCompare(dateOnly(b.dueDate))
        );

        const maturity=dateOnly(
            rows.at(-1).dueDate
        );

        let principal=0;
        let unpaidInterest=0;

        for(const row of rows){

            if(row.paidDate){

                check(
                    dateOnly(row.paidDate)<=date,
                    "CLOSING_LATER_PAYMENT_EXISTS"
                );
            }

            const p=cents(row.principalAmount ?? 0);
            const i=cents(row.interestAmount);

            const settled=
                cents(row.paidAmount ?? 0)+
                cents(row.waivedAmount ?? 0);

            const remainingInterest=
                Math.max(0,i-settled);

            const remainingPrincipal=
                p-Math.max(0,settled-i);

            check(
                remainingPrincipal>=0,
                "CLOSING_PRINCIPAL_HISTORY_INVALID"
            );

            principal+=remainingPrincipal;

            unpaidInterest+=remainingInterest;
        }

        check(
            principal+unpaidInterest===evidence.debt &&
            
            principal>0,
            "CLOSING_DEBT_RECONCILIATION_FAILED"
        );

        check(
            history &&
            history.verified===true &&
            history.loanId===loan.id &&
            history.throughDate===date &&
            history.principal===principal/100 &&
            history.monthlyRatePercent===loan.interest,
            "CLOSING_INTEREST_HISTORY_REQUIRED"
        );

        const rate=history.monthlyRatePercent;

        check(
            typeof rate==="number" &&
            Number.isFinite(rate) &&
            rate>=0,
            "CLOSING_INTEREST_RATE_INVALID"
        );

        let earnedInterest=0;
        let additionalInterest=0;
        let accruedDays=0;
        let futureInterestSaving=0;

        if(date<maturity){

            /*
             * Verified unpaid interest at a known
             * historical accrual anchor.
             *
             * The server history reader must handle
             * earlier principal changes and advances.
             */

            const anchor=dateOnly(
                history.accrualStartDate
            );

            check(
                anchor>=dateOnly(loan.loanDate) &&
                anchor<=maturity,
                "CLOSING_ACCRUAL_ANCHOR_INVALID"
            );

            earnedInterest=cents(
                history.unpaidInterestAtAnchor
            );

            accruedDays=date>anchor
                ? days(anchor,date)
                : 0;

            additionalInterest=Math.round(
                principal*rate/100/30*accruedDays
            );

            check(
                Number.isSafeInteger(additionalInterest) &&
                earnedInterest+additionalInterest<=unpaidInterest,
                "CLOSING_PREMATURITY_INTEREST_REVIEW"
            );

            futureInterestSaving=
                unpaidInterest-
                earnedInterest-
                additionalInterest;

        }else{

            earnedInterest=unpaidInterest;

            accruedDays=days(maturity,date);

            additionalInterest=Math.round(
                principal*rate/100/30*accruedDays
            );
        }

        check(
            extraPenaltyEvidence &&
            extraPenaltyEvidence.verified===true &&
            extraPenaltyEvidence.loanId===loan.id &&
            extraPenaltyEvidence.throughDate===date &&
            extraPenaltyEvidence.separateFromSchedule===true,
            "CLOSING_EXTRA_PENALTY_AUTHORITY_REQUIRED"
        );

        const extra=cents(
            extraPenaltyEvidence.amount
        );

        check(
            date>maturity || extra===0,
            "CLOSING_EARLY_RECURRING_PENALTY"
        );

        const penalty=evidence.penalty+extra;

        const raw=
            principal+
            earnedInterest+
            additionalInterest+
            penalty;

        check(
            [
                principal,
                earnedInterest,
                additionalInterest,
                penalty,
                raw
            ].every(Number.isSafeInteger),
            "CLOSING_AMOUNT_OVERFLOW"
        );

        return roundClosingQuote({

            loanId:loan.id,

            collectionDate:date,

            maturityDate:maturity,

            principal:principal/100,

            unpaidInterest:earnedInterest/100,

            additionalInterest:
                additionalInterest/100,

            unpaidPenalty:penalty/100,

            schedulePenalty:evidence.penalty/100,

            recurringPenalty:extra/100,

            accruedDays,

            originalOutstanding:evidence.debt/100,

            futureInterestSaving:
                futureInterestSaving/100,

            totalPayable:raw/100
        });
    };
}

module.exports=Object.freeze({
    createDailyClosingCalculator
});