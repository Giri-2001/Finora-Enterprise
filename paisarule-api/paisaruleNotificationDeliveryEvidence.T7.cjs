"use strict";

const crypto=require("node:crypto");

const {
    classifyProviderEvent
}=require("./ownerEmailProviderStatus.D521.js");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TYPES=new Set([
    "email.sent",
    "email.delivered",
    "email.delivery_delayed",
    "email.bounced",
    "email.failed",
    "email.suppressed",
    "email.complained",
    "email.opened",
    "email.clicked"
]);

function email(value){
    return typeof value==="string" &&
        value.length<=254 &&
        value===value.trim() &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function cleanReason(value){
    if(typeof value!=="string"){
        return null;
    }

    const text=value
        .replace(/[\u0000-\u001f\u007f]/g," ")
        .trim()
        .slice(0,300);

    return text||null;
}

function verifyWebhook(raw,headers,secret,nowMs=Date.now()){
    if(!Buffer.isBuffer(raw) ||
       raw.length<2 ||
       raw.length>1048576){
        throw Error("WEBHOOK_RAW_BODY_REQUIRED");
    }

    if(typeof secret!=="string" ||
       !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)){
        throw Error("WEBHOOK_SECRET_INVALID");
    }

    const key=Buffer.from(
        secret.slice(6),"base64"
    );

    if(key.length<24){
        throw Error("WEBHOOK_SECRET_INVALID");
    }

    const id=headers?.["svix-id"];
    const timestamp=headers?.["svix-timestamp"];
    const signatures=headers?.["svix-signature"];

    if(typeof id!=="string" ||
       !/^[A-Za-z0-9_-]{5,150}$/.test(id) ||
       typeof timestamp!=="string" ||
       !/^\d{1,12}$/.test(timestamp) ||
       typeof signatures!=="string" ||
       signatures.length>4096){
        throw Error("WEBHOOK_HEADERS_INVALID");
    }

    if(!Number.isFinite(nowMs) ||
       Math.abs(
           Math.floor(nowMs/1000)-Number(timestamp)
       )>300){
        throw Error("WEBHOOK_TIMESTAMP_EXPIRED");
    }

    const expected=crypto.createHmac("sha256",key)
        .update(id+"."+timestamp+".")
        .update(raw)
        .digest();

    const valid=signatures.split(/\s+/).some(value=>{
        if(!/^v1,[A-Za-z0-9+/]+={0,2}$/.test(value)){
            return false;
        }

        const actual=Buffer.from(
            value.slice(3),"base64"
        );

        return actual.length===expected.length &&
            crypto.timingSafeEqual(actual,expected);
    });

    if(!valid){
        throw Error("WEBHOOK_SIGNATURE_INVALID");
    }

    const payload=JSON.parse(raw.toString("utf8"));

    if(!payload ||
       typeof payload.type!=="string"){
        throw Error("WEBHOOK_EVENT_INVALID");
    }

    if(!TYPES.has(payload.type)){
        return Object.freeze({
            status:"IGNORED_EVENT"
        });
    }

    const data=payload.data;

    if(!data ||
       !UUID.test(data.email_id||"") ||
       !Array.isArray(data.to) ||
       data.to.length!==1 ||
       !email(data.to[0])){
        throw Error("WEBHOOK_PROVIDER_IDENTITY_INVALID");
    }

    // Outer created_at is the actual provider event time.
    // Never use data.created_at as delivery confirmation.
    if(typeof payload.created_at!=="string" ||
       !/^\d{4}-\d{2}-\d{2}T/.test(payload.created_at) ||
       !/(Z|[+-]\d{2}:\d{2})$/.test(payload.created_at)){
        throw Error("WEBHOOK_EVENT_TIME_INVALID");
    }

    const eventMs=Date.parse(payload.created_at);

    if(!Number.isFinite(eventMs) ||
       eventMs>nowMs+300000){
        throw Error("WEBHOOK_EVENT_TIME_INVALID");
    }

    const event=payload.type.slice(6);

    const classification=classifyProviderEvent(event);

    const reasons={
        bounced:"Recipient mail server rejected the email.",
        suppressed:"Email delivery was suppressed by the provider.",
        failed:"Email delivery failed at the provider.",
        complained:"Recipient reported the email as unwanted."
    };

    let failureReason=null;

    if(Object.prototype.hasOwnProperty.call(reasons,event)){
        failureReason=cleanReason(
            data.bounce?.message ??
            data.failed?.reason ??
            data.suppressed?.reason
        )||reasons[event];
    }

    return Object.freeze({
        status:"VERIFIED",
        messageId:id,
        providerMessageId:data.email_id.toLowerCase(),
        recipientEmail:data.to[0],
        eventType:event,
        eventAt:payload.created_at,
        providerStatus:classification.status,
        failureReason,
        payloadHash:crypto.createHash("sha256")
            .update(raw).digest("hex")
    });
}

async function authorize(client){
    const r=await client.query(`
        SELECT current_user::text AS role,
               rolsuper,rolbypassrls
        FROM pg_catalog.pg_roles
        WHERE rolname=current_user
    `);

    const row=r.rows[0];

    if(r.rowCount!==1 ||
       row.role!=="paisarule_notification_delivery" ||
       row.rolsuper!==false ||
       row.rolbypassrls!==false){
        throw Error("DELIVERY_DATABASE_AUTHORITY_DENIED");
    }
}

