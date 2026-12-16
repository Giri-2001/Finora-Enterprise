"use strict";

const {
    validateClosingCash
}=require("./paisaruleWholeRupeeClosing.cjs");

const {
    dateOnly
}=require("./paisaruleCollectionDateHelper.D521.cjs");

function check(condition,code){

    if(!condition){
        throw Error(code);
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
        "DAILY_CLOSE_INVALID_MONEY"
    );

    return n;
}

function scheduleOf(loan){

    const fields=[
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(key=>Array.isArray(loan[key]));

    check(
        fields.length===1 &&
        loan[fields[0]].length>0,
        "DAILY_CLOSE_SCHEDULE_REQUIRED"
    );

    return fields[0];
}

/*
 * Trusted server projection only.
 * Quote must be recalculated inside the
 * existing locked financial transaction.
 *
 * No SQL writes in this module.
 */

function projectDailyClosing(
    loan,
    request,
    server,
    quote,
    scheduleEvidence
){

    const original=JSON.stringify(loan);

    check(
        loan &&
        loan.status==="ACTIVE" &&
        loan.interestType==="interestOnly" &&
        request.mode==="DAILY_CLOSING" &&
        request.loanId===loan.id &&
        Array.isArray(request.selectedEmiNumbers) &&
        request.selectedEmiNumbers.length===0 &&
        cents(request.discountAmount)===0 &&
        cents(request.manualPrincipalAmount)===0,
        "DAILY_CLOSE_REQUEST_INVALID"
    );

    check(
        quote &&
        quote.mode==="DAILY_CLOSING" &&
        quote.loanId===loan.id &&
        quote.collectionDate===request.receiptDate &&
        quote.revision===request.expectedRevision &&
        cents(quote.originalOutstanding)===
            cents(loan.outstanding),
        "DAILY_CLOSE_QUOTE_MISMATCH"
    );

    const date=dateOnly(request.receiptDate);

    check(
        date>=dateOnly(loan.loanDate) &&
        date<=dateOnly(server.serverDate) &&
        date>=dateOnly(quote.minimumCollectionDate) &&
        typeof server.receiptNumber==="string" &&
        server.receiptNumber.length>0 &&
        Number.isFinite(Date.parse(server.timestamp)),
        "DAILY_CLOSE_SERVER_CONTEXT_INVALID"
    );

    const cash=validateClosingCash(
        quote,
        request.cashReceived
    );

    check(
        cents(request.penaltyReceived)===
            cents(cash.penaltyReceived),
        "DAILY_CLOSE_PENALTY_MISMATCH"
    );

    const field=scheduleOf(loan);

    const evidence=scheduleEvidence(
        loan,date
    );

    const principal=cents(cash.principalReceived);

    const interestCash=cents(cash.interestReceived);

    const penaltyCash=cents(cash.penaltyReceived);

    const recurringPenalty=cents(
        quote.recurringPenalty
    );

    const futureSaving=cents(
        quote.futureInterestSaving
    );

    check(
        evidence.debt===cents(loan.outstanding) &&
        evidence.penalty===cents(quote.schedulePenalty) &&
        penaltyCash===evidence.penalty+recurringPenalty,
        "DAILY_CLOSE_SCHEDULE_RECONCILIATION_FAILED"
    );

    /*
     * Contractual schedule debt is settled using
     * actual principal and interest cash.
     *
     * Any excess interest beyond schedule interest
     * is separately persisted as accrued interest.
     *
     * Future interest saving and rounding reduction
     * are not treated as principal or penalty waiver.
     */

    let scheduleInterest=0;
    let schedulePrincipal=0;

    for(const row of loan[field]){

        const interest=cents(row.interestAmount);

        const p=cents(row.principalAmount ?? 0);

        const settled=
            cents(row.paidAmount ?? 0)+
            cents(row.waivedAmount ?? 0);

        check(
            cents(row.installmentAmount)===interest+p &&
            settled<=interest+p,
            "DAILY_CLOSE_ROW_DEBT_INVALID"
        );

        scheduleInterest+=Math.max(
            0,interest-settled
        );

        schedulePrincipal+=p-Math.max(
            0,settled-interest
        );
    }

    check(
        schedulePrincipal===principal &&
        scheduleInterest+principal===evidence.debt,
        "DAILY_CLOSE_PRINCIPAL_RECONCILIATION_FAILED"
    );

    const scheduleInterestCash=Math.min(
        scheduleInterest,
        interestCash
    );

    const additionalInterestCash=
        interestCash-scheduleInterestCash;

    const scheduleInterestWaiver=
        scheduleInterest-scheduleInterestCash;

    const roundingPaise=Math.round(
        cash.roundingAdjustment*100
    );

    check(
        Number.isSafeInteger(roundingPaise) &&
        roundingPaise>=-49 &&
        roundingPaise<=50,
        "DAILY_CLOSE_ROUNDING_INVALID"
    );

    /*
     * Reconcile exact earned interest before rounding.
     * Future interest saving remains unchanged.
     *
     * Round-up cash reduces the actual schedule waiver.
     * Round-down cash increases the actual schedule waiver.
     */

    const exactInterest=
        cents(quote.unpaidInterest)+
        cents(quote.additionalInterest);

    check(
        interestCash===exactInterest+roundingPaise,
        "DAILY_CLOSE_INTEREST_ROUNDING_MISMATCH"
    );

    const expectedScheduleWaiver=
        scheduleInterest-
        Math.min(scheduleInterest,interestCash);

    const exactScheduleWaiver=
        scheduleInterest-
        Math.min(scheduleInterest,exactInterest);

    check(
        exactScheduleWaiver===futureSaving &&
        scheduleInterestWaiver===expectedScheduleWaiver,
        "DAILY_CLOSE_FUTURE_SAVING_MISMATCH"
    );

    let remainingInterestCash=
        scheduleInterestCash;

    let allocatedPrincipal=0;

    let allocatedPenalty=0;

    let allocatedInterest=0;

    let allocatedWaiver=0;

    const authoritativeRows=new Map(
        evidence.schedule.map(
            row=>[row.installmentNumber,row]
        )
    );

    check(
        authoritativeRows.size===loan[field].length,
        "DAILY_CLOSE_DUPLICATE_EMI"
    );

    /*
     * R88H13O supports ordered interest-only schedules.
     * Historical settled rows remain unchanged unless
     * an outstanding penalty itself must be settled.
     */

    const ordered=[...loan[field]].sort(
        (a,b)=>a.installmentNumber-b.installmentNumber
    );

    const nextRows=new Map();

    const changedEmis=[];

    const allocations=[];

    for(const row of ordered){

        const number=row.installmentNumber;

        const verified=authoritativeRows.get(number);

        check(
            verified,
            "DAILY_CLOSE_EMI_EVIDENCE_MISSING"
        );

        const amount=cents(row.installmentAmount);

        const paid=cents(row.paidAmount ?? 0);

        const waived=cents(row.waivedAmount ?? 0);

        const i=cents(row.interestAmount);

        const p=cents(row.principalAmount ?? 0);

        const remainingInterest=Math.max(
            0,i-paid-waived
        );

        const remainingPrincipal=p-Math.max(
            0,paid+waived-i
        );

        check(
            remainingPrincipal>=0,
            "DAILY_CLOSE_NEGATIVE_PRINCIPAL"
        );

        const previousFee=cents(
            row.penaltyAmount ?? 0
        );

        const penaltyPaid=cents(
            row.penaltyPaidAmount ?? 0
        );

        const penaltyWaived=cents(
            row.penaltyWaivedAmount ?? 0
        );

        /*
         * Reuse the shared server authority's
         * configured late fee rule.
         */

        const applicableFee=Math.max(

            previousFee,

            amount>paid+waived &&
            date>dateOnly(row.dueDate)

                ? cents(loan.lateFee)

                : 0
        );

        const pendingFee=
            applicableFee-penaltyPaid-penaltyWaived;

        check(
            pendingFee>=0,
            "DAILY_CLOSE_PENALTY_HISTORY_INVALID"
        );

        const debt=amount-paid-waived;

        if(debt===0 && pendingFee===0){

            nextRows.set(number,row);

            continue;
        }

        const interestPaid=Math.min(
            remainingInterest,
            remainingInterestCash
        );

        remainingInterestCash-=interestPaid;

        const interestWaived=
            remainingInterest-interestPaid;

        allocatedPrincipal+=remainingPrincipal;

        allocatedInterest+=interestPaid;

        allocatedWaiver+=interestWaived;

        allocatedPenalty+=pendingFee;

        const next={

            ...row,

            paidAmount:
                (paid+
                 remainingPrincipal+
                 interestPaid)/100,

            waivedAmount:
                (waived+interestWaived)/100,

            penaltyAmount:applicableFee/100,

            penaltyPaidAmount:
                (penaltyPaid+pendingFee)/100,

            penaltyWaivedAmount:
                penaltyWaived/100,

            /*
             * Keep previous receipt identity
             * if only an old penalty is settled.
             */

            ...(debt>0
                ? {
                    status:date<dateOnly(row.dueDate)
                        ? "Preclosed"
                        : date>dateOnly(row.dueDate)
                            ? "Overdue Paid"
                            : "Paid",

                    paidDate:date,

                    receiptNumber:server.receiptNumber
                }
                : {}),

            ...(row.outstandingBalance===undefined
                ? {}
                : {outstandingBalance:0})
        };

        check(
            cents(next.paidAmount)+
            cents(next.waivedAmount)===amount &&
            cents(next.penaltyPaidAmount)+
            cents(next.penaltyWaivedAmount)===
            cents(next.penaltyAmount),
            "DAILY_CLOSE_EMI_NOT_SETTLED"
        );

        changedEmis.push(number);

        allocations.push({

            installmentNumber:number,

            principalReceived:
                remainingPrincipal/100,

            interestReceived:
                interestPaid/100,

            interestWaived:
                interestWaived/100,

            penaltyReceived:
                pendingFee/100
        });

        nextRows.set(number,next);
    }

    check(
        remainingInterestCash===0 &&
        allocatedPrincipal===principal &&
        allocatedInterest===scheduleInterestCash &&
        allocatedWaiver===scheduleInterestWaiver &&
        allocatedPenalty===evidence.penalty &&
        changedEmis.length>0,
        "DAILY_CLOSE_ALLOCATION_RECONCILIATION_FAILED"
    );

    check(
        allocatedPrincipal+
        allocatedInterest+
        additionalInterestCash+
        allocatedPenalty+
        recurringPenalty===
        cents(cash.cashReceived),
        "DAILY_CLOSE_TOTAL_CASH_MISMATCH"
    );

    const nextSchedule=loan[field].map(
        row=>nextRows.get(row.installmentNumber)
    );

    const closingEvidence={

        version:1,

        mode:"DAILY_CLOSING",

        loanId:loan.id,

        settlementDate:date,

        policyId:quote.policyId ?? null,

        protectedPrincipal:principal/100,

        totalInterestReceived:
            interestCash/100,

        scheduledInterestReceived:
            scheduleInterestCash/100,

        additionalInterestReceived:
            additionalInterestCash/100,

        schedulePenaltyReceived:
            allocatedPenalty/100,

        recurringPenaltyReceived:
            recurringPenalty/100,

        totalPenaltyReceived:
            penaltyCash/100,

        futureInterestSaving:
            futureSaving/100,

        scheduleInterestWaiver:
            scheduleInterestWaiver/100,

        roundingAdjustment:
            cash.roundingAdjustment,

        principalWaiver:0,

        cashReceived:cash.cashReceived,

        receiptNumber:server.receiptNumber,

        allocations,

        capturedAt:server.timestamp
    };

    const installments=nextSchedule.map(row=>({

        number:row.installmentNumber,

        dueDate:row.dueDate,

        amount:row.installmentAmount,

        paidAmount:row.paidAmount ?? 0,

        waivedAmount:row.waivedAmount ?? 0,

        penaltyAmount:row.penaltyAmount ?? 0,

        penaltyPaidAmount:row.penaltyPaidAmount ?? 0,

        penaltyWaivedAmount:
            row.penaltyWaivedAmount ?? 0,

        status:row.status
    }));

    check(
        JSON.stringify(loan)===original,
        "DAILY_CLOSE_ORIGINAL_LOAN_MUTATED"
    );

    return {

        loan:{

            ...loan,

            [field]:nextSchedule,

            principalOutstanding:0,

            outstanding:0,

            status:"CLOSED",

            dailyClosingSettlement:
                closingEvidence,

            updatedAt:server.timestamp
        },

        collection:{

            paymentAmount:cash.cashReceived,

            principalReceived:principal/100,

            interestReceived:interestCash/100,

            additionalInterestReceived:
                additionalInterestCash/100,

            penaltyAmount:penaltyCash/100,

            discountAmount:0,

            emiWaiverAmount:0,

            penaltyWaiverAmount:0,

            futureInterestSaving:
                futureSaving/100,

            roundingAdjustment:
                cash.roundingAdjustment,

            advanceAdjustment:0,

            manualPrincipalReceived:0,

            outstandingBalance:0,

            selectedEmiNumbers:[],

            dailyClosingSettlement:
                closingEvidence,

            receiptSnapshot:{

                version:1,

                previousOutstanding:
                    loan.outstanding,

                amountReceived:
                    cash.cashReceived,

                penaltyReceived:
                    penaltyCash/100,

                discountAmount:0,

                remainingOutstanding:0,

                selectedEmiNumbers:[],

                totalEmis:installments.length,

                remainingEmis:0,

                scheduleAvailable:true,

                capturedAt:server.timestamp,

                installments,

                dailyClosingSettlement:
                    closingEvidence
            }
        }
    };
}

module.exports=Object.freeze({
    projectDailyClosing
});