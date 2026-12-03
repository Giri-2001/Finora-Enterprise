"use strict";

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

const {createHash} = require("node:crypto");

const {
    createCustomerDraftRepository
} = require("./paisaruleCustomerDraftRepository.D521.js");

const {
    createCustomerDraftHttp
} = require("./paisaruleCustomerDraftHttp.D521.js");

const {
    createAtomicCustomerUpdateRepository
} = require("./paisaruleAtomicCustomerUpdate.D521.js");

const {
    createCustomerUpdateHttp
} = require("./paisaruleCustomerUpdateHttp.D521.js");

const CUSTOMER_ROUTES = new Set([
    "/owner/storage/customers/save",
    "/owner/storage/customers/update",
    "/owner/storage/customers/draft/patch",
    "/owner/storage/customers/draft/recover",
    "/owner/storage/customers/draft/discover",
    "/owner/storage/customers/draft/cancel",
    "/owner/storage/customers/draft/edit/start",
    "/owner/storage/customers/draft/edit/recover",
    "/owner/storage/customers/draft/edit/discover"
]);

const {
    createAtomicCustomerWriteRepository
} = require("./paisaruleAtomicCustomerWrite.D521.js");

const {
    createCustomerWriteHttp
} = require("./paisaruleCustomerWriteHttp.D521.js");

const {
    createCustomerWriteVerifier
} = require("./paisaruleCustomerWriteVerifier.D521.js");

const {
    createCustomerProductionAuthority
} = require("./paisaruleCustomerProductionAuthority.D521.js");

const {
    createTransactionWriteGuard,
    runWithCustomerRequest
} = require("./paisaruleCustomerTransactionGuard.D521.js");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function formatCustomerId(business,branch,number) {

    if (
        typeof business !== "string" ||
        typeof branch !== "string" ||
        !/^[A-Z0-9]+$/.test(business) ||
        !/^[A-Z0-9]+$/.test(branch) ||
        !Number.isSafeInteger(number) ||
        number < 1 ||
        number > 999999
    ) {
        throw Error("INVALID_CUSTOMER_ID_COMPONENTS");
    }

    const id = business + "-" +
        branch + "-" +
        String(number).padStart(6,"0");

    if (id.length > 256) {
        throw Error("CUSTOMER_ID_LENGTH_INVALID");
    }

    return id;
}

