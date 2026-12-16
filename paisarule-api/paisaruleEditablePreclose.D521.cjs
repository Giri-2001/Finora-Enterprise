
"use strict";

const {
    dateOnly
} = require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

function check(value,message){

    if(!value){
        throw Error(message);
    }
}

function cents(value){

    check(
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0,
        "PRECLOSE_INVALID_MONEY"
    );

    const c = Math.round(value*100);

    check(
        Number.isSafeInteger(c) &&
        Math.abs(value*100-c)<0.000001,
        "PRECLOSE_INVALID_PRECISION"
    );

    return c;
}

function add(a,b){

    const n=a+b;

    check(
        Number.isSafeInteger(n),
        "PRECLOSE_TOTAL_OVERFLOW"
    );

    return n;
}

function quotePreclose(loan,date,serverDate){

    check(
        loan &&
        loan.status==="ACTIVE" &&
        loan.interestType==="interestOnly" &&
        cents(loan.outstanding)>0,
        "PRECLOSE_ACTIVE_INTEREST_ONLY_REQUIRED"
    );

    date=dateOnly(date);

    check(
        date>=dateOnly(loan.loanDate) &&
        date<=dateOnly(serverDate),
        "PRECLOSE_DATE_INVALID"
    );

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
        "PRECLOSE_SCHEDULE_REQUIRED"
    );

    const field=fields[0];
    const schedule=loan[field];

    const maturity=schedule
        .map(row=>dateOnly(row.dueDate))
        .sort()
        .at(-1);

    check(
        date<maturity,
        "MATURITY_SETTLEMENT_REQUIRED"
    );

    // Resolve the current interest cycle
    // from authoritative contractual dates.
    const paidThroughDate=schedule
        .map(row=>dateOnly(row.dueDate))
        .sort()
        .find(d=>d>=date);

    const seen=new Set();
    const rows=[];

    let outstanding=0;
    let penalty=0;
    let eligible=0;

    for(const row of schedule){

        check(
            Number.isSafeInteger(
                row.installmentNumber
            ) &&
            row.installmentNumber>0 &&
            !seen.has(row.installmentNumber),
            "PRECLOSE_EMI_IDENTITY_INVALID"
        );

        seen.add(row.installmentNumber);

        const amount=cents(
            row.installmentAmount
        );

        const interest=cents(
            row.interestAmount ?? 0
        );

        const principal=cents(
            row.principalAmount ?? 0
        );

        const paid=cents(
            row.paidAmount ?? 0
        );

        const waived=cents(
            row.waivedAmount ?? 0
        );

        const oldPenalty=cents(
            row.penaltyAmount ?? 0
        );

        const penaltyPaid=cents(
            row.penaltyPaidAmount ?? 0
        );

        const penaltyWaived=cents(
            row.penaltyWaivedAmount ?? 0
        );

        check(
            add(interest,principal)===amount &&
            add(paid,waived)<=amount &&
            add(penaltyPaid,penaltyWaived)
                <=oldPenalty,
            "PRECLOSE_HISTORY_INVALID"
        );

        const due=dateOnly(row.dueDate);

        const settled=[
            "paid",
            "overdue paid",
            "preclosed"
        ].includes(
            String(row.status)
                .trim().toLowerCase()
        );

        const balance=amount-paid-waived;

        if(settled){

            check(
                balance===0 &&
                oldPenalty===
                    penaltyPaid+penaltyWaived,
                "PRECLOSE_SETTLED_HISTORY_INVALID"
            );
        }

        const assessed=(
            !settled &&
            balance>0 &&
            due<date
        )
            ? Math.max(
                oldPenalty,
                cents(loan.lateFee ?? 0)
            )
            : oldPenalty;

        const penaltyBalance=
            assessed-penaltyPaid-penaltyWaived;

        const futureEligible=(
            !settled &&
            due>paidThroughDate
        )
            ? Math.max(
                0,
                interest-
                    Math.min(
                        interest,
                        paid+waived
                    )
            )
            : 0;

        outstanding=add(
            outstanding,balance
        );

        penalty=add(
            penalty,penaltyBalance
        );

        eligible=add(
            eligible,futureEligible
        );

        rows.push({
            row,
            settled,
            balance,
            assessed,
            penaltyBalance,
            futureEligible,
            paid,
            waived,
            penaltyPaid,
            penaltyWaived
        });
    }

    check(
        outstanding===cents(loan.outstanding),
        "PRECLOSE_OUTSTANDING_MISMATCH"
    );

    // R199: All eligible future interest is available.
    // Principal remains excluded from waiver allocation.

    return {
        field,
        rows,
        paidThroughDate,
        outstandingCents:outstanding,
        penaltyCents:penalty,
        eligibleCents:eligible,
        eligibleDiscount:eligible/100
    };
}

