"use strict";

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
        "CLOSING_HISTORY_INVALID_MONEY"
    );

    return n;
}

function createClosingHistoryReader({
    dateOnly,
    scheduleEvidence
}){

    check(
        typeof dateOnly==="function" &&
        typeof scheduleEvidence==="function",
        "CLOSING_HISTORY_AUTHORITY_REQUIRED"
    );

    function derive(loan,history,date,serverDate){

        check(
            loan &&
            loan.status==="ACTIVE" &&
            loan.interestType==="interestOnly" &&
            Array.isArray(history),
            "CLOSING_HISTORY_CONTEXT_INVALID"
        );

        date=dateOnly(date);

        const start=dateOnly(loan.loanDate);

        check(
            date>=start &&
            date<=dateOnly(serverDate),
            "CLOSING_HISTORY_DATE_INVALID"
        );

        const evidence=scheduleEvidence(loan,date);

        const rows=[...evidence.schedule].sort(
            (a,b)=>dateOnly(a.dueDate)
                .localeCompare(dateOnly(b.dueDate))
        );

        let principal=0;
        let unpaidInterest=0;
        let paidThrough=start;
        let latestReceipt=start;

        let openInterestFound=false;
        let partialInterestFound=false;
        let interestGapFound=false;

        const receiptMap=new Map();

        let manualPrincipalTotal=0;

        const loanNumber=String(loan.loanNumber ?? "");

        check(
            /^PAISA-LOAN-\d{6}-\d{3}$/.test(
                loanNumber
            ),
            "CLOSING_HISTORY_LOAN_NUMBER_INVALID"
        );

        const prefix=loanNumber.replace(
            "PAISA-LOAN-",
            "PAISA-RCP-"
        )+"-";

        const sequences=new Set();

        for(const item of history){

            check(
                item &&
                item.loanId===loan.id &&
                item.loanNumber===loan.loanNumber &&
                item.customerId===loan.customerId &&
                item.status==="Approved" &&
                typeof item.receiptNumber==="string" &&
                item.receiptNumber.startsWith(prefix) &&
                !receiptMap.has(item.receiptNumber),
                "CLOSING_HISTORY_RECEIPT_INVALID"
            );

            const suffix=item.receiptNumber.slice(
                prefix.length
            );

            check(
                /^\d{3}$/.test(suffix) &&
                Number(suffix)>0 &&
                !sequences.has(Number(suffix)),
                "CLOSING_HISTORY_SEQUENCE_INVALID"
            );

            sequences.add(Number(suffix));

            check(
                item.collectionNumber===
                item.receiptNumber.replace(
                    "PAISA-RCP-",
                    "PAISA-COL-"
                ),
                "CLOSING_HISTORY_PAIR_INVALID"
            );

            const receiptDate=dateOnly(
                item.receiptDate
            );

            check(
                receiptDate>=start &&
                receiptDate<=date,
                "CLOSING_BEFORE_LATEST_RECEIPT"
            );

            if(receiptDate>latestReceipt){
                latestReceipt=receiptDate;
            }

            const principalCash=cents(
                item.manualPrincipalReceived ?? 0
            );

            check(
                principalCash<=cents(item.paymentAmount),
                "CLOSING_HISTORY_PRINCIPAL_CASH_INVALID"
            );

            manualPrincipalTotal+=principalCash;

            receiptMap.set(
                item.receiptNumber,
                item
            );
        }

        check(
            [...sequences].every(
                n=>n<=sequences.size
            ),
            "CLOSING_HISTORY_SEQUENCE_GAP"
        );

        let curtailmentTotal=0;

        const matchedCurtailments=new Set();

        const curtailments=
            loan.principalCurtailments ?? [];

        check(
            Array.isArray(curtailments),
            "CLOSING_CURTAILMENT_HISTORY_INVALID"
        );

        for(const item of curtailments){

            const receipt=receiptMap.get(
                item.receiptNumber
            );

            const amount=cents(item.amount);

            check(
                amount>0 &&
                receipt &&
                !matchedCurtailments.has(
                    item.receiptNumber
                ) &&
                dateOnly(item.effectiveDate)===
                dateOnly(receipt.receiptDate) &&
                amount===cents(
                    receipt.manualPrincipalReceived
                ),
                "CLOSING_CURTAILMENT_RECEIPT_MISMATCH"
            );

            matchedCurtailments.add(
                item.receiptNumber
            );

            curtailmentTotal+=amount;
        }

        check(
            curtailmentTotal===manualPrincipalTotal,
            "CLOSING_CURTAILMENT_TOTAL_MISMATCH"
        );

        for(const row of rows){

            const due=dateOnly(row.dueDate);

            const interest=cents(
                row.interestAmount
            );

            const p=cents(
                row.principalAmount ?? 0
            );

            const paid=cents(
                row.paidAmount ?? 0
            );

            const waived=cents(
                row.waivedAmount ?? 0
            );

            const settled=paid+waived;

            const remainingInterest=
                Math.max(0,interest-settled);

            const remainingPrincipal=
                p-Math.max(0,settled-interest);

            check(
                remainingPrincipal>=0,
                "CLOSING_HISTORY_PRINCIPAL_INVALID"
            );

            if(paid>0 || waived>0){

                const receipt=receiptMap.get(
                    row.receiptNumber
                );

                check(
                    receipt &&
                    row.paidDate &&
                    dateOnly(row.paidDate)===
                    dateOnly(receipt.receiptDate),
                    "CLOSING_EMI_RECEIPT_EVIDENCE_REQUIRED"
                );
            }

            principal+=remainingPrincipal;

            unpaidInterest+=remainingInterest;

            if(remainingInterest===0){

                if(openInterestFound){

                    interestGapFound=true;

                }else{

                    paidThrough=due;
                }

            }else{

                openInterestFound=true;

                if(settled>0){

                    partialInterestFound=true;
                }
            }
        }

        check(
            principal+unpaidInterest===evidence.debt &&
            principal>0,
            "CLOSING_HISTORY_DEBT_MISMATCH"
        );

        check(
            principal+curtailmentTotal===
            cents(loan.amount),
            "CLOSING_HISTORY_PRINCIPAL_RECONCILIATION_FAILED"
        );

        check(
            typeof loan.interest==="number" &&
            Number.isFinite(loan.interest) &&
            loan.interest>=0,
            "CLOSING_HISTORY_RATE_INVALID"
        );

        const maturity=dateOnly(
            rows.at(-1).dueDate
        );

        /*
         * Conservative support for contiguous settled
         * interest cycles. Do not invent allocation
         * evidence for partial or noncontiguous cycles.
         */

        check(
            !partialInterestFound &&
            !interestGapFound,
            "CLOSING_COMPLEX_INTEREST_HISTORY_REVIEW"
        );

        /*
         * If principal changed after the covered cycle,
         * a segmented historical accrual calculation
         * is required. Never use today's principal
         * retroactively across that interval.
         */

        for(const item of curtailments){

            check(
                dateOnly(item.effectiveDate)<=paidThrough,
                "CLOSING_SEGMENTED_ACCRUAL_REQUIRED"
            );
        }

        return Object.freeze({

            verified:true,

            loanId:loan.id,

            throughDate:date,

            principal:principal/100,

            monthlyRatePercent:loan.interest,

            accrualStartDate:paidThrough,

            unpaidInterestAtAnchor:0,

            unpaidScheduledInterest:
                unpaidInterest/100,

            principalCurtailmentTotal:
                curtailmentTotal/100,

            schedulePenalty:evidence.penalty/100,

            latestCollectionDate:latestReceipt,

            maturityDate:maturity,

            receiptCount:history.length
        });
    }

    async function read(
        client,scope,loan,date,serverDate
    ){

        const uuid=
            /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

        check(
            typeof client?.query==="function" &&
            scope?.role==="OWNER" &&
            [
                scope.ownerId,
                scope.businessId,
                scope.branchId
            ].every(v=>
                typeof v==="string" && uuid.test(v)
            ),
            "CLOSING_HISTORY_SCOPE_REQUIRED"
        );

        const ids=[
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ];

        const scoped=await client.query(
            "SELECT "+
            "current_setting('paisarule.owner_id',true) AS owner_id,"+
            "current_setting('paisarule.business_id',true) AS business_id,"+
            "current_setting('paisarule.branch_id',true) AS branch_id"
        );

        const identity=scoped.rows[0];

        check(
            scoped.rowCount===1 &&
            identity.owner_id===ids[0] &&
            identity.business_id===ids[1] &&
            identity.branch_id===ids[2],
            "CLOSING_HISTORY_SCOPE_MISMATCH"
        );

        const result=await client.query(`
            SELECT
                l.revision::text AS revision,
                COALESCE(
                    (
                        SELECT jsonb_agg(
                            c.collection_payload
                            ORDER BY c.receipt_number
                        )
                        FROM public.paisarule_collections c
                        WHERE c.owner_id=l.owner_id
                        AND c.business_id=l.business_id
                        AND c.branch_id=l.branch_id
                        AND c.loan_id=l.loan_id
                    ),
                    '[]'::jsonb
                ) AS history
            FROM public.paisarule_loans l
            WHERE l.owner_id=$1
            AND l.business_id=$2
            AND l.branch_id=$3
            AND l.loan_id=$4
            AND l.loan_payload=$5::jsonb
        `,[
            ...ids,
            loan.id,
            JSON.stringify(loan)
        ]);

        check(
            result.rowCount===1 &&
            /^[1-9][0-9]*$/.test(
                result.rows[0].revision
            ) &&
            Array.isArray(result.rows[0].history),
            "CLOSING_HISTORY_AUTHORITATIVE_LOAN_CHANGED"
        );

        return Object.freeze({

            ...derive(
                loan,
                result.rows[0].history,
                date,
                serverDate
            ),

            revision:result.rows[0].revision
        });
    }

    return Object.freeze({
        derive,
        read
    });
}

module.exports=Object.freeze({
    createClosingHistoryReader
});