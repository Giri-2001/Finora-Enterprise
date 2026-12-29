"use strict";

const crypto = require("node:crypto");

const {
    createRepository: createCustomerOtpRepository
} = require("./paisaruleNotificationCustomerOtpRepository.T1.cjs");

const {
    isOtpAction,
    createOtpMail,
    executeOtpHttpAction
} = require("./paisaruleNotificationCustomerOtpHttpFlow.T1.cjs");

const {
    createTransactionWriteGuard,
    runWithCustomerRequest
} = require("./paisaruleCustomerTransactionGuard.D521.js");

const inbox = require("./paisaruleNotificationInbox.T7.cjs");

const {
    setPreferenceInTransaction
} = require("./paisaruleNotificationPreferenceRepository.T7.cjs");

const {
    readLatestCustomer,
    resolveRecipient
} = require("./paisaruleNotificationCustomerBinding.T7.cjs");

const ROUTE = "/owner/notifications/customer";
const DOMAIN = "PAISARULE_NOTIFICATION_GATEWAY_V1";
const MAX_BODY = 8192;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SESSION_LOOKUP_SQL = `
WITH db_clock AS MATERIALIZED (
  SELECT clock_timestamp() AS server_now
)
SELECT
  s.owner_id,
  s.branch_id,
  b.business_id,
  p.owner_name,
  p.business_name,
  s.created_at AS login_at,
  s.revoked_at,
  s.expires_at,
  t.server_now AS database_now
FROM public.paisarule_owner_sessions s

JOIN public.paisarule_owner_credentials c
  ON c.registration_intent_id=s.owner_id

JOIN public.paisarule_registration_applications a
  ON a.registration_intent_id=c.registration_intent_id
 AND a.branch_id=s.branch_id

JOIN public.paisarule_registration_application_profiles p
  ON p.registration_intent_id=c.registration_intent_id

JOIN public.paisarule_owner_username_reservations u
  ON u.registration_intent_id=c.registration_intent_id
 AND u.username=p.username

JOIN public.paisarule_businesses b
  ON b.registration_intent_id=c.registration_intent_id
 AND b.business_id=a.business_id

JOIN public.paisarule_branches br
  ON br.registration_intent_id=c.registration_intent_id
 AND br.branch_id=a.branch_id
 AND br.business_id=b.business_id

CROSS JOIN db_clock t

WHERE s.token_digest=$1
  AND s.revoked_at IS NULL
  AND s.expires_at > t.server_now
  AND a.approval_status IN ('APPROVED','SELF_REGISTERED')
  AND u.reservation_status='ACTIVE'
  AND b.access_status='ACTIVE'
  AND br.access_status='ACTIVE'
`;

function createNotificationGatewayVerifier({
    secretHex, nonceAdmission, now = Date.now
} = {}) {
    if (
        typeof secretHex !== "string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex) ||
        typeof nonceAdmission?.admit !== "function"
    ) {
        throw Error("NOTIFICATION_GATEWAY_AUTHORITY_REQUIRED");
    }

    const secret = Buffer.from(secretHex,"hex");

    return async function verify(req,raw) {
        if (
            req.method !== "POST" ||
            req.url !== ROUTE ||
            !Buffer.isBuffer(raw) ||
            raw.length > MAX_BODY
        ) return false;

        const h = req.headers || {};
        const auth = h.authorization;
        const time = h["x-paisarule-notification-time"];
        const nonce = h["x-paisarule-notification-nonce"];
        const signature = h["x-paisarule-notification-signature"];

        if (
            typeof auth !== "string" ||
            !/^Bearer [a-f0-9]{64}$/.test(auth) ||
            typeof time !== "string" ||
            !/^\d{13}$/.test(time) ||
            typeof nonce !== "string" ||
            !/^[a-f0-9]{32}$/.test(nonce) ||
            typeof signature !== "string" ||
            !/^[a-f0-9]{64}$/.test(signature)
        ) return false;

        const protectedHeaders = new Set([
            "authorization",
            "x-paisarule-notification-time",
            "x-paisarule-notification-nonce",
            "x-paisarule-notification-signature"
        ]);

        if (Array.isArray(req.rawHeaders)) {
            const seen = new Set();

            for (let i=0;i<req.rawHeaders.length;i+=2) {
                const name = req.rawHeaders[i].toLowerCase();

                if (!protectedHeaders.has(name)) continue;
                if (seen.has(name)) return false;

                seen.add(name);
            }
        }

        const current = now();

        if (
            !Number.isFinite(current) ||
            Math.abs(current-Number(time))>30000
        ) return false;

        const bodyHash = crypto.createHash("sha256")
            .update(raw).digest("hex");

        const canonical = JSON.stringify([
            DOMAIN,"POST",ROUTE,auth,time,nonce,bodyHash
        ]);

        const expected = crypto.createHmac("sha256",secret)
            .update(canonical,"utf8").digest();

        if (!crypto.timingSafeEqual(
            expected,Buffer.from(signature,"hex")
        )) return false;

        const nonceKey = crypto.createHmac("sha256",secret)
            .update(DOMAIN+"\0NONCE\0")
            .update(nonce,"utf8")
            .digest("hex");

        try {
            return await nonceAdmission.admit({
                nonceKey,
                signedTimestamp:Math.floor(Number(time)/1000),
                maxClockSkewSeconds:30,
                ttlSeconds:90
            }) === true;
        } catch {
            return false;
        }
    };
}