function projectEditablePreclose(
    loan,
    request,
    server
){

    check(
        request.mode==="PRECLOSE" &&
        request.loanId===loan.id &&
        Array.isArray(
            request.selectedEmiNumbers
        ) &&
        request.selectedEmiNumbers.length===0 &&
        cents(
            request.manualPrincipalAmount ?? 0
        )===0,
        "PRECLOSE_REQUEST_INVALID"
    );

    check(
        typeof server.receiptNumber==="string" &&
        server.receiptNumber.length>0 &&
        Number.isFinite(
            Date.parse(server.timestamp)
        ),
        "PRECLOSE_SERVER_CONTEXT_REQUIRED"
    );

    const quote=quotePreclose(
        loan,
        request.receiptDate,
        server.serverDate
    );

    const discount=cents(
        request.discountAmount
    );

    check(
        discount<=quote.eligibleCents,
        "PRECLOSE_DISCOUNT_EXCEEDS_ELIGIBLE"
    );

    check(
        cents(request.penaltyReceived)
            ===quote.penaltyCents,
        "PRECLOSE_PENALTY_MISMATCH"
    );

    const cash=add(
        quote.outstandingCents,
        quote.penaltyCents
    )-discount;

    check(
        cents(request.cashReceived)===cash,
        "PRECLOSE_CASH_MISMATCH"
    );

    // Allocate editable waiver to future
    // interest, never to principal.
    let unallocated=discount;

    const allocation=new Map();

    for(const item of [...quote.rows].sort(
        (a,b)=>
            dateOnly(a.row.dueDate)
                .localeCompare(
                    dateOnly(b.row.dueDate)
                )
    )){

        const waiver=Math.min(
            unallocated,
            item.futureEligible
        );

        allocation.set(
            item.row.installmentNumber,
            waiver
        );

        unallocated-=waiver;
    }

    check(
        unallocated===0,
        "PRECLOSE_WAIVER_ALLOCATION_FAILED"
    );

    let debtCash=0;
    let penaltyCash=0;

    const schedule=quote.rows.map(item=>{

        if(item.settled){
            return item.row;
        }

        const waiver=allocation.get(
            item.row.installmentNumber
        ) ?? 0;

        check(
            waiver<=item.balance,
            "PRECLOSE_WAIVER_EXCEEDS_ROW"
        );

        const paid=item.balance-waiver;

        debtCash=add(
            debtCash,paid
        );

        penaltyCash=add(
            penaltyCash,item.penaltyBalance
        );

        return {
            ...item.row,

            paidAmount:
                add(item.paid,paid)/100,

            waivedAmount:
                add(item.waived,waiver)/100,

            penaltyAmount:
                item.assessed/100,

            penaltyPaidAmount:
                add(
                    item.penaltyPaid,
                    item.penaltyBalance
                )/100,

            penaltyWaivedAmount:
                item.penaltyWaived/100,

            status:waiver>0
                ? "Preclosed"
                : dateOnly(item.row.dueDate)<
                    request.receiptDate
                    ? "Overdue Paid"
                    : "Paid",

            paidDate:request.receiptDate,

            receiptNumber:
                server.receiptNumber,

            ...(item.row.outstandingBalance
                ===undefined
                ? {}
                : {outstandingBalance:0})
        };
    });

    check(
        add(debtCash,penaltyCash)===cash,
        "PRECLOSE_ALLOCATION_CASH_MISMATCH"
    );

    return {
        loan:{
            ...loan,
            [quote.field]:schedule,
            outstanding:0,
            status:"CLOSED",
            updatedAt:server.timestamp
        },

        financials:{
            cashReceived:cash/100,

            penaltyReceived:
                quote.penaltyCents/100,

            discountAmount:discount/100,

            emiWaiver:discount/100,

            penaltyWaiver:0,

            manualPrincipalAmount:0,

            previousOutstanding:
                loan.outstanding,

            remainingOutstanding:0,

            selectedEmiNumbers:[],

            receiptNumber:
                server.receiptNumber,

            receiptDate:request.receiptDate,

            generatedAt:server.timestamp,

            eligibleDiscount:
                quote.eligibleDiscount,

            paidThroughDate:
                quote.paidThroughDate
        }
    };
}


