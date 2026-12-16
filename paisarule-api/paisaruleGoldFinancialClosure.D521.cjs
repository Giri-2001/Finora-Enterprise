
"use strict";

function check(condition,code){

    if(!condition){

        const error=Error(code);
        error.code=code;

        throw error;
    }
}

function cents(value,field){

    check(

        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0 &&
        Number.isSafeInteger(
            Math.round(value*100)
        ) &&
        Math.abs(
            value*100-Math.round(value*100)
        )<=0.000001,

        "INVALID_GOLD_SETTLEMENT_MONEY:"+field
    );

    return Math.round(value*100);
}

function assertFinancialClosure(loan){

    check(

        loan &&
        typeof loan==="object" &&
        loan.status==="CLOSED" &&
        loan.outstanding===0,

        "GOLD_RELEASE_REQUIRES_FULL_SETTLEMENT"
    );

    const fields=[

        "schedule",

        "emiSchedule",

        "installments"

    ].filter(
        key=>Array.isArray(loan[key])
    );

    check(

        fields.length===1,

        "GOLD_RELEASE_SCHEDULE_AMBIGUOUS"
    );

    const schedule=loan[fields[0]];

    check(

        schedule.length>0,

        "GOLD_RELEASE_SCHEDULE_REQUIRED"
    );

    const seen=new Set();

    for(const row of schedule){

        check(

            row &&
            typeof row==="object" &&
            Number.isSafeInteger(
                row.installmentNumber
            ) &&
            row.installmentNumber>0 &&
            !seen.has(row.installmentNumber),

            "GOLD_RELEASE_INVALID_EMI_IDENTITY"
        );

        seen.add(
            row.installmentNumber
        );

        const amount=cents(

            row.installmentAmount,

            "installmentAmount"
        );

        const principal=cents(

            row.principalAmount,

            "principalAmount"
        );

        const interest=cents(

            row.interestAmount,

            "interestAmount"
        );

        const paid=cents(

            row.paidAmount ?? 0,

            "paidAmount"
        );

        const waived=cents(

            row.waivedAmount ?? 0,

            "waivedAmount"
        );

        check(

            amount===principal+interest,

            "GOLD_RELEASE_EMI_COMPONENT_MISMATCH"
        );

        check(

            waived<=interest,

            "GOLD_RELEASE_PRINCIPAL_WAIVER_DENIED"
        );

        check(

            paid+waived===amount,

            "GOLD_RELEASE_UNSETTLED_EMI"
        );

        const penalty=cents(

            row.penaltyAmount ?? 0,

            "penaltyAmount"
        );

        const penaltyPaid=cents(

            row.penaltyPaidAmount ?? 0,

            "penaltyPaidAmount"
        );

        const penaltyWaived=cents(

            row.penaltyWaivedAmount ?? 0,

            "penaltyWaivedAmount"
        );

        check(

            penaltyPaid+penaltyWaived===penalty,

            "GOLD_RELEASE_UNSETTLED_PENALTY"
        );

        const status=String(
            row.status ?? ""
        ).trim().toLowerCase();

        check(

            [
                "paid",
                "overdue paid",
                "preclosed"
            ].includes(status),

            "GOLD_RELEASE_EMI_STATUS_NOT_SETTLED"
        );
    }

    return true;
}

module.exports=Object.freeze({

    assertFinancialClosure
});