function respond(res,status,data) {
    const raw = JSON.stringify(data);

    res.writeHead(status,{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"no-store, private",
        "Pragma":"no-cache",
        "X-Content-Type-Options":"nosniff",
        "Referrer-Policy":"no-referrer",
        "Content-Length":Buffer.byteLength(raw)
    });

    res.end(raw);
}

function deny(res,status,error) {
    respond(res,status,{success:false,error});
}

function validateInput(body) {
    if (
        !body ||
        typeof body!=="object" ||
        Array.isArray(body) ||
        Object.getPrototypeOf(body)!==Object.prototype
    ) throw Error("INVALID_NOTIFICATION_INPUT");

    const allowed = {
        list:["action","date","limit","offset"],
        markRead:["action","notificationId"],
        markAllRead:["action"],
        preference:["action","customerId"],
        toggle:["action","customerId","enabled"],
        otpIssue:["action","customerId","consentConfirmed"],
        otpVerify:["action","customerId","challengeId","code"]
    };

    if (
        !Object.hasOwn(allowed,body.action) ||
        !Object.keys(body).every(
            key=>allowed[body.action].includes(key)
        )
    ) throw Error("INVALID_NOTIFICATION_ACTION");

    if (body.action==="list") {
        return {
            action:"list",
            ...inbox.listInput(body)
        };
    }

    if (body.action==="markRead") {
        if (typeof body.notificationId!=="string") {
            throw Error("INVALID_NOTIFICATION_ID");
        }

        return {
            action:body.action,
            notificationId:inbox.notificationId(
                body.notificationId
            )
        };
    }

    if (
        body.action==="preference" ||
        body.action==="toggle" ||
        isOtpAction(body.action)
    ) {
        if (
            typeof body.customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(body.customerId)
        ) throw Error("INVALID_CUSTOMER_ID");
    }

    if (
        body.action==="toggle" &&
        typeof body.enabled!=="boolean"
    ) throw Error("INVALID_NOTIFICATION_TOGGLE");

    if (body.action==="otpIssue") {
        if (
            Object.keys(body).length!==3 ||
            typeof body.consentConfirmed!=="boolean"
        ) throw Error("INVALID_NOTIFICATION_INPUT");
    }

    if (body.action==="otpVerify") {
        if (
            Object.keys(body).length!==4 ||
            typeof body.challengeId!=="string" ||
            !/^[a-f0-9]{32}$/.test(body.challengeId) ||
            typeof body.code!=="string" ||
            !/^\d{6}$/.test(body.code)
        ) throw Error("INVALID_NOTIFICATION_INPUT");
    }

    return body;
}