function createCustomerWriteBinding({
    pool,
    assertDatabaseIdentity,
    nonceAdmission,
    buildValidatedProfile,
    resolveVerifiedMedia,
    retentionSeconds,
    env = process.env
} = {}) {

    const releaseApproved =
        env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED === "1";

    if (!releaseApproved) {

        return Object.freeze({

            enabled:false,

            async handle(req,res) {

                if (
                    !CUSTOMER_ROUTES.has(String(req.url || "").split("?")[0])
                ) {
                    return false;
                }

                res.writeHead(503,{
                    "Content-Type":"application/json",
                    "Cache-Control":"no-store"
                });

                res.end(JSON.stringify({
                    success:false,
                    error:"CUSTOMER_WRITE_UNAVAILABLE"
                }));

                return true;
            }
        });
    }

    if (
        !pool ||
        typeof pool.connect !== "function" ||
        typeof assertDatabaseIdentity !== "function" ||
        typeof buildValidatedProfile !== "function" ||
        typeof resolveVerifiedMedia !== "function"
    ) {
        throw Error("CUSTOMER_WRITE_BINDINGS_REQUIRED");
    }

    const secretHex =
        env.PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET;

    const verifyGatewayRequest =
        createCustomerWriteVerifier({
            secretHex,
            nonceAdmission
        });

    const authorizeWrite =
        createCustomerProductionAuthority({env,kind:"CUSTOMER"});

    const transactionGuard =
        createTransactionWriteGuard({
            authorizeWrite
        });

    // The request must have passed the signed HTTP boundary.
    // No scope is accepted from request JSON.

    async function authorizeTransaction(client,authority) {

        const req = authority?.request;

        const header =
            req?.headers?.authorization;

        const match =
            typeof header === "string"
                ? /^Bearer ([a-f0-9]{64})$/.exec(header)
                : null;

        if (!match) {
            throw Error("CUSTOMER_SESSION_REQUIRED");
        }

        const digest = createHash("sha256")
            .update(match[1],"utf8")
            .digest("hex");

        const result = await client.query(
            SESSION_LOOKUP_SQL,
            [digest]
        );

        if (result.rowCount !== 1) {
            throw Error("CUSTOMER_SESSION_INVALID");
        }

        const row = result.rows[0];

        const scope = Object.freeze({

            role:"OWNER",

            ownerId:row.owner_id,

            businessId:row.business_id,

            branchId:row.branch_id

        });

        if (
            !UUID.test(scope.ownerId) ||
            !UUID.test(scope.businessId) ||
            !UUID.test(scope.branchId) ||
            row.revoked_at !== null ||
            !(row.database_now instanceof Date) ||
            !(row.expires_at instanceof Date) ||
            !Number.isFinite(row.database_now.getTime()) ||
            !Number.isFinite(row.expires_at.getTime()) ||
            row.expires_at.getTime() <=
                row.database_now.getTime()
        ) {
            throw Error("CUSTOMER_SESSION_INVALID");
        }

        await runWithCustomerRequest(
            req,
            ()=>transactionGuard(client,scope)
        );

        return scope;
    }

    const repository =
        createAtomicCustomerWriteRepository({

            pool,

            assertDatabaseIdentity,

            authorizeTransaction,

            buildValidatedProfile,

            formatCustomerId,

            resolveVerifiedMedia

        });

    const verifiedRequests = new WeakSet();

    const http = createCustomerWriteHttp({

        repository,

        async verifyGatewayRequest(req,body) {

            const valid =
                await verifyGatewayRequest(req,body);

            if (valid === true) {
                verifiedRequests.add(req);
            }

            return valid === true;
        },

        async resolveAuthorization(req) {

            if (!verifiedRequests.has(req)) {
                return null;
            }

            verifiedRequests.delete(req);

            return Object.freeze({
                request:req
            });
        },

        releaseApproved:true

    });

    const updateRepository =
        createAtomicCustomerUpdateRepository({
            pool,
            assertDatabaseIdentity,
            authorizeTransaction,
            buildValidatedProfile,
            formatCustomerId,
            resolveVerifiedMedia
        });

    const verifiedUpdateRequests = new WeakSet();

    const updateHttp = createCustomerUpdateHttp({

        repository:updateRepository,

        async verifyGatewayRequest(req,body) {

            const valid =
                await verifyGatewayRequest(req,body);

            if (valid === true) {
                verifiedUpdateRequests.add(req);
            }

            return valid === true;
        },

        async resolveAuthorization(req) {

            if (!verifiedUpdateRequests.has(req)) {
                return null;
            }

            verifiedUpdateRequests.delete(req);

            return Object.freeze({
                request:req
            });
        },

        releaseApproved:true
    });

    const draftRepository =
        createCustomerDraftRepository({

            pool,

            assertDatabaseIdentity,

            authorizeTransaction,

            retentionSeconds

        });

    const draftHttp = createCustomerDraftHttp({

        repository:draftRepository,

        verifyGatewayRequest,

        async resolveAuthorization(req) {

            // Invoked only after this handler verifies
            // the signed request body.

            return Object.freeze({
                request:req
            });
        },

        releaseApproved:true

    });

    return Object.freeze({

        enabled:true,

        async handle(req,res) {

            if (await draftHttp.handle(req,res)) {
                return true;
            }

            if (await updateHttp.handle(req,res)) {
                return true;
            }

            return http.handle(req,res);
        }

    });
}

module.exports = Object.freeze({

    formatCustomerId,

    createCustomerWriteBinding

});