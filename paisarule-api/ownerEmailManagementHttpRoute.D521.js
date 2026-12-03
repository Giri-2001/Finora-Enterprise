"use strict";

const HOST="durgiri-admin.paisarule.com";
const ORIGIN="https://"+HOST;

const BASE=
  "/registration/admin/applications/email";

const ROUTES=Object.freeze({
  HISTORY:BASE+"/history",
  REQUEST:BASE+"/request",
  RECONCILE:BASE+"/reconcile"
});

const UUID=
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ACTOR=
  /^[A-Za-z0-9._:@-]{3,100}$/;

const MAX_BODY_BYTES=2048;

const validId=v=>
  typeof v==="string" && UUID.test(v);

const STATES=new Set([
  "QUEUED",
  "SENDING",
  "PROVIDER_ACCEPTED",
  "DELIVERED",
  "DELIVERY_FAILED",
  "DELIVERY_UNCERTAIN",
  "BOUNCED",
  "CANCELLED",
  "VERIFICATION_REQUIRED",
  "SUPPRESSED",
  "COMPLAINT_REVIEW_REQUIRED",
  "CONFLICTING_PROVIDER_EVIDENCE",
  "PROVIDER_FAILED",
  "DELIVERY_DELAYED"
]);

function reply(res,httpStatus,body){

  res.writeHead(httpStatus,{

    "Content-Type":
      "application/json; charset=utf-8",

    "Cache-Control":
      "private, no-store",

    "Pragma":"no-cache",

    "X-Content-Type-Options":"nosniff",

    "X-Frame-Options":"DENY",

    "Referrer-Policy":"no-referrer"
  });

  res.end(JSON.stringify(body));

  return true;
}

function error(res,status,code){

  return reply(res,status,{
    success:false,
    error:code
  });
}

function exactKeys(value,keys){

  return Boolean(

    value &&
    typeof value==="object" &&
    !Array.isArray(value) &&

    Object.keys(value).length===
      keys.length &&

    keys.every(
      key=>Object.hasOwn(value,key)
    )
  );
}

function integer(value,min,max){

  return Number.isSafeInteger(value) &&
    value>=min && value<=max;
}

function timestamp(value){

  if(value===null ||
     value===undefined){

    return null;
  }

  const date=new Date(value);

  if(!Number.isFinite(date.getTime())){

    throw Error("INVALID_RESPONSE_TIME");
  }

  return date.toISOString();
}

function projectItem(row){

  if(
    !row ||
    !validId(row.deliveryId) ||
    !STATES.has(row.status) ||
    !["APPROVED","REJECTED"]
      .includes(row.decision) ||
    !["AUTOMATIC","RETRY","RESEND"]
      .includes(row.deliveryKind) ||
    ![
      "OWNER_SETUP",
      "APPROVAL_CONFIRMATION",
      "REJECTION_NOTICE"
    ].includes(row.templateKind) ||
    !integer(
      row.attemptCount,
      0,
      Number.MAX_SAFE_INTEGER
    )
  ){

    throw Error("INVALID_HISTORY_ITEM");
  }

  return {

    deliveryId:row.deliveryId,

    decision:row.decision,

    deliveryKind:row.deliveryKind,

    templateKind:row.templateKind,

    status:row.status,

    requestedAt:
      timestamp(row.requestedAt),

    sendingAt:
      timestamp(row.sendingAt),

    sentAt:
      timestamp(row.sentAt),

    deliveredAt:
      timestamp(row.deliveredAt),

    deliveryVerifiedAt:
      timestamp(row.deliveryVerifiedAt),

    failedAt:
      timestamp(row.failedAt),

    attemptCount:row.attemptCount,

    safetyHold:
      row.safetyHold===true
  };
}