async function readPreference(client,scope,customerId) {
    const customer = await readLatestCustomer(
        client,scope,customerId
    );

    const result = await client.query(`
        SELECT enabled,verified_email,consent_at,
               email_verified_at,first_enabled_at,
               last_enabled_at,last_disabled_at,revision
        FROM public.paisarule_notification_preferences
        WHERE owner_id=$1::uuid
          AND business_id=$2::uuid
          AND branch_id=$3::uuid
          AND customer_id=$4
    `,[
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        customerId
    ]);

    if (result.rowCount>1) {
        throw Error("NOTIFICATION_PREFERENCE_INVALID");
    }

    const p = result.rows[0];

    const recipient = resolveRecipient(customer,{
        ...p,enabled:true
    });

    return {
        customerId,
        registeredEmail:customer.email,
        enabled:p?.enabled===true,
        eligibleToEnable:recipient.allowed===true,
        verificationRequired:recipient.allowed!==true,
        verificationReason:recipient.allowed
            ? null
            : recipient.reason,
        emailVerifiedAt:p?.email_verified_at??null,
        consentAt:p?.consent_at??null,
        firstEnabledAt:p?.first_enabled_at??null,
        lastEnabledAt:p?.last_enabled_at??null,
        lastDisabledAt:p?.last_disabled_at??null,
        revision:String(p?.revision??0)
    };
}

