"use strict";

const {
    buildRemindersOverduesReport,
    createDailyScheduler
}=require("./paisaruleNotificationDailyScheduler.T7.cjs");

const {
    dateOnly,
    buildFinancialEvent
}=require("./paisaruleNotificationEventContract.T7.cjs");

const {
    projectCustomer,
    resolveRecipient
}=require("./paisaruleNotificationCustomerBinding.T7.cjs");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function authorize(client,scope){
    const tenant=[
        scope?.ownerId,
        scope?.businessId,
        scope?.branchId
    ];

    if(!client ||
       typeof client.query!=="function" ||
       !tenant.every(x=>
           typeof x==="string" && UUID.test(x)
       )){
        throw Error("REMINDER_SCOPE_DENIED");
    }

    const result=await client.query(`
        SELECT current_user::text AS role,
            rolsuper,rolbypassrls,
            current_setting(
                'paisarule.owner_id',true
            ) AS owner_id,
            current_setting(
                'paisarule.business_id',true
            ) AS business_id,
            current_setting(
                'paisarule.branch_id',true
            ) AS branch_id
        FROM pg_catalog.pg_roles
        WHERE rolname=current_user
    `);

    const row=result.rows[0];

    if(result.rowCount!==1 ||
       row.role!=="paisarule_notification_scheduler" ||
       row.rolsuper!==false ||
       row.rolbypassrls!==false ||
       row.owner_id!==tenant[0] ||
       row.business_id!==tenant[1] ||
       row.branch_id!==tenant[2]){
        throw Error("REMINDER_DATABASE_AUTHORITY_DENIED");
    }

    return tenant;
}

function validateLoan(row){
    const loan=row?.loan_payload;

    if(!loan ||
       typeof loan!=="object" ||
       Array.isArray(loan) ||
       loan.id!==row.loan_id ||
       !UUID.test(loan.id || "") ||
       loan.loanNumber!==row.loan_number ||
       loan.customerId!==row.customer_id ||
       !/^PAISA-CUS-\d{6}$/.test(loan.customerId || "") ||
       loan.customerId==="PAISA-CUS-000000" ||
       typeof loan.amount!=="number" ||
       !Number.isFinite(loan.amount) ||
       loan.amount<=0 ||
       typeof loan.outstanding!=="number" ||
       !Number.isFinite(loan.outstanding) ||
       loan.outstanding<0 ||
       !Array.isArray(loan.schedule)){
        throw Error("REMINDER_STORED_LOAN_INVALID");
    }

    return loan;
}

async function loadReport(client,scope,day){
    await authorize(client,scope);

    day=dateOnly(day);

    const clock=await client.query(
        "SELECT clock_timestamp() AS server_now"
    );

    if(clock.rowCount!==1){
        throw Error("REMINDER_SERVER_CLOCK_REQUIRED");
    }

    const time=clock.rows[0].server_now;

    if(!(time instanceof Date) ||
       !Number.isFinite(time.getTime())){
        throw Error("REMINDER_SERVER_CLOCK_INVALID");
    }

    const result=await client.query(`
        SELECT *
        FROM public.paisarule_t7_reminder_loans()
    `);

    const loans=result.rows.map(validateLoan);

    // Exact original ReminderCloudSnapshot contract.
    const report=buildRemindersOverduesReport({
        serverTimestamp:time.toISOString(),
        serverTimestampMs:time.getTime(),
        loans
    });

    if(report.businessDate!==day){
        throw Error("REMINDER_BUSINESS_DATE_CHANGED");
    }

    return report;
}

