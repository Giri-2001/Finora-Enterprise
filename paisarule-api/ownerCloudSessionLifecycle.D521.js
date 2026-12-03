"use strict";

const crypto=require("node:crypto");

const TOUCH="/owner/auth/session/touch";
const LOGOUT="/owner/auth/session/logout";

function reply(res,status,body){

  res.statusCode=status;

  res.setHeader(
    "Content-Type",
    "application/json; charset=utf-8"
  );

  res.setHeader("Cache-Control","no-store");

  res.setHeader("Pragma","no-cache");

  res.setHeader(
    "X-Content-Type-Options","nosniff"
  );

  res.setHeader(
    "Referrer-Policy","no-referrer"
  );

  res.end(JSON.stringify(body));
}

function deny(res,status,error){

  reply(res,status,{
    success:false,
    error
  });

  return true;
}

function headersOf(req){

  if(
    !Array.isArray(req.rawHeaders) ||
    req.rawHeaders.length%2!==0 ||
    req.rawHeaders.length>200
  )return null;

  const h=new Map();

  for(let i=0;i<req.rawHeaders.length;i+=2){

    const name=req.rawHeaders[i];
    const value=req.rawHeaders[i+1];

    if(
      typeof name!=="string" ||
      typeof value!=="string" ||
      /[\r\n\u0000]/.test(value)
    )return null;

    const key=name.toLowerCase();

    if(h.has(key))return null;

    h.set(key,value);
  }

  return h;
}

function createOwnerCloudSessionLifecycle({

  enabled=false,
  sessionRepository,
  pool,
  assertDatabaseIdentity

}={}){

  if(enabled && (

    !pool ||
    typeof pool.connect!=="function" ||
    typeof assertDatabaseIdentity!=="function" ||
    typeof sessionRepository
      ?.lookupByTokenDigest!=="function" ||
    typeof sessionRepository
      ?.renewAuthorizedActivity!=="function"

  )){

    throw Error(
      "SESSION_LIFECYCLE_DEPENDENCIES_REQUIRED"
    );
  }

  async function revoke(digest){

    let client;
    let begun=false;
    let discard=false;

    try{

      client=await pool.connect();

      await client.query("BEGIN");

      begun=true;

      await assertDatabaseIdentity(client);

      await client.query(
        "SET LOCAL search_path=pg_catalog,public"
      );

      await client.query(
        "SET LOCAL lock_timeout='5s'"
      );

      await client.query(
        "SET LOCAL statement_timeout='10s'"
      );

      const result=await client.query(

        `UPDATE public.paisarule_owner_sessions
         SET revoked_at=clock_timestamp(),
             updated_at=clock_timestamp()
         WHERE token_digest=$1
           AND revoked_at IS NULL
         RETURNING session_id`,

        [digest]

      );

      if(
        !Number.isInteger(result.rowCount) ||
        result.rowCount<0 ||
        result.rowCount>1
      ){

        throw Error(
          "SESSION_REVOCATION_AMBIGUOUS"
        );
      }

      await client.query("COMMIT");

      begun=false;

      return true;

    }catch{

      discard=true;

      if(client && begun){

        await client.query("ROLLBACK")
          .catch(()=>{});
      }

      throw Error(
        "SESSION_REVOCATION_UNAVAILABLE"
      );

    }finally{

      if(client){

        client.release(
          discard ? true : undefined
        );
      }
    }
  }

  async function handle(req,res){

    const pathname=
      String(req?.url||"").split("?")[0];

    if(
      pathname!==TOUCH &&
      pathname!==LOGOUT
    )return false;

    if(!enabled){

      return deny(res,404,"NOT_FOUND");
    }

    if(
      req.method!=="POST" ||
      req.url!==pathname
    ){

      return deny(res,405,"INVALID_REQUEST");
    }

    const h=headersOf(req);

    if(

      !h ||

      h.get("host")!=="api.paisarule.com" ||

      h.get("origin")!=="https://paisarule.com" ||

      h.has("cookie") ||

      h.has("transfer-encoding") ||

      h.has("content-encoding") ||

      (
        h.has("content-length") &&
        h.get("content-length")!=="0"
      )

    ){

      return deny(
        res,403,"REQUEST_NOT_AUTHORIZED"
      );
    }

    const match=/^Bearer ([a-f0-9]{64})$/
      .exec(h.get("authorization")||"");

    if(!match){

      return deny(res,401,"SESSION_REQUIRED");
    }

    const digest=crypto
      .createHash("sha256")
      .update(match[1],"utf8")
      .digest("hex");

    try{

      if(pathname===LOGOUT){

        // Idempotent explicit logout.
        // No other owner session is affected.

        await revoke(digest);

        reply(res,200,{
          success:true,
          status:"OWNER_LOGGED_OUT"
        });

        return true;
      }

      const record=await sessionRepository
        .lookupByTokenDigest(digest);

      if(

        !record ||
        record.active!==true ||
        record.role!=="OWNER" ||
        record.revokedAt!==null ||
        typeof record.ownerId!=="string" ||
        typeof record.branchId!=="string"

      ){

        return deny(
          res,401,"SESSION_INVALID"
        );
      }

      // Owner and branch come exclusively
      // from the authenticated database record.

      const renewed=await sessionRepository
        .renewAuthorizedActivity({

          tokenDigest:digest,

          ownerId:record.ownerId,

          branchId:record.branchId

        });

      if(

        !renewed ||
        renewed.active!==true ||
        renewed.role!=="OWNER" ||
        renewed.revokedAt!==null ||
        renewed.ownerId!==record.ownerId ||
        renewed.branchId!==record.branchId ||
        !Number.isFinite(
          Date.parse(renewed.databaseNow)
        ) ||
        !Number.isFinite(
          Date.parse(renewed.expiresAt)
        ) ||
        Date.parse(renewed.expiresAt)<=
          Date.parse(renewed.databaseNow)

      ){

        return deny(
          res,401,"SESSION_INVALID"
        );
      }

      reply(res,200,{

        success:true,

        status:"OWNER_SESSION_RENEWED",

        ownerId:renewed.ownerId,

        branchId:renewed.branchId,

        databaseNow:renewed.databaseNow,

        expiresAt:renewed.expiresAt

      });

      return true;

    }catch{

      return deny(
        res,503,"SESSION_SERVICE_UNAVAILABLE"
      );
    }
  }

  return Object.freeze({handle});
}

module.exports=Object.freeze({
  createOwnerCloudSessionLifecycle
});