function quoteFullPreclosePolicy(
    loan,date,serverDate
){

    const quote=quotePreclose(
        loan,date,serverDate
    );

    let principal=0;
    let pendingInterest=0;
    let futureInterestSaving=0;
    let regularEmi=0;

    for(const item of quote.rows){

        const row=item.row;

        const interest=cents(
            row.interestAmount ?? 0
        );

        const contractualPrincipal=cents(
            row.principalAmount ?? 0
        );

        check(
            item.waived<=interest,
            "PRECLOSE_PRINCIPAL_HISTORY_INVALID"
        );

        if(item.settled){
            continue;
        }

        const remainingInterest=Math.max(
            0,
            interest-item.paid-item.waived
        );

        const remainingPrincipal=
            item.balance-remainingInterest;

        check(
            remainingPrincipal>=0 &&
            remainingPrincipal<=contractualPrincipal,
            "PRECLOSE_PRINCIPAL_PROTECTION_FAILED"
        );

        principal=add(
            principal,remainingPrincipal
        );

        futureInterestSaving=add(
            futureInterestSaving,
            item.futureEligible
        );

        pendingInterest=add(

            pendingInterest,

            remainingInterest-item.futureEligible
        );

        if(
            dateOnly(row.dueDate)>=
                dateOnly(date) &&
            regularEmi===0
        ){

            regularEmi=interest;
        }
    }

    if(regularEmi===0){

        const latest=[...quote.rows]
            .filter(item=>!item.settled)
            .sort((a,b)=>
                dateOnly(b.row.dueDate)
                    .localeCompare(
                        dateOnly(a.row.dueDate)
                    )
            )[0];

        regularEmi=latest
            ? cents(latest.row.interestAmount ?? 0)
            : 0;
    }

    const penalty=quote.penaltyCents;

    const maximumDiscount=add(
        pendingInterest,penalty
    );

    const normalPayable=add(
        principal,maximumDiscount
    );

    const maximumExtra=add(
        add(regularEmi,regularEmi),
        regularEmi
    );

    check(
        add(
            add(principal,pendingInterest),
            futureInterestSaving
        )===quote.outstandingCents,
        "PRECLOSE_DEBT_RECONCILIATION_FAILED"
    );

    return {

        protectedPrincipal:principal/100,

        pendingInterest:pendingInterest/100,

        penaltyAmount:penalty/100,

        futureInterestSaving:
            futureInterestSaving/100,

        maximumDiscount:
            maximumDiscount/100,

        regularEmiAmount:regularEmi/100,

        minimumCash:principal/100,

        totalPayable:normalPayable/100,

        maximumExtraAmount:
            maximumExtra/100,

        maximumCash:
            add(normalPayable,maximumExtra)/100,

        principalWaiver:0
    };
}

function calculateFullPreclosePolicy(
    quote,discountAmount,cashAmount
){

    const principal=cents(
        quote.protectedPrincipal
    );

    const discount=cents(discountAmount);

    const cash=cents(cashAmount);

    const maximum=cents(
        quote.maximumDiscount
    );

    check(
        discount<=maximum,
        "PRECLOSE_DISCOUNT_EXCEEDS_ELIGIBLE"
    );

    check(
        cash>=principal,
        "PRECLOSE_PRINCIPAL_PROTECTION_FAILED"
    );

    const penaltyWaiver=Math.min(
        discount,
        cents(quote.penaltyAmount)
    );

    const interestWaiver=
        discount-penaltyWaiver;

    check(
        interestWaiver<=
            cents(quote.pendingInterest),
        "PRECLOSE_INTEREST_WAIVER_EXCEEDED"
    );

    const requiredCash=
        cents(quote.totalPayable)-discount;

    check(
        cash>=requiredCash,
        "PRECLOSE_CASH_INSUFFICIENT"
    );

    const extra=cash-requiredCash;

    check(
        extra<=cents(quote.maximumExtraAmount),
        "PRECLOSE_EXTRA_EXCEEDS_THREE_EMIS"
    );

    const interestReceived=
        cents(quote.pendingInterest)-interestWaiver;

    const penaltyReceived=
        cents(quote.penaltyAmount)-penaltyWaiver;

    check(
        add(
            add(principal,interestReceived),
            add(penaltyReceived,extra)
        )===cash,
        "PRECLOSE_CASH_RECONCILIATION_FAILED"
    );

    return {

        cashReceived:cash/100,

        principalReceived:principal/100,

        interestReceived:interestReceived/100,

        penaltyReceived:penaltyReceived/100,

        discountAmount:discount/100,

        interestWaiver:interestWaiver/100,

        penaltyWaiver:penaltyWaiver/100,

        futureInterestSaving:
            quote.futureInterestSaving,

        extraAmount:extra/100,

        remainingOutstanding:0,

        principalWaiver:0,

        status:"CLOSED"
    };
}


