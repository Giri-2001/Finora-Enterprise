
"use strict";

const {
    dateOnly
}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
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
        "MATURITY_INVALID_MONEY"
    );

    const n=Math.round(value*100);

    check(
        Number.isSafeInteger(n) &&
        Math.abs(value*100-n)<0.000001,
        "MATURITY_INVALID_PRECISION"
    );

    return n;
}

function safe(value){

    check(
        Number.isSafeInteger(value) &&
        value>=0,
        "MATURITY_AMOUNT_OVERFLOW"
    );

    return value;
}

function addMonths(date,count){

    const [y,m,d]=date.split("-").map(Number);

    const target=new Date(
        Date.UTC(y,m-1+count,1)
    );

    const lastDay=new Date(
        Date.UTC(
            target.getUTCFullYear(),
            target.getUTCMonth()+1,
            0
        )
    ).getUTCDate();

    target.setUTCDate(
        Math.min(d,lastDay)
    );

    return target.toISOString()
        .slice(0,10);
}

function completedMonths(start,end){

    start=dateOnly(start);
    end=dateOnly(end);

    check(
        end>=start,
        "MATURITY_DATE_ORDER_INVALID"
    );

    const [sy,sm]=start.split("-").map(Number);
    const [ey,em]=end.split("-").map(Number);

    let months=(ey-sy)*12+em-sm;

    if(addMonths(start,months)>end){

        months--;
    }

    return safe(months);
}

