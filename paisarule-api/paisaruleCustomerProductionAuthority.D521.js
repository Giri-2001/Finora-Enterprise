"use strict";

const {
    createLimitedCustomerWriteAuthority
}=require("./paisaruleCustomerLimitedAuthority.D521.js");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const PRODUCTION_IDENTITY=Object.freeze({
    RAILWAY_PROJECT_ID:
        "f8882895-93dd-41c1-abda-e3a72b66ec75",

    RAILWAY_ENVIRONMENT_ID:
        "f321e654-92cc-437a-9781-241e4a994b45",

    RAILWAY_SERVICE_ID:
        "02f67f89-0d21-42aa-a24f-c54495ba32b2"
});

const CUSTOMER_ROUTES=new Set([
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

const NOTIFICATION_ROUTES=new Set([
    "/owner/notifications/customer"
]);

const MEDIA_ROUTES=new Set([
    "/owner/storage/customers/media/start",
    "/owner/storage/customers/media/status",
    "/owner/storage/customers/media/part",
    "/owner/storage/customers/media/finish",
    "/owner/storage/customers/media/replace"
]);

function createCustomerProductionAuthority({
    env=process.env,
    now=Date.now,
    kind="CUSTOMER"
}={}){

    if(kind!=="CUSTOMER" && kind!=="MEDIA" && kind!=="NOTIFICATION"){
        throw Error("INVALID_CUSTOMER_AUTHORITY_KIND");
    }

    const routes=kind==="MEDIA"
        ? MEDIA_ROUTES
        : kind==="NOTIFICATION"
            ? NOTIFICATION_ROUTES
            : CUSTOMER_ROUTES;

    const identityKeys=Object.keys(PRODUCTION_IDENTITY);

    if (
        kind==="NOTIFICATION" &&
        env.PAISARULE_NOTIFICATION_RELEASE_APPROVED!=="1"
    ) {
        return async function denyNotification() {
            return false;
        };
    }

    const limitedAuthority=
        createLimitedCustomerWriteAuthority({env,now});

    return async function authorize(scope,req){

        if(
            !scope ||
            scope.role!=="OWNER" ||
            !UUID.test(scope.ownerId || "") ||
            !UUID.test(scope.businessId || "") ||
            !UUID.test(scope.branchId || "") ||
            req?.method!=="POST" ||
            !routes.has(req.url)
        ){
            return false;
        }

        if(
            env.PAISARULE_CUSTOMER_WRITE_RELEASE_APPROVED!=="1"
        ){
            return false;
        }

        if(
            kind==="MEDIA" &&
            env.PAISARULE_CUSTOMER_MEDIA_RELEASE_APPROVED!=="1"
        ){
            return false;
        }

        // Preserve isolated local testing.
        // Never fall back to limited authority on Railway.

        const railwayRuntime=identityKeys.some(
            key=>env[key]!==undefined
        ) || env.RAILWAY_DEPLOYMENT_ID!==undefined;

        if(!railwayRuntime){

            return limitedAuthority(
                scope,
                kind==="MEDIA"
                    ? {
                        method:"POST",
                        url:"/owner/storage/customers/save"
                    }
                    : req
            );
        }

        if(
            !identityKeys.every(
                key=>env[key]===PRODUCTION_IDENTITY[key]
            )
        ){
            return false;
        }

        if(
            env.PAISARULE_OWNER_AUTH_RELEASE_APPROVED!=="1" ||
            env.PAISARULE_OWNER_HANDOVER_RELEASE_APPROVED!=="1" ||
            env.PAISARULE_CLOUD_ADMIN_REVIEW_RELEASE_APPROVED!=="1"
        ){
            return false;
        }

        if(
            kind==="MEDIA" &&
            env.PAISARULE_INTERNAL_STORAGE_RELEASE_APPROVED!=="1"
        ){
            return false;
        }

        // Scope is resolved by the existing authenticated
        // server-side database session lookup.
        // Transaction guards independently revalidate
        // eligibility, session expiry and tenant identity.

        return true;
    };
}

module.exports=Object.freeze({
    createCustomerProductionAuthority
});