function projectHistory(result,input){

  if(
    !result ||
    result.success!==true ||
    result.status!=="EMAIL_HISTORY_READY" ||
    result.registrationIntentId!==
      input.registrationIntentId ||
    ![
      "PENDING",
      "APPROVED",
      "REJECTED"
    ].includes(result.approvalStatus) ||
    typeof result.registeredEmail!=="string" ||
    result.registeredEmail.length>254 ||
    typeof result.recipientVerified!=="boolean" ||
    !Array.isArray(result.deliveries) ||
    result.deliveries.length>input.limit ||
    result.limit!==input.limit ||
    result.offset!==input.offset
  ){

    throw Error("INVALID_HISTORY_RESPONSE");
  }

  for(const key of [

    "total",
    "totalAttempts",
    "retryCount",
    "resendCount"

  ]){

    if(!integer(
      result[key],
      0,
      Number.MAX_SAFE_INTEGER
    )){

      throw Error(
        "INVALID_HISTORY_COUNT"
      );
    }
  }

  if(
    !result.actions ||
    typeof result.actions.retryAllowed!=="boolean" ||
    typeof result.actions.resendAllowed!=="boolean"
  ){

    throw Error(
      "INVALID_HISTORY_ACTIONS"
    );
  }

  const latest=result.latest
    ?projectItem(result.latest)
    :null;

  const eligible=Boolean(

    result.recipientVerified===true &&
    result.approvalStatus!=="PENDING" &&
    latest &&
    latest.safetyHold===false
  );

  const retryAllowed=Boolean(

    eligible &&
    latest.status==="DELIVERY_FAILED" &&
    result.actions.retryAllowed===true
  );

  const resendAllowed=Boolean(

    eligible &&
    [
      "PROVIDER_ACCEPTED",
      "DELIVERED"
    ].includes(latest.status) &&
    result.actions.resendAllowed===true
  );

  const safeReasons=new Set([

    "NO_DELIVERY_HISTORY",
    "RECIPIENT_NOT_VERIFIED",
    "VERIFICATION_REQUIRED",
    "DELIVERY_ALREADY_ACTIVE",
    "ACTION_NOT_AVAILABLE"

  ]);

  const actionBlockReason=
    retryAllowed || resendAllowed
      ?null
      :safeReasons.has(
        result.actions.actionBlockReason
      )
        ?result.actions.actionBlockReason
        :"ACTION_NOT_AVAILABLE";

  // Independent HTTP response allowlist.
  // Never expose arbitrary repository fields.

  return {

    success:true,

    status:"EMAIL_HISTORY_READY",

    registrationIntentId:
      result.registrationIntentId,

    approvalStatus:
      result.approvalStatus,

    registeredEmail:
      result.registeredEmail,

    recipientVerified:
      result.recipientVerified,

    total:result.total,

    totalAttempts:
      result.totalAttempts,

    retryCount:result.retryCount,

    resendCount:result.resendCount,

    limit:result.limit,

    offset:result.offset,

    latest,

    actions:{

      retryAllowed,

      resendAllowed,

      actionBlockReason
    },

    deliveries:
      result.deliveries.map(
        projectItem
      )
  };
}

function parseHistory(url){

  const keys=[
    ...url.searchParams.keys()
  ];

  if(
    new Set(keys).size!==keys.length ||
    keys.some(
      key=>![
        "registrationIntentId",
        "limit",
        "offset"
      ].includes(key)
    )
  ){

    return null;
  }

  const reg=
    url.searchParams.get(
      "registrationIntentId"
    );

  const rawLimit=
    url.searchParams.get("limit") ?? "25";

  const rawOffset=
    url.searchParams.get("offset") ?? "0";

  if(
    !validId(reg) ||
    !/^[1-9][0-9]{0,2}$/.test(rawLimit) ||
    !/^(0|[1-9][0-9]{0,5})$/
      .test(rawOffset)
  ){

    return null;
  }

  const limit=Number(rawLimit);
  const offset=Number(rawOffset);

  if(
    !integer(limit,1,100) ||
    !integer(offset,0,100000)
  ){

    return null;
  }

  return {

    registrationIntentId:
      reg.toLowerCase(),

    limit,

    offset
  };
}

async function readBody(req){

  const chunks=[];
  let bytes=0;

  for await(const chunk of req){

    const buffer=Buffer.isBuffer(chunk)
      ?chunk
      :Buffer.from(chunk);

    bytes+=buffer.length;

    if(bytes>MAX_BODY_BYTES){

      throw Error("BODY_TOO_LARGE");
    }

    chunks.push(buffer);
  }

  if(bytes===0){

    throw Error("INVALID_JSON");
  }

  return JSON.parse(
    Buffer.concat(chunks)
      .toString("utf8")
  );
}

