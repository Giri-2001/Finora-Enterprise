"use strict";

const LOGIN="paisarule_notification_scheduler_login";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function exactScope(scope){
    if(!scope || typeof scope!=="object" || Array.isArray(scope)){
        throw Error("REMINDER_COMMIT_LOCK_SCOPE_INVALID");
    }

    const keys=Object.keys(scope).sort();

    if(keys.join(",")!=="branchId,businessId,ownerId"){
        throw Error("REMINDER_COMMIT_LOCK_SCOPE_INVALID");
    }

    const values=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    for(const value of values){
        if(
            typeof value!=="string" ||
            !UUID.test(value) ||
            value==="00000000-0000-0000-0000-000000000000"
        ){
            throw Error("REMINDER_COMMIT_LOCK_SCOPE_INVALID");
        }
    }

    return values;
}

async function assertTrustedReminderScopeCommitLock(client,scope){
    if(!client || typeof client.query!=="function"){
        throw Error("REMINDER_COMMIT_LOCK_CLIENT_REQUIRED");
    }

    const values=exactScope(scope);

    const result=await client.query(`
        /* T7_SCOPE_COMMIT_LOCK */
        SELECT
            session_user::text AS session_role,
            current_user::text AS active_role,
            public.paisarule_t7_lock_reminder_scope(
                $1::uuid,
                $2::uuid,
                $3::uuid
            ) AS eligible
    `,values);

    if(
        !result ||
        result.rowCount!==1 ||
        !Array.isArray(result.rows) ||
        result.rows.length!==1
    ){
        throw Error("REMINDER_COMMIT_LOCK_RESULT_INVALID");
    }

    const row=result.rows[0];

    if(
        !row ||
        Object.keys(row).sort().join(",")!==
            "active_role,eligible,session_role"
    ){
        throw Error("REMINDER_COMMIT_LOCK_RESULT_INVALID");
    }

    if(row.session_role!==LOGIN || row.active_role!==LOGIN){
        throw Error("REMINDER_COMMIT_LOCK_IDENTITY_DENIED");
    }

    if(row.eligible!==true){
        throw Error("REMINDER_SCOPE_COMMIT_LOCK_UNCONFIRMED");
    }

    return true;
}

module.exports=Object.freeze({
    assertTrustedReminderScopeCommitLock
});