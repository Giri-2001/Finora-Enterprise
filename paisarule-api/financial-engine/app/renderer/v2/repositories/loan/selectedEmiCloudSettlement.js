
"use strict";

const {
    projectManualPenaltyScheduleSettlement
} = require("./manualPenaltyScheduleSettlement");

const {
    getPersistedSchedule
} = require("./existingLoanProjection");

function cents(value){

    if(typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0){

        throw Error("INVALID_MONEY");
    }

    const scaled = value * 100;
    const rounded = Math.round(scaled);

    if(!Number.isSafeInteger(rounded) ||
        Math.abs(scaled-rounded)>0.000001){

        throw Error("INVALID_MONEY_PRECISION");
    }

    return rounded;
}

function projectSelectedEmiWithoutWaiver(
    loan,
    input
){

    if(!loan || loan.status === "CLOSED" ||
        cents(loan.outstanding) <= 0){

        throw Error("LOAN_NOT_COLLECTIBLE");
    }

    if(!Array.isArray(input.selectedEmiNumbers) ||
        input.selectedEmiNumbers.length === 0){

        throw Error("SELECTED_EMI_REQUIRED");
    }

    if(input.discountAmount !== 0 ||
        input.manualPrincipalAmount !== 0){

        throw Error("UNSUPPORTED_SETTLEMENT_MODE");
    }

    const selected =
        new Set(input.selectedEmiNumbers);

    if(selected.size !==
        input.selectedEmiNumbers.length ||
        [...selected].some(
            n=>!Number.isSafeInteger(n) || n<=0
        )){

        throw Error("INVALID_SELECTED_EMI");
    }

    const persisted = getPersistedSchedule(loan);

    if(!persisted.field ||
        !persisted.schedule?.length){

        throw Error("PERSISTED_SCHEDULE_REQUIRED");
    }

    const original = JSON.stringify(loan);

    const rows = persisted.schedule.filter(
        row=>selected.has(row.installmentNumber)
    );

    if(rows.length !== selected.size){

        throw Error("SELECTED_EMI_NOT_FOUND");
    }

    for(const row of rows){

        const status = String(
            row.status ?? ""
        ).toLowerCase();

        if(["paid","overdue paid","preclosed"]
            .includes(status)){

            throw Error("EMI_ALREADY_SETTLED");
        }
    }

    // Existing penalty and EMI allocation engine.
    // Only selected installments are passed in.

    const plan = projectManualPenaltyScheduleSettlement(
        rows.map(row=>({...row})),
        input.cashReceived,
        0,
        input.receiptNumber,
        input.receiptDate,
        Number(loan.lateFee ?? 0),
        loan.outstanding
    );

    const cash = cents(input.cashReceived);
    const emi = cents(plan.emiReceived);
    const penalty = cents(plan.penaltyReceived);
    const previous = cents(loan.outstanding);

    if(cash <= 0 ||
        emi + penalty !== cash ||
        cents(plan.principalReceived) !== 0 ||
        penalty !== cents(input.penaltyReceived) ||
        emi > previous){

        throw Error("SELECTED_EMI_CASH_MISMATCH");
    }

    const updatedRows = new Map(
        plan.schedule.map(row=>[
            row.installmentNumber,row
        ])
    );

    if(updatedRows.size !== selected.size){

        throw Error("SELECTED_EMI_PROJECTION_INVALID");
    }

    const schedule = persisted.schedule.map(row=>{

        if(!selected.has(row.installmentNumber)){

            return {...row};
        }

        const next = updatedRows.get(
            row.installmentNumber
        );

        if(!next){

            throw Error("PROJECTED_EMI_MISSING");
        }

        return next;
    });

    const remaining = previous - emi;

    // Full-close cases require separate verified
    // closure handling before release.

    if(remaining === 0 &&
        schedule.some(row=>
            !["paid","overdue paid","preclosed"]
                .includes(
                    String(row.status ?? "")
                        .toLowerCase()
                )
        )){

        throw Error("CLOSURE_RECONCILIATION_REQUIRED");
    }

    if(JSON.stringify(loan)!==original){

        throw Error("ORIGINAL_LOAN_MUTATED");
    }

    return {
        loan:{
            ...loan,
            [persisted.field]:schedule,
            outstanding:remaining/100,
            status:remaining===0
                ? "CLOSED"
                : "ACTIVE"
        },
        emiReceived:emi/100,
        penaltyReceived:penalty/100,
        cashReceived:cash/100
    };
}

module.exports = {
    projectSelectedEmiWithoutWaiver
};