async function enqueueReminder(client,scope,evidence){
    const tenant=await authorize(client,scope);

    if(!evidence ||
       !["UPCOMING_EMI","OVERDUE_EMI"]
         .includes(evidence.type) ||
       !/^PAISA-CUS-\d{6}$/
         .test(evidence.customerId || "") ||
       evidence.customerId==="PAISA-CUS-000000"){
        throw Error("REMINDER_EVENT_INVALID");
    }

    const args=[...tenant,evidence.customerId];

    const preference=await client.query(`
        SELECT enabled,verified_email,email_verified_at,
               consent_at,revision
        FROM public.paisarule_notification_preferences
        WHERE owner_id=$1::uuid
          AND business_id=$2::uuid
          AND branch_id=$3::uuid
          AND customer_id=$4
    `,args);

    if(preference.rowCount===0){
        return {status:"SKIPPED_OFF"};
    }

    if(preference.rowCount!==1){
        throw Error("REMINDER_PREFERENCE_CONFLICT");
    }

    const p=preference.rows[0];

    if(p.enabled!==true){
        return {status:"SKIPPED_OFF"};
    }

    const customerResult=await client.query(`
        SELECT *
        FROM public.paisarule_t7_reminder_customer($1)
    `,[evidence.customerId]);

    if(customerResult.rowCount===0){
        return {
            status:"SKIPPED",
            reason:"CUSTOMER_NOT_FOUND"
        };
    }

    if(customerResult.rowCount!==1){
        throw Error("REMINDER_CUSTOMER_CONFLICT");
    }

    let customer;

    try{
        customer=projectCustomer(
            customerResult.rows[0],
            scope,
            evidence.customerId
        );
    }catch(error){
        if(error.message==="NOTIFICATION_CUSTOMER_INACTIVE"){
            return {
                status:"SKIPPED",
                reason:"CUSTOMER_INACTIVE"
            };
        }

        throw error;
    }

    const recipient=resolveRecipient(customer,p);

    if(!recipient.allowed){
        return {
            status:"SKIPPED",
            reason:recipient.reason
        };
    }

    const event=buildFinancialEvent({
        ...evidence,
        ownerId:tenant[0],
        businessId:tenant[1],
        branchId:tenant[2],
        customerId:customer.customerId,
        preferenceRevision:String(p.revision)
    });

    const values=[
        event.owner_id,
        event.business_id,
        event.branch_id,
        event.customer_id,
        event.notification_type,
        event.event_key,
        event.source_reference,
        event.business_date,
        event.amount_paise,
        event.preference_revision,
        event.provider_idempotency_key,
        JSON.stringify(event.event_payload)
    ];

    const inserted=await client.query(`
        INSERT INTO public.paisarule_notification_outbox(
            owner_id,business_id,branch_id,customer_id,
            notification_type,event_key,source_reference,
            business_date,amount_paise,preference_revision,
            provider_idempotency_key,event_payload
        )
        VALUES(
            $1::uuid,$2::uuid,$3::uuid,$4,$5,$6,$7,
            $8::date,$9::bigint,$10::bigint,$11,$12::jsonb
        )
        ON CONFLICT(
            owner_id,business_id,branch_id,
            notification_type,event_key
        ) DO NOTHING
        RETURNING notification_id
    `,values);

    if(inserted.rowCount===1){
        return {
            status:"QUEUED",
            notificationId:String(
                inserted.rows[0].notification_id
            )
        };
    }

    const duplicate=await client.query(`
        SELECT notification_id,
            (
                customer_id=$4
                AND source_reference=$7
                AND business_date=$8::date
                AND amount_paise=$9::bigint
                AND provider_idempotency_key=$11
                AND event_payload=$12::jsonb
            ) AS exact_identity
        FROM public.paisarule_notification_outbox
        WHERE owner_id=$1::uuid
          AND business_id=$2::uuid
          AND branch_id=$3::uuid
          AND notification_type=$5
          AND event_key=$6
          AND $10::bigint>0
    `,values);

    if(duplicate.rowCount!==1 ||
       duplicate.rows[0].exact_identity!==true){
        throw Error("REMINDER_IMMUTABLE_EVENT_CONFLICT");
    }

    return {
        status:"ALREADY_EXISTS",
        notificationId:String(
            duplicate.rows[0].notification_id
        )
    };
}

function createCloudReminderScheduler({withTransaction}={}){
    return createDailyScheduler({
        withTransaction,
        loadReport,
        enqueue:enqueueReminder
    });
}

module.exports=Object.freeze({
    authorize,
    validateLoan,
    loadReport,
    enqueueReminder,
    createCloudReminderScheduler
});