function createOwnerNotificationHttp({
    pool,
    assertDatabaseIdentity,
    verifyGateway,
    authorizeWrite,
    otpRepository=null,
    otpMail=null
} = {}) {
    if (
        typeof pool?.connect!=="function" ||
        typeof assertDatabaseIdentity!=="function" ||
        typeof verifyGateway!=="function" ||
        typeof authorizeWrite!=="function"
    ) throw Error("NOTIFICATION_HTTP_DEPENDENCIES_REQUIRED");

    const guard = createTransactionWriteGuard({
        authorizeWrite
    });

    async function execute(req,input) {
        const client = await pool.connect();

        let transaction = false;
        let committing = false;
        let discard = false;

        try {
            await client.query("BEGIN");
            transaction = true;

            await assertDatabaseIdentity(client);

            await client.query(
                "SET LOCAL search_path = pg_catalog, public"
            );

            await client.query(
                "SET LOCAL statement_timeout = '8s'"
            );

            await client.query(
                "SET LOCAL lock_timeout = '3s'"
            );

            const bearer = /^Bearer ([a-f0-9]{64})$/
                .exec(req.headers.authorization);

            if (!bearer) {
                throw Error("NOTIFICATION_SESSION_REQUIRED");
            }

            const digest = crypto.createHash("sha256")
                .update(bearer[1],"utf8").digest("hex");

            const session = await client.query(
                SESSION_LOOKUP_SQL,[digest]
            );

            const row = session.rows[0];

            if (
                session.rowCount!==1 ||
                !UUID.test(row?.owner_id??"") ||
                !UUID.test(row?.business_id??"") ||
                !UUID.test(row?.branch_id??"") ||
                row.revoked_at!==null ||
                !(row.expires_at instanceof Date) ||
                !(row.database_now instanceof Date) ||
                !Number.isFinite(row.expires_at.getTime()) ||
                !Number.isFinite(row.database_now.getTime()) ||
                row.expires_at<=row.database_now
            ) throw Error("NOTIFICATION_SESSION_INVALID");

            const scope = Object.freeze({
                role:"OWNER",
                ownerId:row.owner_id,
                businessId:row.business_id,
                branchId:row.branch_id
            });

            await runWithCustomerRequest(
                req,()=>guard(client,scope)
            );

            await client.query(`
                SELECT
                    set_config('paisarule.owner_id',$1,true),
                    set_config('paisarule.business_id',$2,true),
                    set_config('paisarule.branch_id',$3,true)
            `,[
                scope.ownerId,
                scope.businessId,
                scope.branchId
            ]);

            await inbox.authorize(client,scope);

            let result;

            switch (input.action) {
                case "list":
                    result = await inbox.listInbox(
                        client,scope,input
                    );
                    break;

                case "markRead":
                    result = await inbox.markRead(
                        client,scope,input.notificationId
                    );
                    break;

                case "markAllRead":
                    result = await inbox.markAllRead(
                        client,scope
                    );
                    break;

                case "preference":
                    result = await readPreference(
                        client,scope,input.customerId
                    );
                    break;

                case "toggle":
                    result = await setPreferenceInTransaction(
                        client,scope,input.customerId,input.enabled
                    );
                    break;

                case "otpIssue":
                    if (!otpRepository)
                        throw Error("NOTIFICATION_UNAVAILABLE");

                    result=await otpRepository.issueInternal(
                        client,scope,input.customerId,
                        input.consentConfirmed
                    );

                    if (result.status==="ISSUED") {
                        result={
                            ...result,
                            businessName:row.business_name
                        };
                    }
                    break;

                case "otpVerify":
                    if (!otpRepository)
                        throw Error("NOTIFICATION_UNAVAILABLE");

                    result=await otpRepository.verifyInTransaction(
                        client,scope,input.customerId,
                        input.challengeId,input.code
                    );
                    break;

                case "otpDeliveryInternal":
                    if (!otpRepository)
                        throw Error("NOTIFICATION_UNAVAILABLE");

                    result=await otpRepository.confirmDeliveryInternal(
                        client,scope,input.customerId,
                        input.challengeId,input.accepted
                    );
                    break;

                default:
                    throw Error("INVALID_NOTIFICATION_ACTION");
            }

            committing = true;
            await client.query("COMMIT");

            transaction = false;
            committing = false;

            return result;

        } catch(error) {
            if (committing) {
                discard = true;

                throw Error(
                    "NOTIFICATION_TRANSACTION_UNCERTAIN"
                );
            }

            if (transaction) {
                try {
                    await client.query("ROLLBACK");
                } catch {
                    discard = true;
                }
            } else {
                discard = true;
            }

            throw error;

        } finally {
            client.release(
                discard
                    ? Error("NOTIFICATION_CONNECTION_DISCARD")
                    : undefined
            );
        }
    }

    async function handle(req,res) {
        if (
            String(req.url||"").split("?")[0]!==ROUTE
        ) return false;

        if (req.method!=="POST" || req.url!==ROUTE) {
            deny(res,405,"METHOD_NOT_ALLOWED");
            return true;
        }

        if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i
            .test(req.headers?.["content-type"]??"")) {
            deny(res,415,"INVALID_CONTENT_TYPE");
            return true;
        }

        const declared = req.headers?.["content-length"];

        if (
            declared!==undefined &&
            (!/^\d+$/.test(declared) ||
                Number(declared)>MAX_BODY)
        ) {
            deny(res,413,"NOTIFICATION_BODY_TOO_LARGE");
            return true;
        }

        try {
            const chunks = [];
            let size = 0;

            for await (const chunk of req) {
                const bytes = Buffer.from(chunk);

                size += bytes.length;

                if (size>MAX_BODY) {
                    deny(res,413,"NOTIFICATION_BODY_TOO_LARGE");
                    return true;
                }

                chunks.push(bytes);
            }

            const raw = Buffer.concat(chunks);

            if (await verifyGateway(req,raw)!==true) {
                deny(res,401,"NOTIFICATION_GATEWAY_DENIED");
                return true;
            }

            let input;

            try {
                input = validateInput(
                    JSON.parse(
                        new TextDecoder("utf-8",{
                            fatal:true
                        }).decode(raw)
                    )
                );
            } catch {
                deny(res,400,"INVALID_NOTIFICATION_INPUT");
                return true;
            }

            const data = isOtpAction(input.action)
                ? await executeOtpHttpAction({
                    input,
                    execute:action=>execute(req,action),
                    deliver:otpMail
                })
                : await execute(req,input);

            respond(res,200,{
                success:true,data
            });

        } catch(error) {
            const code = String(error?.message??"");

            if (
                code.startsWith("NOTIFICATION_SESSION") ||
                code.startsWith("TRANSACTION_SESSION") ||
                code.startsWith("TRANSACTION_ELIGIBILITY") ||
                code.startsWith("TRANSACTION_WRITE")
            ) {
                deny(res,401,"NOTIFICATION_SESSION_INVALID");
            } else if ([
                "CONSENT_REQUIRED",
                "LATEST_EMAIL_VERIFICATION_REQUIRED",
                "CUSTOMER_EMAIL_MISSING"
            ].includes(code)) {
                deny(res,409,code);
            } else {
                deny(res,503,"NOTIFICATION_UNAVAILABLE");
            }
        }

        return true;
    }

    return Object.freeze({handle});
}

