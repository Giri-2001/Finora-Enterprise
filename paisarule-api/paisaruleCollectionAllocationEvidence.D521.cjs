"use strict";

// PAISARULE_R199B_R88F4B
// Display evidence only. No financial projection or persistence.
// Regular Manual Collection only.
// Principal adjustments and closure require separate evidence.

function deriveManualAllocationEvidence(
    before,
    after,
    request,
    collection
){

    try{

        const requireValue=(condition)=>{
            if(!condition){
                throw Error("ALLOCATION_EVIDENCE_INVALID");
            }
        };

        function cents(value){

            requireValue(
                typeof value==="number" &&
                Number.isFinite(value) &&
                value>=0
            );

            const n=Math.round(value*100);

            requireValue(
                Number.isSafeInteger(n) &&
                Math.abs(value*100-n)<0.000001
            );

            return n;
        }

        function dateOnly(value){

            requireValue(
                typeof value==="string" &&
                /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/
                    .test(value)
            );

            const date=value.slice(0,10);

            requireValue(
                Number.isFinite(Date.parse(date)) &&
                new Date(date).toISOString()
                    .slice(0,10)===date
            );

            return date;
        }

        if(
            request.mode!=="MANUAL" ||
            request.manualPrincipalAmount!==0 ||
            before.status!=="ACTIVE" ||
            after.status!=="ACTIVE"
        ){
            return null;
        }

        requireValue(
            before.id===after.id &&
            before.id===request.loanId &&
            Array.isArray(request.selectedEmiNumbers) &&
            request.selectedEmiNumbers.length===0 &&
            request.cashReceived===collection.paymentAmount &&
            request.discountAmount===collection.discountAmount &&
            request.penaltyReceived===collection.penaltyAmount
        );

        const date=dateOnly(request.receiptDate);

        const names=[
            "schedule",
            "emiSchedule",
            "installments"
        ];

        const oldFields=names.filter(
            key=>Array.isArray(before[key])
        );

        const newFields=names.filter(
            key=>Array.isArray(after[key])
        );

        requireValue(
            oldFields.length===1 &&
            newFields.length===1 &&
            oldFields[0]===newFields[0]
        );

        const oldRows=before[oldFields[0]];
        const newRows=after[newFields[0]];

        requireValue(
            oldRows.length>0 &&
            oldRows.length===newRows.length
        );

        function read(row){

            requireValue(
                Number.isSafeInteger(
                    row.installmentNumber
                ) &&
                row.installmentNumber>0
            );

            const amount=cents(row.installmentAmount);
            const paid=cents(row.paidAmount ?? 0);
            const waived=cents(row.waivedAmount ?? 0);
            const penalty=cents(row.penaltyAmount ?? 0);

            const locked=[
                "paid","overdue paid","preclosed"
            ].includes(
                String(row.status).trim().toLowerCase()
            );

            const missingPenaltyEvidence=
                row.penaltyPaidAmount===undefined ||
                row.penaltyWaivedAmount===undefined;

            requireValue(paid+waived<=amount);

            if(penalty>0 && missingPenaltyEvidence){

                // Settled legacy rows are handled separately.
                // Never invent their historical penalty payments.
                requireValue(
                    locked && paid+waived===amount
                );

                return {
                    number:row.installmentNumber,
                    dueDate:dateOnly(row.dueDate),
                    amount,paid,waived,penalty,
                    locked,
                    legacy:true
                };
            }

            const penaltyPaid=cents(
                row.penaltyPaidAmount ?? 0
            );

            const penaltyWaived=cents(
                row.penaltyWaivedAmount ?? 0
            );

            requireValue(
                penaltyPaid+penaltyWaived<=penalty
            );

            if(locked){

                requireValue(
                    paid+waived===amount &&
                    penaltyPaid+penaltyWaived===penalty
                );
            }

            return {
                number:row.installmentNumber,
                dueDate:dateOnly(row.dueDate),
                amount,paid,waived,penalty,
                penaltyPaid,penaltyWaived,
                locked,
                legacy:false
            };
        }

        const originals=new Map();

        let beforeDebt=0;
        let afterDebt=0;

        for(const raw of oldRows){

            const row=read(raw);

            requireValue(
                !originals.has(row.number)
            );

            originals.set(
                row.number,{row,raw}
            );

            beforeDebt+=
                row.amount-row.paid-row.waived;
        }

        let emiCash=0;
        let penaltyCash=0;
        let emiWaiver=0;
        let penaltyWaiver=0;

        let todayDue=0;
        let previousDue=0;
        let futureDue=0;

        const allocations=[];
        const seen=new Set();

        for(const raw of newRows){

            const current=read(raw);

            const original=
                originals.get(current.number);

            requireValue(
                original &&
                !seen.has(current.number)
            );

            seen.add(current.number);

            const prior=original.row;

            requireValue(
                prior.amount===current.amount &&
                prior.dueDate===current.dueDate
            );

            afterDebt+=
                current.amount-
                current.paid-
                current.waived;

            if(prior.locked){

                requireValue(
                    JSON.stringify(original.raw)===
                    JSON.stringify(raw)
                );

                continue;
            }

            requireValue(
                !prior.legacy &&
                !current.legacy
            );

            const remainingBefore=
                prior.amount-prior.paid-prior.waived;

            const assessedBefore=
                prior.penalty===0 &&
                remainingBefore>0 &&
                prior.dueDate<date
                    ? cents(before.lateFee ?? 0)
                    : prior.penalty;

            const pendingPenaltyBefore=
                assessedBefore-
                prior.penaltyPaid-
                prior.penaltyWaived;

            const paidDelta=
                current.paid-prior.paid;

            const waivedDelta=
                current.waived-prior.waived;

            const penaltyPaidDelta=
                current.penaltyPaid-prior.penaltyPaid;

            const penaltyWaivedDelta=
                current.penaltyWaived-prior.penaltyWaived;

            requireValue(
                [
                    remainingBefore,
                    pendingPenaltyBefore,
                    paidDelta,
                    waivedDelta,
                    penaltyPaidDelta,
                    penaltyWaivedDelta
                ].every(n=>
                    Number.isSafeInteger(n) && n>=0
                )
            );

            const allocated=
                paidDelta+
                waivedDelta+
                penaltyPaidDelta+
                penaltyWaivedDelta;

            if(allocated===0){

                requireValue(
                    current.penalty===prior.penalty ||
                    current.penalty===assessedBefore
                );

                continue;
            }

            requireValue(
                current.penalty===assessedBefore &&
                paidDelta+waivedDelta<=remainingBefore &&
                penaltyPaidDelta+penaltyWaivedDelta
                    <=pendingPenaltyBefore
            );

            const remainingAfter=
                current.amount-
                current.paid-
                current.waived;

            const penaltyAfter=
                current.penalty-
                current.penaltyPaid-
                current.penaltyWaived;

            const due=
                remainingBefore+pendingPenaltyBefore;

            if(prior.dueDate<date){
                previousDue+=due;
            }else if(prior.dueDate===date){
                todayDue+=due;
            }else{
                futureDue+=due;
            }

            emiCash+=paidDelta;
            penaltyCash+=penaltyPaidDelta;
            emiWaiver+=waivedDelta;
            penaltyWaiver+=penaltyWaivedDelta;

            allocations.push({

                emiNumber:current.number,
                dueDate:current.dueDate,

                scheduledAmount:prior.amount/100,

                emiDueBefore:remainingBefore/100,

                penaltyDueBefore:
                    pendingPenaltyBefore/100,

                emiCashReceived:paidDelta/100,

                penaltyCashReceived:
                    penaltyPaidDelta/100,

                emiWaiver:waivedDelta/100,

                penaltyWaiver:
                    penaltyWaivedDelta/100,

                emiRemaining:remainingAfter/100,

                penaltyRemaining:penaltyAfter/100
            });
        }

        requireValue(
            [
                beforeDebt,afterDebt,
                emiCash,penaltyCash,
                emiWaiver,penaltyWaiver,
                todayDue,previousDue,futureDue
            ].every(n=>Number.isSafeInteger(n))
        );

        requireValue(
            allocations.length>0 &&
            beforeDebt===cents(before.outstanding) &&
            afterDebt===cents(after.outstanding) &&
            afterDebt===cents(
                collection.outstandingBalance
            ) &&
            emiCash+penaltyCash===
                cents(collection.paymentAmount) &&
            penaltyCash===cents(
                collection.penaltyAmount
            ) &&
            emiWaiver===cents(
                collection.emiWaiverAmount
            ) &&
            penaltyWaiver===cents(
                collection.penaltyWaiverAmount
            ) &&
            emiWaiver+penaltyWaiver===
                cents(collection.discountAmount) &&
            beforeDebt-afterDebt===emiCash+emiWaiver
        );

        allocations.sort(
            (a,b)=>a.emiNumber-b.emiNumber
        );

        return {
            version:1,
            mode:"MANUAL",
            receiptDate:date,

            // Due buckets are restricted to
            // installments allocated by this transaction.
            todayDueBefore:todayDue/100,
            previousDueBefore:previousDue/100,
            futureDueBefore:futureDue/100,

            allocatedEmiNumbers:
                allocations.map(row=>row.emiNumber),

            allocations
        };

    }catch{

        // Missing display evidence must never
        // change a financial settlement.
        return null;
    }
}

module.exports=Object.freeze({
    deriveManualAllocationEvidence
});