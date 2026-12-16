"use strict";

const {dateOnly}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

/*
 * Proposed policy for verified contracts only.
 *
 * Never automatically apply this policy
 * to existing legacy contracts.
 *
 * No fixed customer amount.
 * No fixed calendar due day.
 * No database writes.
 */

const POLICY_ID=
    "PAISARULE-DYNAMIC-DUE-DATE-PENALTY-V1";

function check(condition,code){

    if(!condition){
        throw Error(code);
    }
}

function paise(value){

    const n=Math.round(value*100);

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0 &&
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "DYNAMIC_PENALTY_INVALID_AMOUNT"
    );

    return n;
}

function getSchedule(loan){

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
        "DYNAMIC_PENALTY_SCHEDULE_REQUIRED"
    );

    const rows=[...loan[fields[0]]];

    rows.sort(
        (a,b)=>dateOnly(a.dueDate)
            .localeCompare(dateOnly(b.dueDate))
    );

    const dates=rows.map(
        row=>dateOnly(row.dueDate)
    );

    check(
        new Set(dates).size===dates.length,
        "DYNAMIC_PENALTY_DUPLICATE_DUE_DATE"
    );

    return rows;
}

/*
 * Use the original contract cycle day.
 *
 * February and short months are clamped
 * to the last valid calendar day.
 * The original cycle day is restored
 * in the following longer month.
 */

function monthlyDueDate(maturity,cycleDay,offset){

    const [year,month]=
        maturity.split("-").map(Number);

    const first=new Date(
        Date.UTC(year,month-1+offset,1)
    );

    const y=first.getUTCFullYear();

    const m=first.getUTCMonth();

    const last=new Date(
        Date.UTC(y,m+1,0)
    ).getUTCDate();

    const day=Math.min(cycleDay,last);

    return [

        String(y).padStart(4,"0"),

        String(m+1).padStart(2,"0"),

        String(day).padStart(2,"0")

    ].join("-");
}

function calculateDynamicPenalty(
    loan,
    receiptDate,
    verifiedPolicy,
    scheduleEvidence
){

    check(
        loan &&
        loan.status==="ACTIVE" &&
        loan.interestType==="interestOnly" &&
        typeof scheduleEvidence==="function",
        "DYNAMIC_PENALTY_LOAN_INVALID"
    );

    const date=dateOnly(receiptDate);

    check(
        date>=dateOnly(loan.loanDate),
        "DYNAMIC_PENALTY_DATE_INVALID"
    );

    const rows=getSchedule(loan);

    const maturity=dateOnly(
        rows.at(-1).dueDate
    );

    const fee=paise(loan.lateFee);

    /*
     * Ordinary EMI penalties are calculated
     * by the original server authority.
     */

    const evidence=scheduleEvidence(
        loan,date
    );

    check(
        Number.isSafeInteger(evidence.penalty) &&
        evidence.penalty>=0,
        "DYNAMIC_PENALTY_EVIDENCE_INVALID"
    );

    let recurring=0;

    const chargeDates=[];

    if(date>maturity){

        /*
         * Missing or mismatched contractual evidence
         * must never be treated as zero penalty.
         */

        check(
            verifiedPolicy &&
            verifiedPolicy.policyId===POLICY_ID &&
            verifiedPolicy.loanId===loan.id &&
            verifiedPolicy.contractVerified===true &&
            verifiedPolicy.accrualStartDate===maturity &&
            verifiedPolicy.separateFromSchedule===true &&
            verifiedPolicy.frequency==="MONTHLY" &&
            verifiedPolicy.dueDateInclusive===false &&
            verifiedPolicy.noPriorRecurringSettlement===true &&
            typeof verifiedPolicy.sourceReference==="string" &&
            verifiedPolicy.sourceReference.trim().length>0 &&
            paise(verifiedPolicy.penaltyAmount)===fee,
            "DYNAMIC_PENALTY_VERIFIED_POLICY_REQUIRED"
        );

        const cycleDay=verifiedPolicy.cycleDay;

        check(
            Number.isSafeInteger(cycleDay) &&
            cycleDay>=1 &&
            cycleDay<=31,
            "DYNAMIC_PENALTY_CYCLE_DAY_INVALID"
        );

        check(
            monthlyDueDate(maturity,cycleDay,0)
                ===maturity,
            "DYNAMIC_PENALTY_MATURITY_MISMATCH"
        );

        /*
         * Verify the contract cycle day against
         * every authoritative persisted EMI due date.
         */

        for(const row of rows){

            const due=dateOnly(row.dueDate);

            check(
                monthlyDueDate(due,cycleDay,0)
                    ===due,
                "DYNAMIC_PENALTY_SCHEDULE_CYCLE_MISMATCH"
            );
        }

        let finished=false;

        for(let offset=1;offset<=1200;offset++){

            const due=monthlyDueDate(
                maturity,cycleDay,offset
            );

            /*
             * No fee on the due date itself.
             * Only assess when collection date
             * is later than the actual due date.
             */

            if(date<=due){

                finished=true;

                break;
            }

            recurring+=fee;

            check(
                Number.isSafeInteger(recurring),
                "DYNAMIC_PENALTY_OVERFLOW"
            );

            chargeDates.push(due);
        }

        check(
            finished,
            "DYNAMIC_PENALTY_RANGE_EXCEEDED"
        );
    }

    const total=evidence.penalty+recurring;

    check(
        Number.isSafeInteger(total),
        "DYNAMIC_PENALTY_OVERFLOW"
    );

    return Object.freeze({

        loanId:loan.id,

        collectionDate:date,

        maturityDate:maturity,

        configuredLateFee:fee/100,

        schedulePenalty:
            evidence.penalty/100,

        recurringPenalty:
            recurring/100,

        totalPenalty:
            total/100,

        recurringChargeDates:
            Object.freeze(chargeDates),

        previewOnly:true
    });
}

module.exports=Object.freeze({

    POLICY_ID,

    calculateDynamicPenalty,

    monthlyDueDate
});