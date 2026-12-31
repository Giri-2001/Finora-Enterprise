"use strict";

const {
    dateOnly,
    safeText,
    paise
}=require("./paisaruleNotificationEventContract.T7.cjs");

const {
    installmentField
}=require(
    "./notification-report-engine.T7/report-contract.json"
);

const {
    buildRemindersOverduesReport
}=require(
    "./notification-report-engine.T7/remindersOverduesDataService.D521.js"
);

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function tenant(scope){
    if(!scope ||
       ![scope.ownerId,scope.businessId,scope.branchId]
         .every(x=>typeof x==="string" && UUID.test(x))){

        throw Error("REMINDER_SCHEDULER_SCOPE_INVALID");
    }

    return [
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];
}

function moneyPaise(value){
    if(typeof value!=="number" ||
       !Number.isFinite(value) ||
       value<0){
        throw Error("REMINDER_AMOUNT_INVALID");
    }

    const result=Math.round(value*100);

    if(!Number.isSafeInteger(result) ||
       Math.abs(value*100-result)>=0.000001){
        throw Error("REMINDER_PRECISION_INVALID");
    }

    return String(result);
}

function buildDailyEvents(report,day){
    day=dateOnly(day);

    if(!report || !Array.isArray(report.rows)){
        throw Error("REMINDER_REPORT_REQUIRED");
    }

    const result=[];
    const seen=new Set();

    for(const row of report.rows){

        if(!row ||
           !/^PAISA-CUS-\d{6}$/.test(row.customerId || "") ||
           row.customerId==="PAISA-CUS-000000"){
            throw Error("REMINDER_CUSTOMER_INVALID");
        }

        const loanId=safeText(row.loanId);
        const loanNumber=safeText(row.loanNumber);

        const installment=row[installmentField];

        if(!Number.isSafeInteger(installment) ||
           installment<=0){
            throw Error("REMINDER_INSTALLMENT_INVALID");
        }

        const dueDate=dateOnly(row.dueDate);
        const overdue=dueDate<day;
        const emiAmountPaise=moneyPaise(row.dueAmount);
        const lateFeePaise=moneyPaise(row.lateFee);
        const configuredLateFeePaise=moneyPaise(row.configuredLateFee);

        const amountPaise=overdue
            ? paise(BigInt(emiAmountPaise)+BigInt(lateFeePaise))
            : emiAmountPaise;

        if(amountPaise==="0"){
            continue;
        }

        // Stable original installment identity.
        // The daily event contract independently includes day.

        const reference=safeText(
            loanId+":EMI:"+installment
        );

        const identity=JSON.stringify([
            row.customerId,reference
        ]);

        if(seen.has(identity)){
            throw Error("REMINDER_DUPLICATE_REPORT_ROW");
        }

        seen.add(identity);

        result.push(Object.freeze({
            type:dueDate<day
                ? "OVERDUE_EMI"
                : "UPCOMING_EMI",

            customerId:row.customerId,
            loanNumber,
            sourceReference:reference,

            // Actual installment due date.
            businessDate:dueDate,

            // Actual server scheduler date.
            reminderDate:day,

            // Exact authoritative installment evidence.
            emiNumber:installment,
            emiAmountPaise,
            lateFeePaise,
            configuredLateFeePaise,
            amountPaise
        }));
    }

    return Object.freeze(result);
}

async function readServerWindow(client,scope){
    const keys=tenant(scope);

    const result=await client.query(`
        WITH clock AS MATERIALIZED (
            SELECT clock_timestamp()
                AT TIME ZONE 'Asia/Kolkata' AS ist
        )
        SELECT
            current_user::text AS role,
            current_setting('paisarule.owner_id',true)
                AS owner_id,
            current_setting('paisarule.business_id',true)
                AS business_id,
            current_setting('paisarule.branch_id',true)
                AS branch_id,
            clock.ist::date::text AS day,
            (
                clock.ist::time>=time '08:00'
                AND clock.ist::time<time '09:00'
            ) AS within_window
        FROM clock
    `);

    const row=result.rows[0];

    if(
        result.rowCount!==1 ||
        row.role!=="paisarule_notification_scheduler" ||
        row.owner_id!==keys[0] ||
        row.business_id!==keys[1] ||
        row.branch_id!==keys[2]
    ){
        throw Error("REMINDER_SCHEDULER_AUTHORITY_DENIED");
    }

    return {
        day:dateOnly(row.day),
        withinWindow:row.within_window===true
    };
}

async function claimDailyRun(client,scope,day){
    const keys=tenant(scope);

    const result=await client.query(`
        INSERT INTO
            public.paisarule_notification_daily_runs
        (
            owner_id,business_id,branch_id,run_date
        )
        VALUES($1::uuid,$2::uuid,$3::uuid,$4::date)

        ON CONFLICT(
            owner_id,business_id,branch_id,run_date
        ) DO NOTHING

        RETURNING run_date
    `,[...keys,dateOnly(day)]);

    return result.rowCount===1;
}

/*
 * Internal scheduler orchestration only.
 *
 * The transaction wrapper must activate the dedicated role.
 * loadReport must use the authoritative shared report builder.
 * enqueue must be a restricted reminder-only repository.
 *
 * All daily rows and the daily marker share a transaction.
 */

function createDailyScheduler({
    withTransaction,
    loadReport,
    enqueue,
    readClock=readServerWindow,
    claimRun=claimDailyRun
}={}){
    if(
        typeof withTransaction!=="function" ||
        typeof loadReport!=="function" ||
        typeof enqueue!=="function"
    ){
        throw Error("REMINDER_SCHEDULER_DEPENDENCIES_REQUIRED");
    }

    async function run(scope){
        tenant(scope);

        return withTransaction(
            scope,async client=>{

                const clock=await readClock(client,scope);

                if(!clock.withinWindow){
                    return {
                        status:"OUTSIDE_MORNING_WINDOW"
                    };
                }

                if(!await claimRun(
                    client,scope,clock.day
                )){
                    return {
                        status:"DAILY_BATCH_ALREADY_EXISTS"
                    };
                }

                const report=await loadReport(
                    client,scope,clock.day
                );

                const events=buildDailyEvents(
                    report,clock.day
                );

                let queued=0;
                let skipped=0;

                for(const evidence of events){

                    const result=await enqueue(
                        client,scope,evidence
                    );

                    if(result?.status==="QUEUED"){
                        queued++;
                    }else if([
                        "SKIPPED","SKIPPED_OFF",
                        "ALREADY_EXISTS"
                    ].includes(result?.status)){

                        skipped++;
                    }else{
                        // Roll back the daily marker and
                        // all provisional reminder entries.
                        throw Error(
                            "REMINDER_ENQUEUE_NOT_CONFIRMED"
                        );
                    }
                }

                return {
                    status:"DAILY_BATCH_COMPLETE",
                    day:clock.day,
                    reportRows:events.length,
                    queued,skipped
                };
            }
        );
    }

    return Object.freeze({run});
}

module.exports=Object.freeze({
    installmentField,
    buildRemindersOverduesReport,
    buildDailyEvents,
    readServerWindow,
    claimDailyRun,
    createDailyScheduler
});