function projectFullPreclose(
    loan,
    request,
    server
){

    check(
        request.mode==="PRECLOSE" &&
        request.loanId===loan.id &&
        Array.isArray(request.selectedEmiNumbers) &&
        request.selectedEmiNumbers.length===0 &&
        cents(request.manualPrincipalAmount ?? 0)===0,
        "FULL_PRECLOSE_REQUEST_INVALID"
    );

    check(
        typeof server.receiptNumber==="string" &&
        server.receiptNumber.length>0 &&
        Number.isFinite(Date.parse(server.timestamp)),
        "FULL_PRECLOSE_SERVER_CONTEXT_REQUIRED"
    );

    const before=JSON.stringify(loan);

    const date=dateOnly(
        request.receiptDate
    );

    const evidence=quotePreclose(
        loan,date,server.serverDate
    );

    const quote=quoteFullPreclosePolicy(
        loan,date,server.serverDate
    );

    const settlement=
        calculateFullPreclosePolicy(

            quote,

            request.discountAmount,

            request.cashReceived
        );

    check(
        cents(request.penaltyReceived)===
            cents(settlement.penaltyReceived),
        "FULL_PRECLOSE_PENALTY_QUOTE_CHANGED"
    );

    let remainingInterestWaiver=cents(
        settlement.interestWaiver
    );

    let remainingPenaltyWaiver=cents(
        settlement.penaltyWaiver
    );

    let totalDebtCash=0;
    let totalPenaltyCash=0;
    let totalInterestWaiver=0;
    let totalPenaltyWaiver=0;
    let totalFutureSaving=0;
    let totalPrincipalCash=0;

    const allocations=new Map();

    const ordered=[...evidence.rows].sort(
        (a,b)=>
            dateOnly(a.row.dueDate)
                .localeCompare(dateOnly(b.row.dueDate)) ||
            a.row.installmentNumber-
                b.row.installmentNumber
    );

    for(const item of ordered){

        if(item.settled){
            continue;
        }

        const row=item.row;

        const interest=cents(
            row.interestAmount ?? 0
        );

        const principal=cents(
            row.principalAmount ?? 0
        );

        const remainingInterest=Math.max(
            0,
            interest-item.paid-item.waived
        );

        const protectedPrincipal=
            item.balance-remainingInterest;

        const futureSaving=
            item.futureEligible;

        const pendingInterest=
            remainingInterest-futureSaving;

        check(
            protectedPrincipal>=0 &&
            protectedPrincipal<=principal &&
            pendingInterest>=0,
            "FULL_PRECLOSE_PRINCIPAL_EVIDENCE_INVALID"
        );

        const interestWaiver=Math.min(
            pendingInterest,
            remainingInterestWaiver
        );

        const penaltyWaiver=Math.min(
            item.penaltyBalance,
            remainingPenaltyWaiver
        );

        remainingInterestWaiver-=interestWaiver;
        remainingPenaltyWaiver-=penaltyWaiver;

        const totalWaiver=add(
            futureSaving,
            interestWaiver
        );

        const debtCash=
            item.balance-totalWaiver;

        const penaltyCash=
            item.penaltyBalance-penaltyWaiver;

        check(
            totalWaiver<=remainingInterest &&
            debtCash>=protectedPrincipal &&
            penaltyCash>=0,
            "FULL_PRECLOSE_PRINCIPAL_WAIVER_FORBIDDEN"
        );

        totalDebtCash=add(
            totalDebtCash,debtCash
        );

        totalPenaltyCash=add(
            totalPenaltyCash,penaltyCash
        );

        totalInterestWaiver=add(
            totalInterestWaiver,interestWaiver
        );

        totalPenaltyWaiver=add(
            totalPenaltyWaiver,penaltyWaiver
        );

        totalFutureSaving=add(
            totalFutureSaving,futureSaving
        );

        totalPrincipalCash=add(
            totalPrincipalCash,protectedPrincipal
        );

        const nextPaid=add(
            item.paid,debtCash
        );

        const nextWaived=add(
            item.waived,totalWaiver
        );

        const nextPenaltyPaid=add(
            item.penaltyPaid,penaltyCash
        );

        const nextPenaltyWaived=add(
            item.penaltyWaived,penaltyWaiver
        );

        check(
            add(nextPaid,nextWaived)===
                cents(row.installmentAmount) &&

            add(nextPenaltyPaid,nextPenaltyWaived)===
                item.assessed &&

            nextWaived<=interest,
            "FULL_PRECLOSE_ROW_RECONCILIATION_FAILED"
        );

        allocations.set(

            row.installmentNumber,

            {

                ...row,

                paidAmount:nextPaid/100,

                waivedAmount:nextWaived/100,

                penaltyAmount:item.assessed/100,

                penaltyPaidAmount:
                    nextPenaltyPaid/100,

                penaltyWaivedAmount:
                    nextPenaltyWaived/100,

                status:"Preclosed",

                paidDate:date,

                receiptNumber:
                    server.receiptNumber,

                ...(row.outstandingBalance===undefined
                    ? {}
                    : {outstandingBalance:0})
            }
        );
    }

    check(
        remainingInterestWaiver===0 &&
        remainingPenaltyWaiver===0,
        "FULL_PRECLOSE_WAIVER_ALLOCATION_FAILED"
    );

    const extra=cents(
        settlement.extraAmount
    );

    check(
        totalPrincipalCash===
            cents(settlement.principalReceived) &&

        totalInterestWaiver===
            cents(settlement.interestWaiver) &&

        totalPenaltyWaiver===
            cents(settlement.penaltyWaiver) &&

        totalFutureSaving===
            cents(settlement.futureInterestSaving) &&

        totalPenaltyCash===
            cents(settlement.penaltyReceived) &&

        add(
            add(totalDebtCash,totalPenaltyCash),
            extra
        )===cents(request.cashReceived),

        "FULL_PRECLOSE_TOTAL_RECONCILIATION_FAILED"
    );

    check(
        add(
            add(totalDebtCash,totalInterestWaiver),
            totalFutureSaving
        )===evidence.outstandingCents,

        "FULL_PRECLOSE_DEBT_RECONCILIATION_FAILED"
    );

    const schedule=evidence.rows.map(item=>
        item.settled
            ? item.row
            : allocations.get(
                item.row.installmentNumber
            )
    );

    check(
        JSON.stringify(loan)===before,
        "FULL_PRECLOSE_ORIGINAL_LOAN_MUTATED"
    );

    return {

        loan:{

            ...loan,

            [evidence.field]:schedule,

            outstanding:0,

            status:"CLOSED",

            updatedAt:server.timestamp
        },

        financials:{

            cashReceived:
                settlement.cashReceived,

            principalReceived:
                settlement.principalReceived,

            penaltyReceived:
                settlement.penaltyReceived,

            interestReceived:
                settlement.interestReceived,

            discountAmount:
                settlement.discountAmount,

            emiWaiver:
                settlement.interestWaiver,

            penaltyWaiver:
                settlement.penaltyWaiver,

            futureInterestSaving:
                settlement.futureInterestSaving,

            extraAmount:
                settlement.extraAmount,

            maximumExtraAmount:
                quote.maximumExtraAmount,

            principalWaiver:0,

            manualPrincipalAmount:0,

            previousOutstanding:
                loan.outstanding,

            remainingOutstanding:0,

            selectedEmiNumbers:[],

            receiptNumber:
                server.receiptNumber,

            receiptDate:date,

            generatedAt:
                server.timestamp
        }
    };
}

module.exports={
    projectFullPreclose,
    quoteFullPreclosePolicy,
    calculateFullPreclosePolicy,
    quotePreclose,
    projectEditablePreclose
};
