"use strict";

const {
    dateOnly
}=require("./paisaruleNotificationEventContract.T7.cjs");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const BADGE_STATES=Object.freeze([
    "SENT",
    "DELIVERED",
    "FAILED",
    "SKIPPED_EMAIL",
    "RECONCILIATION_REQUIRED"
]);

async function authorize(client,scope){
    const keys=[
        scope?.ownerId,
        scope?.businessId,
        scope?.branchId
    ];

    if(!client ||
       typeof client.query!=="function" ||
       scope?.role!=="OWNER" ||
       !keys.every(x=>
           typeof x==="string" && UUID.test(x)
       )){
        throw Error("INBOX_SCOPE_DENIED");
    }

    const result=await client.query(`
        SELECT current_user::text AS role,
               rolsuper,rolbypassrls,
               pg_has_role(
                   current_user,
                   'paisarule_api_runtime',
                   'USAGE'
               ) AS runtime_inherited,
               current_setting('paisarule.owner_id',true)
                   AS owner_id,
               current_setting('paisarule.business_id',true)
                   AS business_id,
               current_setting('paisarule.branch_id',true)
                   AS branch_id
        FROM pg_catalog.pg_roles
        WHERE rolname=current_user
    `);

    const row=result.rows[0];

    if(result.rowCount!==1 ||
       !(
           row.role==="paisarule_api_runtime" ||
           (
               row.role==="paisarule_api_login" &&
               row.runtime_inherited===true
           )
       ) ||
       row.rolsuper!==false ||
       row.rolbypassrls!==false ||
       row.owner_id!==keys[0] ||
       row.business_id!==keys[1] ||
       row.branch_id!==keys[2]){
        throw Error("INBOX_DATABASE_AUTHORITY_DENIED");
    }

    return keys;
}

function notificationId(value){
    if(!/^[1-9]\d{0,18}$/.test(String(value)) ||
       BigInt(value)>9223372036854775807n){
        throw Error("INBOX_NOTIFICATION_ID_INVALID");
    }

    return String(value);
}

function listInput(input={}){
    const date=input.date==null
        ? null
        : dateOnly(input.date);

    const limit=input.limit??40;
    const offset=input.offset??0;

    if(!Number.isSafeInteger(limit) ||
       limit<1 || limit>100 ||
       !Number.isSafeInteger(offset) ||
       offset<0 || offset>100000){
        throw Error("INBOX_PAGINATION_INVALID");
    }

    return {date,limit,offset};
}

const scopeWhere=`
    o.owner_id=$1::uuid
    AND o.business_id=$2::uuid
    AND o.branch_id=$3::uuid
`;

const historyTime=`
    COALESCE(
        o.sent_at,o.failed_at,o.created_at
    )
`;