function createNotificationProductionBinding({
    pool,env=process.env
} = {}) {

    if (
        env.PAISARULE_NOTIFICATION_RELEASE_APPROVED!=="1"
    ) {
        return Object.freeze({
            enabled:false,

            async handle(req,res) {
                if (
                    String(req.url||"").split("?")[0]!==ROUTE
                ) return false;

                deny(res,503,"NOTIFICATION_UNAVAILABLE");

                return true;
            }
        });
    }

    const {
        assertReleaseIdentity
    } = require("./paisaruleCustomerWriteProductionBinding.D521.js");

    assertReleaseIdentity(env);

    if (
        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED!=="1"
    ) throw Error("CUSTOMER_AUTHORITY_REQUIRED");

    const secretHex =
        env.PAISARULE_NOTIFICATION_GATEWAY_SECRET;

    if (
        typeof secretHex!=="string" ||
        !/^[a-f0-9]{64}$/i.test(secretHex)
    ) throw Error("NOTIFICATION_GATEWAY_SECRET_REQUIRED");

    const existingSecrets = [
        env.PAISARULE_CUSTOMER_GATEWAY_SECRET,
        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET,
        env.PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX,
        env.PAISARULE_OWNER_AUTH_RATE_SECRET_HEX
    ];

    if (existingSecrets.some(value=>
        typeof value==="string" &&
        value.toLowerCase()===secretHex.toLowerCase()
    )) throw Error("INDEPENDENT_NOTIFICATION_SECRET_REQUIRED");

    const {
        assertDatabaseIdentity
    } = require("./ownerProductionReviewRuntime.D521.js");

    const {
        createOwnerAuthNonceRepository
    } = require("./ownerAuthNonceRepository.D521.js");

    const {
        createCustomerProductionAuthority
    } = require("./paisaruleCustomerProductionAuthority.D521.js");

    const nonceAdmission = createOwnerAuthNonceRepository({
        pool,assertDatabaseIdentity
    });

    const verifyGateway = createNotificationGatewayVerifier({
        secretHex,nonceAdmission
    });

    const authorizeWrite = createCustomerProductionAuthority({
        env,kind:"NOTIFICATION"
    });

    let otpRepository=null;
    let otpMail=null;

    if (
        env.PAISARULE_CUSTOMER_NOTIFICATION_OTP_RELEASE_APPROVED==="1"
    ) {
        const otpSecretHex=
            env.PAISARULE_CUSTOMER_NOTIFICATION_OTP_SECRET_HEX;

        if (
            typeof otpSecretHex!=="string" ||
            !/^[a-f0-9]{64}$/i.test(otpSecretHex)
        ) throw Error("CUSTOMER_OTP_SECRET_REQUIRED");

        if (
            [secretHex,...existingSecrets].some(value=>
                typeof value==="string" &&
                value.toLowerCase()===otpSecretHex.toLowerCase()
            )
        ) throw Error("INDEPENDENT_CUSTOMER_OTP_SECRET_REQUIRED");

        otpRepository=createCustomerOtpRepository({
            secret:Buffer.from(otpSecretHex,"hex")
        });

        otpMail=createOtpMail({
            apiKey:env.PAISARULE_CUSTOMER_NOTIFICATION_OTP_RESEND_API_KEY
        });
    }

    const binding = createOwnerNotificationHttp({
        pool,
        assertDatabaseIdentity,
        verifyGateway,
        authorizeWrite,
        otpRepository,
        otpMail
    });

    return Object.freeze({
        enabled:true,
        handle:binding.handle
    });
}

module.exports = Object.freeze({
    ROUTE,
    DOMAIN,
    validateInput,
    createNotificationGatewayVerifier,
    createOwnerNotificationHttp,
    createNotificationProductionBinding
});