function createOwnerEmailManagementHttpRoute({
  enabled=false,
  registrationAuth,
  historyRepository,
  manualRepository,
  reconciliationRepository
}={}){

  if(enabled===true){

    if(

      !registrationAuth ||

      typeof registrationAuth.authenticateRead
        !=="function" ||

      typeof registrationAuth.authenticateWrite
        !=="function" ||

      !historyRepository ||

      typeof historyRepository.history
        !=="function" ||

      !manualRepository ||

      typeof manualRepository.request
        !=="function" ||

      !reconciliationRepository ||

      typeof reconciliationRepository.reconcile
        !=="function"

    ){

      throw Error(
        "EMAIL_MANAGEMENT_HTTP_DEPENDENCIES_REQUIRED"
      );
    }
  }

  return async function handle(req,res){

    const raw=req?.url;

    if(typeof raw!=="string"){

      return false;
    }

    const target=raw.split("?")[0];

    if(!Object.values(ROUTES)
      .includes(target)){

      return false;
    }

    if(enabled!==true){

      return error(
        res,503,
        "EMAIL_MANAGEMENT_DISABLED"
      );
    }

    const headers=req.headers || {};

    const isHistory=
      target===ROUTES.HISTORY;

    // Exact admin hostname.
    // Browser writes require exact Origin.
    // Same-origin GET may omit Origin.

    if(

      headers.host!==HOST ||

      (
        headers.origin!==undefined &&
        headers.origin!==ORIGIN
      ) ||

      (
        !isHistory &&
        headers.origin!==ORIGIN
      ) ||

      (
        headers["sec-fetch-site"]!==undefined &&
        headers["sec-fetch-site"]!=="same-origin"
      )

    ){

      return error(
        res,403,
        "ADMIN_ORIGIN_NOT_ALLOWED"
      );
    }

    if(
      req.method!==
        (isHistory?"GET":"POST")
    ){

      return error(
        res,405,
        "METHOD_NOT_ALLOWED"
      );
    }

    if(
      raw.length>512 ||
      raw.includes("#") ||
      (!isHistory && raw!==target)
    ){

      return error(
        res,400,
        "INVALID_EMAIL_API_TARGET"
      );
    }

    let principal=null;

    try{

      principal=isHistory
        ?await registrationAuth.authenticateRead(req)
        :await registrationAuth.authenticateWrite(req);

    } catch {

      principal=null;
    }

    if(

      !principal ||

      principal.authenticated!==true ||

      principal.role!=="PAISARULE_ADMIN" ||

      principal.canReviewRegistrations!==true ||

      typeof principal.reviewerId!=="string" ||

      !ACTOR.test(principal.reviewerId)

    ){

      return error(
        res,403,
        "ADMIN_ACCESS_DENIED"
      );
    }

    // No request body or repository access
    // before authorization.

    try{

      if(isHistory){

        const parsed=parseHistory(
          new URL(raw,ORIGIN)
        );

        if(!parsed){

          return error(
            res,400,
            "INVALID_EMAIL_HISTORY_QUERY"
          );
        }

        const result=
          await historyRepository.history({

            authorized:true,

            ...parsed
          });

        if(
          result?.success!==true
        ){

          return error(

            res,

            result?.status===
              "REGISTRATION_NOT_FOUND"
                ?404:503,

            result?.status===
              "REGISTRATION_NOT_FOUND"
                ?"REGISTRATION_NOT_FOUND"
                :"EMAIL_HISTORY_UNAVAILABLE"
          );
        }

        return reply(

          res,200,

          projectHistory(
            result,parsed
          )
        );
      }

      if(

        typeof headers["content-type"]!=="string" ||

        headers["content-type"].toLowerCase()
          !=="application/json"

      ){

        return error(
          res,415,
          "JSON_CONTENT_TYPE_REQUIRED"
        );
      }

      let body;

      try{

        body=await readBody(req);

      } catch(e){

        return error(

          res,

          e.message==="BODY_TOO_LARGE"
            ?413:400,

          e.message==="BODY_TOO_LARGE"
            ?"BODY_TOO_LARGE"
            :"INVALID_JSON"
        );
      }

      if(target===ROUTES.REQUEST){

        if(

          !exactKeys(body,[

            "registrationIntentId",
            "parentDeliveryId",
            "requestId",
            "action"

          ]) ||

          !validId(
            body.registrationIntentId
          ) ||

          !validId(
            body.parentDeliveryId
          ) ||

          !validId(body.requestId) ||

          ![
            "RETRY","RESEND"
          ].includes(body.action)

        ){

          return error(
            res,400,
            "INVALID_MANUAL_EMAIL_REQUEST"
          );
        }

        const result=
          await manualRepository.request({

            authorized:true,

            actorId:
              principal.reviewerId,

            registrationIntentId:
              body.registrationIntentId
                .toLowerCase(),

            parentDeliveryId:
              body.parentDeliveryId
                .toLowerCase(),

            requestId:
              body.requestId.toLowerCase(),

            action:body.action
          });

        if(result?.success!==true){

          const known=new Set([

            "REGISTRATION_NOT_FOUND",

            "REGISTRATION_NOT_REVIEWED",

            "REQUEST_ID_CONFLICT",

            "EMAIL_HISTORY_NOT_FOUND",

            "STALE_DELIVERY_REFRESH_REQUIRED",

            "REVIEW_DECISION_MISMATCH",

            "DELIVERY_ALREADY_ACTIVE",

            "EMAIL_ACTION_NOT_ALLOWED",

            "VERIFIED_RECIPIENT_REQUIRED",

            "INVALID_OWNER_ACTIVATION_STATE"

          ]);

          const code=known.has(
            result?.status
          )
            ?result.status
            :"EMAIL_REQUEST_UNCONFIRMED";

          return error(

            res,

            code==="REGISTRATION_NOT_FOUND"
              ?404
              :code==="EMAIL_REQUEST_UNCONFIRMED"
                ?503:409,

            code
          );
        }

        if(

          !validId(result.deliveryId) ||

          ![
            "EMAIL_REQUEST_QUEUED",
            "REQUEST_ALREADY_RECORDED"
          ].includes(result.status) ||

          !STATES.has(
            result.deliveryStatus
          ) ||

          (
            result.status==="EMAIL_REQUEST_QUEUED" &&
            result.deliveryStatus!=="QUEUED"
          )

        ){

          throw Error(
            "INVALID_MANUAL_REQUEST_RESULT"
          );
        }

        // Only queue admission confirmed.
        // No email transport invoked here.

        return reply(

          res,

          result.status==="EMAIL_REQUEST_QUEUED"
            ?202:200,

          {

            success:true,

            status:result.status,

            deliveryId:result.deliveryId,

            deliveryStatus:
              result.deliveryStatus
          }
        );
      }

      if(

        !exactKeys(body,["deliveryId"]) ||

        !validId(body.deliveryId)

      ){

        return error(
          res,400,
          "INVALID_RECONCILIATION_REQUEST"
        );
      }

      const id=
        body.deliveryId.toLowerCase();

      const result=
        await reconciliationRepository
          .reconcile({

            authorized:true,

            deliveryId:id,

            actorId:
              principal.reviewerId
          });

      if(result?.success!==true){

        return error(
          res,503,
          "PROVIDER_VERIFICATION_UNAVAILABLE"
        );
      }

      if(
        result.deliveryId!==id ||
        typeof result.recorded!=="boolean" ||
        !STATES.has(result.status)
      ){

        throw Error(
          "INVALID_RECONCILIATION_RESPONSE"
        );
      }

      return reply(res,200,{

        success:true,

        deliveryId:id,

        recorded:result.recorded,

        status:result.status,

        observedAt:
          timestamp(result.observedAt)
      });

    } catch {

      // No SQL errors, tokens, credentials
      // or raw provider responses.

      return error(
        res,503,
        "EMAIL_MANAGEMENT_OUTCOME_UNCONFIRMED"
      );
    }
  };
}

module.exports=Object.freeze({

  createOwnerEmailManagementHttpRoute,

  ROUTES,

  MAX_BODY_BYTES
});