function quoteMaturitySettlement(
    loan,
    collectionDate,
    serverDate,
    contract
){

    check(
        loan &&
        loan.status==="ACTIVE" &&
        loan.interestType==="interestOnly" &&
        cents(loan.outstanding)>0,
        "MATURITY_ACTIVE_LOAN_REQUIRED"
    );

    // Not a client request field.
    // Authenticated service must resolve this
    // from persisted contract/charge evidence.

    check(
        contract &&
        contract.loanId===loan.id &&
        contract.policyId &&
        contract.simpleMonthlyInterest===true &&
        contract.completedMonthsOnly===true,
        "MATURITY_CONTRACT_POLICY_REQUIRED"
    );

    const date=dateOnly(collectionDate);

    check(
        date<=dateOnly(serverDate),
        "MATURITY_FUTURE_DATE_REJECTED"
    );

    check(
        date>=dateOnly(loan.loanDate),
        "MATURITY_BEFORE_LOAN_DATE"
    );

    const keys=[
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(
        key=>Array.isArray(loan[key])
    );

    check(
        keys.length===1 &&
        loan[keys[0]].length>0,
        "MATURITY_SCHEDULE_REQUIRED"
    );

    const field=keys[0];
    const schedule=loan[field];

    const ordered=[...schedule].sort(
        (a,b)=>
            dateOnly(a.dueDate).localeCompare(
                dateOnly(b.dueDate)
            )
    );

    const last=ordered.at(-1);

    const maturity=dateOnly(
        last.dueDate
    );

    check(
        date>maturity,
        "MATURITY_NOT_EXPIRED"
    );

    const seen=new Set();

    let totalBalance=0;
    let finalBalance=0;
    let finalPrincipal=0;
    let finalInterest=0;
    let unpaidPenalty=0;

    for(const row of ordered){

        check(
            Number.isSafeInteger(
                row.installmentNumber
            ) &&
            row.installmentNumber>0 &&
            !seen.has(row.installmentNumber),
            "MATURITY_EMI_ID_INVALID"
        );

        seen.add(row.installmentNumber);

        const amount=cents(
            row.installmentAmount
        );

        const principal=cents(
            row.principalAmount
        );

        const interest=cents(
            row.interestAmount
        );

        const paid=cents(
            row.paidAmount ?? 0
        );

        const waived=cents(
            row.waivedAmount ?? 0
        );

        const penalty=cents(
            row.penaltyAmount ?? 0
        );

        const penaltyPaid=cents(
            row.penaltyPaidAmount ?? 0
        );

        const penaltyWaived=cents(
            row.penaltyWaivedAmount ?? 0
        );

        check(
            principal+interest===amount &&
            paid+waived<=amount &&
            waived<=interest &&
            penaltyPaid+penaltyWaived<=penalty,
            "MATURITY_HISTORY_INVALID"
        );

        const balance=amount-paid-waived;

        const penaltyBalance=
            penalty-penaltyPaid-penaltyWaived;

        totalBalance=safe(
            totalBalance+balance
        );

        const settled=[
            "paid",
            "overdue paid",
            "preclosed"
        ].includes(
            String(row.status)
                .trim().toLowerCase()
        );

        // Final-only settlement candidate.
        // Earlier unpaid EMIs need a separate
        // authoritative multi-row settlement.

        if(row!==last){

            check(
                settled &&
                balance===0 &&
                penaltyBalance===0,
                "MATURITY_EARLIER_EMI_PENDING"
            );

            continue;
        }

        check(
            !settled &&
            principal>0 &&
            balance>0,
            "MATURITY_FINAL_EMI_REQUIRED"
        );

        // No inferred post-maturity principal
        // adjustments or prior partial payments.

        check(
            paid===0 &&
            waived===0,
            "MATURITY_PARTIAL_HISTORY_REQUIRED"
        );

        finalBalance=balance;
        finalPrincipal=principal;
        finalInterest=interest;
        unpaidPenalty=penaltyBalance;
    }

    check(
        totalBalance===cents(loan.outstanding) &&
        totalBalance===finalBalance,
        "MATURITY_OUTSTANDING_MISMATCH"
    );

    check(
        dateOnly(contract.accrualStartDate)
            ===maturity,
        "MATURITY_ACCRUAL_BASELINE_INVALID"
    );

    const months=completedMonths(
        maturity,date
    );

    const rate=contract.monthlyRatePercent;

    check(
        typeof rate==="number" &&
        Number.isFinite(rate) &&
        rate>=0 &&
        rate===loan.interest,
        "MATURITY_CONTRACT_RATE_MISMATCH"
    );

    // Simple interest on unpaid principal only.
    // No compounding or interest on penalties.

    const extraInterest=safe(
        Math.round(
            finalPrincipal*
            rate/100*
            months
        )
    );

    // Additional penalty must be separately
    // verified from contractual charge evidence.
    // No invented monthly penalty recurrence.

    const extraPenalty=cents(
        contract.verifiedAdditionalPenalty
    );

    check(
        dateOnly(
            contract.penaltyEvidenceThroughDate
        )===date,
        "MATURITY_PENALTY_EVIDENCE_DATE_MISMATCH"
    );

    const totalInterest=safe(
        finalInterest+extraInterest
    );

    const totalPenalty=safe(
        unpaidPenalty+extraPenalty
    );

    const charges=safe(
        totalInterest+totalPenalty
    );

    // R199: Protect principal and permit eligible
    // penalty waiver plus up to 70% of interest.
    const interestDiscountLimit=safe(
        Math.floor(totalInterest*0.70)
    );

    const eligible=safe(
        totalPenalty+interestDiscountLimit
    );

    const payable=safe(
        finalPrincipal+charges
    );

    return {

        loanId:loan.id,
        finalEmiNumber:last.installmentNumber,
        maturityDate:maturity,
        settlementDate:date,
        completedMonths:months,

        principal:finalPrincipal/100,

        originalOutstanding:
            finalBalance/100,

        originalInterest:
            finalInterest/100,

        additionalInterest:
            extraInterest/100,

        additionalPenalty:
            extraPenalty/100,

        totalInterest:
            totalInterest/100,

        totalPenalty:
            totalPenalty/100,

        totalPayable:
            payable/100,

        maximumDiscount:
            eligible/100,

        minimumCash:
            (payable-eligible)/100
    };
}

function calculateMaturitySettlement(
    quote,
    discountAmount,
    cashReceived
){

    const discount=cents(
        discountAmount
    );

    const cash=cents(
        cashReceived
    );

    const principal=cents(
        quote.principal
    );

    const interest=cents(
        quote.totalInterest
    );

    const penalty=cents(
        quote.totalPenalty
    );

    check(
        discount<=cents(
            quote.maximumDiscount
        ),
        "MATURITY_DISCOUNT_EXCEEDS_CAP"
    );

    // Owner concession: penalty first,
    // remaining discount to interest.

    const penaltyWaiver=Math.min(
        penalty,discount
    );

    const interestWaiver=
        discount-penaltyWaiver;

    check(
        interestWaiver<=interest,
        "MATURITY_PRINCIPAL_WAIVER_FORBIDDEN"
    );

    const interestReceived=
        interest-interestWaiver;

    const penaltyReceived=
        penalty-penaltyWaiver;

    const expected=safe(
        principal+
        interestReceived+
        penaltyReceived
    );

    check(
        cash===expected &&
        cash>=principal,
        "MATURITY_CASH_MISMATCH"
    );

    return {

        principalReceived:
            principal/100,

        interestReceived:
            interestReceived/100,

        penaltyReceived:
            penaltyReceived/100,

        interestWaiver:
            interestWaiver/100,

        penaltyWaiver:
            penaltyWaiver/100,

        principalWaiver:0,

        discountAmount:
            discount/100,

        cashReceived:
            cash/100,

        settlementBalance:0
    };
}

module.exports={
    completedMonths,
    quoteMaturitySettlement,
    calculateMaturitySettlement
};