async function processEvidence(client,event){
    const r=await client.query(`
        SELECT notification_id::text,
               status::text,
               recipient_email
        FROM public.paisarule_notification_outbox
        WHERE provider_message_id=$1
          AND sent_at IS NOT NULL
    `,[event.provider_message_id]);

    if(r.rowCount===0){
        return "PENDING_MATCH";
    }

    if(r.rowCount!==1 ||
       r.rows[0].recipient_email!==event.recipient_email){
        return "IDENTITY_CONFLICT";
    }

    const current=r.rows[0].status;

    if([
        "sent","delivery_delayed","opened","clicked"
    ].includes(event.event_type)){
        return "EVIDENCE_RECORDED";
    }

    if(current!=="SENT"){
        if(current==="DELIVERED" &&
           event.event_type==="delivered"){
            return "ALREADY_APPLIED";
        }

        if(current==="FAILED" &&
           ["bounced","failed","suppressed"]
               .includes(event.event_type)){
            return "ALREADY_APPLIED";
        }

        return "STATE_REVIEW_REQUIRED";
    }

    let state;
    let failureCode=null;

    switch(event.event_type){
        case "delivered":
            state="DELIVERED";
            break;

        case "bounced":
        case "failed":
        case "suppressed":
            state="FAILED";
            failureCode=
                "PROVIDER_"+event.event_type.toUpperCase();
            break;

        case "complained":
            state="RECONCILIATION_REQUIRED";
            failureCode="PROVIDER_COMPLAINT";
            break;

        default:
            return "EVIDENCE_RECORDED";
    }

    const updated=await client.query(`
        UPDATE public.paisarule_notification_outbox
        SET status=$3,
            delivered_at=CASE
                WHEN $3='DELIVERED'
                THEN $4::timestamptz
                ELSE delivered_at END,
            failed_at=CASE
                WHEN $3='FAILED'
                THEN $4::timestamptz
                ELSE failed_at END,
            failure_code=$5,
            failure_reason=$6,
            updated_at=clock_timestamp()
        WHERE provider_message_id=$1
          AND recipient_email=$2
          AND status='SENT'
    `,[
        event.provider_message_id,
        event.recipient_email,
        state,
        event.event_at,
        failureCode,
        event.failure_reason
    ]);

    if(updated.rowCount!==1){
        throw Error("DELIVERY_STATE_CONFLICT");
    }

    return state;
}

async function settleEvidence(client,event){
    const disposition=await processEvidence(client,event);

    if(disposition!=="PENDING_MATCH"){
        const updated=await client.query(`
            UPDATE public.paisarule_notification_provider_inbox
            SET processing_result=$2,
                processed_at=clock_timestamp()
            WHERE message_id=$1
              AND processed_at IS NULL
        `,[event.message_id,disposition]);

        if(updated.rowCount!==1){
            throw Error("DELIVERY_EVIDENCE_SETTLEMENT_CONFLICT");
        }
    }

    return {status:disposition};
}

function createDeliveryService({
    secret,
    withTransaction
}={}){
    if(typeof withTransaction!=="function"){
        throw Error("DELIVERY_TRANSACTION_REQUIRED");
    }

    async function receive(raw,headers){
        const verified=verifyWebhook(raw,headers,secret);

        if(verified.status!=="VERIFIED"){
            return verified;
        }

        return withTransaction(async client=>{
            await authorize(client);

            await client.query(`
                INSERT INTO
                    public.paisarule_notification_provider_inbox(
                        message_id,provider_message_id,
                        recipient_email,event_type,event_at,
                        failure_reason,payload_sha256
                    )
                VALUES($1,$2,$3,$4,$5::timestamptz,$6,$7)
                ON CONFLICT(message_id) DO NOTHING
            `,[
                verified.messageId,
                verified.providerMessageId,
                verified.recipientEmail,
                verified.eventType,
                verified.eventAt,
                verified.failureReason,
                verified.payloadHash
            ]);

            const row=await client.query(`
                SELECT *
                FROM public.paisarule_notification_provider_inbox
                WHERE message_id=$1
                FOR UPDATE
            `,[verified.messageId]);

            if(row.rowCount!==1 ||
               row.rows[0].payload_sha256!==verified.payloadHash){
                throw Error("DELIVERY_EVIDENCE_REPLAY_CONFLICT");
            }

            if(row.rows[0].processed_at){
                return {status:"ALREADY_PROCESSED"};
            }

            return settleEvidence(client,row.rows[0]);
        });
    }

    async function reconcilePending(limit=50){
        if(!Number.isSafeInteger(limit) ||
           limit<1 || limit>100){
            throw Error("DELIVERY_BATCH_LIMIT_INVALID");
        }

        return withTransaction(async client=>{
            await authorize(client);

            const pending=await client.query(`
                SELECT e.*
                FROM public.paisarule_notification_provider_inbox e
                WHERE e.processed_at IS NULL
                  AND EXISTS (
                    SELECT 1
                    FROM public.paisarule_notification_outbox o
                    WHERE o.provider_message_id=e.provider_message_id
                      AND o.sent_at IS NOT NULL
                  )
                ORDER BY e.received_at
                LIMIT $1
                FOR UPDATE OF e SKIP LOCKED
            `,[limit]);

            const results=[];

            for(const event of pending.rows){
                results.push(
                    await settleEvidence(client,event)
                );
            }

            return results;
        });
    }

    return Object.freeze({
        receive,
        reconcilePending
    });
}

module.exports=Object.freeze({
    verifyWebhook,
    createDeliveryService
});