async function listInbox(client,scope,input={}){
    const options=listInput(input);
    const tenant=await authorize(client,scope);

    const result=await client.query(`
        WITH clock AS MATERIALIZED (
            SELECT
                (clock_timestamp()
                  AT TIME ZONE 'Asia/Kolkata')::date AS today
        ),
        history AS MATERIALIZED (
            SELECT
                o.notification_id::text AS "notificationId",
                o.customer_id AS "customerId",
                o.notification_type AS "notificationType",
                o.source_reference AS "sourceReference",
                o.event_payload->>'loanNumber'
                    AS "loanNumber",
                o.event_payload->>'disbursedAmountPaise'
                    AS "disbursedAmountPaise",
                o.business_date::text AS "businessDate",
                o.amount_paise::text AS "amountPaise",
                o.recipient_email AS "recipientEmail",
                o.status::text AS status,
                o.sent_at AS "sentAt",
                o.delivered_at AS "deliveredAt",
                o.failed_at AS "failedAt",
                o.scheduled_at AS "scheduledAt",
                o.created_at AS "createdAt",
                o.failure_code AS "failureCode",
                CASE WHEN o.status::text IN (
                    'FAILED','SKIPPED_EMAIL',
                    'RECONCILIATION_REQUIRED'
                ) THEN left(o.failure_reason,500)
                ELSE NULL END AS "failureReason",
                ${historyTime} AS "historyTime",
                (
                    ${historyTime}
                    AT TIME ZONE 'Asia/Kolkata'
                )::date AS "historyDate",
                (
                    m.seen_version IS DISTINCT FROM o.updated_at
                ) AS unread
            FROM public.paisarule_notification_outbox o
            CROSS JOIN clock
            LEFT JOIN public.paisarule_notification_read_marks m
              ON m.owner_id=o.owner_id
             AND m.business_id=o.business_id
             AND m.branch_id=o.branch_id
             AND m.notification_id=o.notification_id
            WHERE ${scopeWhere}
              AND (
                ${historyTime}
                AT TIME ZONE 'Asia/Kolkata'
              )::date BETWEEN clock.today-30 AND clock.today
        ),
        selected AS MATERIALIZED (
            SELECT *
            FROM history
            WHERE "historyDate"=COALESCE(
                $4::date,(SELECT today FROM clock)
            )
        ),
        page_rows AS (
            SELECT *
            FROM selected
            ORDER BY "historyTime" DESC,
                     "notificationId"::bigint DESC
            LIMIT $5 OFFSET $6
        )
        SELECT
            (SELECT today::text FROM clock) AS "today",
            (SELECT (today-30)::text FROM clock) AS "keepFrom",
            COALESCE(
                $4::date,(SELECT today FROM clock)
            )::text AS "selectedDate",
            (
                SELECT count(*)::text
                FROM history
                WHERE unread AND status=ANY($7::text[])
            ) AS "unreadCount",
            (
                SELECT count(*)::text FROM selected
            ) AS "totalCount",
            (
                SELECT count(*)::text
                FROM selected
                WHERE "sentAt" IS NOT NULL
            ) AS "sentCount",
            (
                SELECT count(*)::text
                FROM selected
                WHERE status='FAILED'
            ) AS "failedCount",
            (
                SELECT count(*)::text
                FROM selected
                WHERE "deliveredAt" IS NOT NULL
            ) AS "deliveredCount",
            COALESCE(
                (
                    SELECT jsonb_agg(
                        to_jsonb(p)
                        ORDER BY "historyTime" DESC,
                            "notificationId"::bigint DESC
                    )
                    FROM page_rows p
                ),
                '[]'::jsonb
            ) AS rows
    `,[
        ...tenant,
        options.date,
        options.limit,
        options.offset,
        BADGE_STATES
    ]);

    if(result.rowCount!==1 ||
       !Array.isArray(result.rows[0].rows)){
        throw Error("INBOX_RESPONSE_INVALID");
    }

    return result.rows[0];
}

async function markRead(client,scope,id){
    id=notificationId(id);

    const tenant=await authorize(client,scope);

    const r=await client.query(`
        INSERT INTO public.paisarule_notification_read_marks(
            owner_id,business_id,branch_id,
            notification_id,seen_version
        )
        SELECT
            o.owner_id,o.business_id,o.branch_id,
            o.notification_id,o.updated_at
        FROM public.paisarule_notification_outbox o
        WHERE ${scopeWhere}
          AND o.notification_id=$4::bigint
          AND (
            ${historyTime} AT TIME ZONE 'Asia/Kolkata'
          )::date >= (
            clock_timestamp() AT TIME ZONE 'Asia/Kolkata'
          )::date-30
        ON CONFLICT(
            owner_id,business_id,branch_id,notification_id
        )
        DO UPDATE SET seen_version=EXCLUDED.seen_version
        RETURNING notification_id
    `,[...tenant,id]);

    return {
        status:r.rowCount===1
            ? "READ"
            : "NOT_FOUND"
    };
}

async function markAllRead(client,scope){
    const tenant=await authorize(client,scope);

    const r=await client.query(`
        INSERT INTO public.paisarule_notification_read_marks(
            owner_id,business_id,branch_id,
            notification_id,seen_version
        )
        SELECT
            o.owner_id,o.business_id,o.branch_id,
            o.notification_id,o.updated_at
        FROM public.paisarule_notification_outbox o
        WHERE ${scopeWhere}
          AND (
            ${historyTime} AT TIME ZONE 'Asia/Kolkata'
          )::date >= (
            clock_timestamp() AT TIME ZONE 'Asia/Kolkata'
          )::date-30
        ON CONFLICT(
            owner_id,business_id,branch_id,notification_id
        )
        DO UPDATE SET seen_version=EXCLUDED.seen_version
        WHERE paisarule_notification_read_marks.seen_version
              IS DISTINCT FROM EXCLUDED.seen_version
    `,tenant);

    return {
        status:"READ",
        markedCount:r.rowCount
    };
}

module.exports=Object.freeze({
    BADGE_STATES,
    authorize,
    notificationId,
    listInput,
    listInbox,
    markRead,
    markAllRead
});