
"use strict";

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
        "DISCOUNT_INVALID_AMOUNT"
    );

    const result = Math.round(value*100);

    requireValue(
        Number.isSafeInteger(result) &&
        Math.abs(value*100-result)<0.000001,
        "DISCOUNT_INVALID_PRECISION"
    );

    return result;
}

function dateOnly(value){

    requireValue(
        typeof value==="string",
        "DISCOUNT_DATE_REQUIRED"
    );

    const match =
        /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/
            .exec(value);

    requireValue(
        match &&
        Number.isFinite(Date.parse(match[1])) &&
        new Date(match[1])
            .toISOString().slice(0,10)===match[1],
        "DISCOUNT_DATE_INVALID"
    );

    return match[1];
}

function add(a,b){

    const result = a+b;

    requireValue(
        Number.isSafeInteger(result),
        "DISCOUNT_AMOUNT_OVERFLOW"
    );

    return result;
}

function isSettled(row){

    return [
        "paid",
        "overdue paid",
        "preclosed"
    ].includes(
        String(row.status ?? "")
            .trim().toLowerCase()
    );
}

function getSchedule(loan){

    const fields = [
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(
        key=>Array.isArray(loan[key])
    );

    requireValue(
        fields.length===1 &&
        loan[fields[0]].length>0,
        "DISCOUNT_SCHEDULE_REQUIRED"
    );

    return {
        field:fields[0],
        schedule:loan[fields[0]]
    };
}

const {calculateProtectedEligibility} = require("./paisarulePrincipalProtection.D521.cjs");

function getEligibleDiscount(
    loan,
    selectedEmiNumber,
    collectionDate
){

    requireValue(
        loan &&
        loan.status==="ACTIVE" &&
        cents(loan.outstanding)>0,
        "DISCOUNT_ACTIVE_LOAN_REQUIRED"
    );

    const date = dateOnly(collectionDate);

    requireValue(
        date>=dateOnly(loan.loanDate),
        "DISCOUNT_BEFORE_LOAN_DATE"
    );

    const {field,schedule} =
        getSchedule(loan);

    const seen = new Set();

    let scheduleBalance = 0;

    for(const row of schedule){

        requireValue(
            Number.isSafeInteger(
                row.installmentNumber
            ) &&
            row.installmentNumber>0 &&
            !seen.has(row.installmentNumber),
            "DISCOUNT_EMI_IDENTITY_INVALID"
        );

        seen.add(row.installmentNumber);

        const amount =
            cents(row.installmentAmount);

        const paid =
            cents(row.paidAmount ?? 0);

        const waived =
            cents(row.waivedAmount ?? 0);

        requireValue(
            add(paid,waived)<=amount,
            "DISCOUNT_EMI_HISTORY_INVALID"
        );

        if(isSettled(row)){

            requireValue(
                paid+waived===amount,
                "DISCOUNT_SETTLED_HISTORY_INVALID"
            );
        }

        scheduleBalance = add(
            scheduleBalance,
            amount-paid-waived
        );
    }

    requireValue(
        scheduleBalance===
            cents(loan.outstanding),
        "DISCOUNT_OUTSTANDING_MISMATCH"
    );

    const row = schedule.find(
        item=>
            item.installmentNumber===
            selectedEmiNumber
    );

    requireValue(
        row && !isSettled(row),
        "DISCOUNT_EMI_NOT_ELIGIBLE"
    );

    const amount =
        cents(row.installmentAmount);

    const paid =
        cents(row.paidAmount ?? 0);

    const waived =
        cents(row.waivedAmount ?? 0);

    const remainingEmi =
        amount-paid-waived;

    requireValue(
        remainingEmi>0,
        "DISCOUNT_NO_EMI_BALANCE"
    );

    const existingPenalty =
        cents(row.penaltyAmount ?? 0);

    const penaltyPaid =
        cents(row.penaltyPaidAmount ?? 0);

    const penaltyWaived =
        cents(row.penaltyWaivedAmount ?? 0);

    requireValue(
        add(penaltyPaid,penaltyWaived)
            <=existingPenalty,
        "DISCOUNT_PENALTY_HISTORY_INVALID"
    );

    const overdue =
        dateOnly(row.dueDate)<date;

    const assessedPenalty = overdue
        ? Math.max(
            existingPenalty,
            cents(loan.lateFee ?? 0)
        )
        : existingPenalty;

    const remainingPenalty =
        assessedPenalty-
        penaltyPaid-
        penaltyWaived;

    const protection =
        calculateProtectedEligibility({

            installmentAmount:
                row.installmentAmount,

            interestAmount:
                row.interestAmount,

            principalAmount:
                row.principalAmount,

            paidAmount:
                row.paidAmount ?? 0,

            waivedAmount:
                row.waivedAmount ?? 0,

            remainingPenalty:
                remainingPenalty/100
        });

    return {

        field,
        schedule,
        row,
        overdue,

        protectedPrincipalCents:
            protection.principalCents,

        remainingInterestCents:
            protection.interestCents,

        emiCents:remainingEmi,

        penaltyCents:remainingPenalty,

        assessedPenaltyCents:
            assessedPenalty,

        eligibleDiscountCents:
            protection.maximumDiscountCents,

        eligibleDiscount:
            protection.maximumDiscount
    };
}

function projectExpandedEmiDiscount(
    loan,
    request,
    server
){

    requireValue(
        request.mode==="WAIVER" &&
        Array.isArray(
            request.selectedEmiNumbers
        ) &&
        request.selectedEmiNumbers.length===1 &&
        cents(
            request.manualPrincipalAmount ?? 0
        )===0,
        "SINGLE_EMI_DISCOUNT_REQUIRED"
    );

    requireValue(
        request.loanId===loan.id,
        "DISCOUNT_LOAN_ID_MISMATCH"
    );

    requireValue(
        server &&
        typeof server.receiptNumber==="string" &&
        server.receiptNumber.length>0 &&
        Number.isFinite(
            Date.parse(server.timestamp)
        ),
        "DISCOUNT_SERVER_CONTEXT_REQUIRED"
    );

    const date =
        dateOnly(request.receiptDate);

    requireValue(
        date<=dateOnly(server.serverDate),
        "DISCOUNT_FUTURE_DATE_REJECTED"
    );

    const original =
        JSON.stringify(loan);

    const eligible =
        getEligibleDiscount(
            loan,
            request.selectedEmiNumbers[0],
            date
        );

    const discount =
        cents(request.discountAmount);

    const cash =
        cents(request.cashReceived);

    requireValue(
        discount>=0 &&
        discount<=
            eligible.eligibleDiscountCents,
        "DISCOUNT_EXCEEDS_ELIGIBLE_AMOUNT"
    );

    // Allocation policy:
    // Discount applies to unpaid penalty first,
    // then remaining contractual EMI.

    const penaltyWaiver =
        Math.min(
            eligible.penaltyCents,
            discount
        );

    const emiWaiver =
        discount-penaltyWaiver;

    const penaltyCash =
        eligible.penaltyCents-
        penaltyWaiver;

    const emiCash =
        eligible.emiCents-
        emiWaiver;

    requireValue(
        emiWaiver<=
            eligible.remainingInterestCents &&
        emiCash>=
            eligible.protectedPrincipalCents,
        "PRINCIPAL_DISCOUNT_FORBIDDEN"
    );

    requireValue(
        emiCash>=0 &&
        cash===add(emiCash,penaltyCash),
        "DISCOUNT_CASH_RECONCILIATION_FAILED"
    );

    requireValue(
        cents(request.penaltyReceived)
            ===penaltyCash,
        "DISCOUNT_PENALTY_CASH_MISMATCH"
    );

    const old = eligible.row;

    const changed = {

        ...old,

        paidAmount:
            add(
                cents(old.paidAmount ?? 0),
                emiCash
            )/100,

        waivedAmount:
            add(
                cents(old.waivedAmount ?? 0),
                emiWaiver
            )/100,

        penaltyAmount:
            eligible.assessedPenaltyCents/100,

        penaltyPaidAmount:
            add(
                cents(
                    old.penaltyPaidAmount ?? 0
                ),
                penaltyCash
            )/100,

        penaltyWaivedAmount:
            add(
                cents(
                    old.penaltyWaivedAmount ?? 0
                ),
                penaltyWaiver
            )/100,

        status:eligible.overdue
            ? "Overdue Paid"
            : "Paid",

        paidDate:date,

        receiptNumber:
            server.receiptNumber
    };

    const schedule =
        eligible.schedule.map(row=>
            row.installmentNumber===
                old.installmentNumber
                ? changed
                : row
        );

    const remaining =
        cents(loan.outstanding)-
        eligible.emiCents;

    requireValue(
        remaining>=0,
        "DISCOUNT_NEGATIVE_OUTSTANDING"
    );

    if(remaining===0){

        requireValue(
            schedule.every(row=>

                isSettled(row) &&

                cents(row.paidAmount ?? 0)+
                cents(row.waivedAmount ?? 0)
                    ===cents(row.installmentAmount) &&

                cents(row.penaltyPaidAmount ?? 0)+
                cents(row.penaltyWaivedAmount ?? 0)
                    ===cents(row.penaltyAmount ?? 0)

            ),
            "DISCOUNT_CLOSURE_EVIDENCE_INVALID"
        );
    }

    requireValue(
        JSON.stringify(loan)===original,
        "DISCOUNT_ORIGINAL_LOAN_MUTATED"
    );

    return {

        loan:{
            ...loan,
            [eligible.field]:schedule,
            outstanding:remaining/100,

            status:remaining===0
                ? "CLOSED"
                : "ACTIVE",

            updatedAt:server.timestamp
        },

        financials:{

            cashReceived:cash/100,

            penaltyReceived:
                penaltyCash/100,

            discountAmount:
                discount/100,

            emiWaiver:
                emiWaiver/100,

            penaltyWaiver:
                penaltyWaiver/100,

            emiReceived:
                emiCash/100,

            manualPrincipalAmount:0,

            previousOutstanding:
                loan.outstanding,

            remainingOutstanding:
                remaining/100,

            selectedEmiNumbers:
                [...request.selectedEmiNumbers],

            receiptNumber:
                server.receiptNumber,

            receiptDate:date,

            generatedAt:
                server.timestamp
        }
    };
}

module.exports = {
    getEligibleDiscount,
    projectExpandedEmiDiscount
};
