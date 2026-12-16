
"use strict";

const {
    projectCollectionFinancials
} = require(
    "./paisaruleCollectionFinancialDispatcher.D521.cjs"
);

const {
    getPersistedSchedule
} = require(
    "./financial-engine/app/renderer/v2/repositories/loan/existingLoanProjection.js"
);

function dateOnly(value){

    if(typeof value!=="string"){

        throw Error("INVALID_CLOUD_DATE");
    }

    const match =
        /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/
            .exec(value);

    if(!match){

        throw Error("UNSUPPORTED_CLOUD_DATE_FORMAT");
    }

    const date = match[1];

    if(!Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString()
            .slice(0,10)!==date){

        throw Error("INVALID_CALENDAR_DATE");
    }

    return date;
}

function money(value){

    if(typeof value!=="number" ||
        !Number.isFinite(value) ||
        value<0 ||
        !Number.isSafeInteger(
            Math.round(value*100)
        ) ||
        Math.abs(
            value*100-Math.round(value*100)
        )>0.000001){

        throw Error("INVALID_RECEIPT_MONEY");
    }

    return value;
}

const {projectExpandedEmiDiscount} = require("./paisaruleExpandedEmiDiscount.D521.cjs");
const {projectFullPreclose} = require("./paisaruleEditablePreclose.D521.cjs");

function projectCollectionForPersistence(
    loan,
    request,
    server
){

    const before = JSON.stringify(loan);

    const fields = [
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(
        key=>Array.isArray(loan[key])
    );

    if(fields.length!==1){

        throw Error("AMBIGUOUS_LOAN_SCHEDULE");
    }

    const field = fields[0];

    // Normalize dates for calculation only.
    // Preserve original stored contractual dates.

    const originalRows = loan[field];

    const normalized = {
        ...loan,

        loanDate:
            dateOnly(loan.loanDate),

        [field]:originalRows.map(
            row=>({
                ...row,
                dueDate:dateOnly(row.dueDate)
            })
        )
    };

    const projected = request.mode==="WAIVER"
        ? projectExpandedEmiDiscount(
            normalized,request,server
        )
        : request.mode==="PRECLOSE"
            ? projectFullPreclose(
                normalized,request,server
            )
            : projectCollectionFinancials(
                normalized,request,server
            );

    const after =
        getPersistedSchedule(projected.loan);

    if(after.field!==field ||
        after.schedule.length!==originalRows.length){

        throw Error("SCHEDULE_IDENTITY_CHANGED");
    }

    const originals = new Map(
        originalRows.map(
            row=>[row.installmentNumber,row]
        )
    );

    if(originals.size!==originalRows.length){

        throw Error("DUPLICATE_ORIGINAL_EMI");
    }

    const schedule = after.schedule.map(row=>{

        const original = originals.get(
            row.installmentNumber
        );

        if(!original){

            throw Error("ORIGINAL_EMI_NOT_FOUND");
        }

        if(dateOnly(original.dueDate)!==
            dateOnly(row.dueDate)){

            throw Error("CONTRACTUAL_DATE_CHANGED");
        }

        return {
            ...row,
            dueDate:original.dueDate
        };
    });

    const nextLoan = {
        ...projected.loan,

        loanDate:loan.loanDate,

        [field]:schedule,

        updatedAt:server.timestamp
    };

    const seen = new Set();

    const installments = schedule.map(row=>{

        if(!Number.isSafeInteger(
            row.installmentNumber
        ) ||
            row.installmentNumber<=0 ||
            seen.has(row.installmentNumber)){

            throw Error("RECEIPT_EMI_IDENTITY_INVALID");
        }

        seen.add(row.installmentNumber);

        return {

            number:row.installmentNumber,

            dueDate:row.dueDate,

            amount:
                money(row.installmentAmount),

            paidAmount:
                money(row.paidAmount ?? 0),

            waivedAmount:
                money(row.waivedAmount ?? 0),

            penaltyAmount:
                money(row.penaltyAmount ?? 0),

            ...(row.penaltyPaidAmount===undefined
                ? {}
                : {
                    penaltyPaidAmount:
                        money(row.penaltyPaidAmount)
                }),

            ...(row.penaltyWaivedAmount===undefined
                ? {}
                : {
                    penaltyWaivedAmount:
                        money(row.penaltyWaivedAmount)
                }),

            status:row.status
        };
    });

    const f = projected.financials;

    const precloseEvidence=
        request.mode==="PRECLOSE"

        ? {

            principalReceived:
                money(f.principalReceived),

            interestReceived:
                money(f.interestReceived),

            futureInterestSaving:
                money(f.futureInterestSaving),

            extraAmount:
                money(f.extraAmount),

            maximumExtraAmount:
                money(f.maximumExtraAmount),

            principalWaiver:0
        }

        : {};

    const remainingEmis = installments.filter(
        row=>![
            "paid",
            "overdue paid",
            "preclosed"
        ].includes(
            String(row.status).toLowerCase()
        )
    ).length;

    if(JSON.stringify(loan)!==before){

        throw Error("ORIGINAL_LOAN_MUTATED");
    }

    return {

        loan:nextLoan,

        collection:{

            ...precloseEvidence,

            paymentAmount:
                f.cashReceived,

            penaltyAmount:
                f.penaltyReceived,

            discountAmount:
                f.discountAmount,

            emiWaiverAmount:
                f.emiWaiver ?? 0,

            penaltyWaiverAmount:
                f.penaltyWaiver ?? 0,

            advanceAdjustment:
                f.manualPrincipalAmount,

            outstandingBalance:
                f.remainingOutstanding,

            selectedEmiNumbers:
                [...f.selectedEmiNumbers],

            receiptSnapshot:{

                ...precloseEvidence,

                version:1,

                previousOutstanding:
                    f.previousOutstanding,

                amountReceived:
                    f.cashReceived,

                penaltyReceived:
                    f.penaltyReceived,

                discountAmount:
                    f.discountAmount,

                remainingOutstanding:
                    f.remainingOutstanding,

                selectedEmiNumbers:
                    [...f.selectedEmiNumbers],

                totalEmis:
                    installments.length,

                remainingEmis,

                scheduleAvailable:true,

                capturedAt:server.timestamp,

                installments
            }
        }
    };
}

module.exports = {
    projectCollectionForPersistence,
    dateOnly
};
