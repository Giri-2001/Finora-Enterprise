const PUBLIC_ORIGIN="https://paisarule.com";
const API_ORIGIN="https://api.paisarule.com";

const ROUTES=new Map([
  ["/owner/auth/session","GET"],
  ["/owner/auth/session/touch","POST"],
  ["/owner/auth/session/logout","POST"]
]);

const ERRORS=new Set([
  "NOT_FOUND",
  "INVALID_REQUEST",
  "REQUEST_NOT_AUTHORIZED",
  "SESSION_REQUIRED",
  "SESSION_INVALID",
  "SESSION_VALIDATION_UNAVAILABLE",
  "SESSION_SERVICE_UNAVAILABLE",
  "RATE_LIMITED"
]);

const uuid=value=>
  typeof value==="string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

function reply(status,data){

  return new Response(
    JSON.stringify(data),
    {
      status,
      headers:{
        "Content-Type":
          "application/json; charset=utf-8",
        "Cache-Control":"no-store",
        "Pragma":"no-cache",
        "X-Content-Type-Options":"nosniff",
        "Referrer-Policy":"no-referrer"
      }
    }
  );
}

function deny(status,error){

  return reply(status,{
    success:false,
    error
  });
}

function canonicalTime(value){

  if(typeof value!=="string")return false;

  const t=new Date(value);

  return Number.isFinite(t.getTime()) &&
    t.toISOString()===value;
}

async function limitedJson(response){

  if(!/^application\/json(?:;|$)/i.test(
    response.headers.get("content-type")||""
  ))throw Error("INVALID_RESPONSE");

  if(!response.body)throw Error("EMPTY_RESPONSE");

  const reader=response.body.getReader();

  let total=0;
  const chunks=[];

  try{

    while(true){

      const item=await reader.read();

      if(item.done)break;

      total+=item.value.byteLength;

      if(total>8192){

        await reader.cancel();

        throw Error("RESPONSE_TOO_LARGE");
      }

      chunks.push(item.value);
    }

  }finally{

    reader.releaseLock();
  }

  const bytes=new Uint8Array(total);

  let offset=0;

  for(const chunk of chunks){

    bytes.set(chunk,offset);

    offset+=chunk.length;
  }

  return JSON.parse(
    new TextDecoder("utf-8",{
      fatal:true
    }).decode(bytes)
  );
}

export function createOwnerSessionGateway({

  upstreamFetch=fetch

}={}){

  return async function handle(request){

    const url=new URL(request.url);

    const expected=ROUTES.get(url.pathname);

    if(
      !expected ||
      url.origin!==PUBLIC_ORIGIN ||
      url.search!=="" ||
      url.href.includes("?")
    ){

      return deny(400,"INVALID_REQUEST");
    }

    if(request.method!==expected){

      return deny(405,"INVALID_REQUEST");
    }

    const origin=request.headers.get("origin");

    if(
      (origin!==null && origin!==PUBLIC_ORIGIN) ||
      (expected==="POST" && origin!==PUBLIC_ORIGIN)
    ){

      return deny(
        403,"REQUEST_NOT_AUTHORIZED"
      );
    }

    const site=request.headers.get(
      "sec-fetch-site"
    );

    if(site!==null && site!=="same-origin"){

      return deny(
        403,"REQUEST_NOT_AUTHORIZED"
      );
    }

    if(
      
      request.headers.has("transfer-encoding") ||
      request.headers.has("content-encoding") ||
      (
        request.headers.has("content-length") &&
        request.headers.get("content-length")!=="0"
      )
    ){

      return deny(400,"INVALID_REQUEST");
    }

    if(request.body!==null){

      const reader=request.body.getReader();

      let timer;

      try{

        const deadline=new Promise((_,reject)=>{

          timer=setTimeout(
            ()=>reject(Error("BODY_TIMEOUT")),
            3000
          );
        });

        while(true){

          const item=await Promise.race([
            reader.read(),
            deadline
          ]);

          if(item.done)break;

          if(item.value.byteLength!==0){

            return deny(400,"INVALID_REQUEST");
          }
        }

      }catch{

        return deny(400,"INVALID_REQUEST");

      }finally{

        clearTimeout(timer);

        void reader.cancel().catch(()=>{});
      }
    }

    const bearer=request.headers.get(
      "authorization"
    )||"";

    if(!/^Bearer [a-f0-9]{64}$/.test(bearer)){

      return deny(401,"SESSION_REQUIRED");
    }

    const controller=new AbortController();

    const timer=setTimeout(
      ()=>controller.abort(),
      25000
    );

    try{

      // Forward only explicitly permitted headers.
      // Never forward browser cookies or user scope.

      const response=await upstreamFetch(

        API_ORIGIN+url.pathname,

        {
          method:expected,

          redirect:"manual",

          signal:controller.signal,

          headers:{

            "Accept":"application/json",

            "Authorization":bearer,

            "Origin":PUBLIC_ORIGIN
          }
        }
      );

      const data=await limitedJson(response);

      if(response.status!==200){

        const allowed=[400,401,403,404,405,429,503];

        if(!allowed.includes(response.status)){

          return deny(
            503,"SESSION_SERVICE_UNAVAILABLE"
          );
        }

        if(
          data?.success!==false ||
          !ERRORS.has(data.error)
        ){

          return deny(
            503,"SESSION_SERVICE_UNAVAILABLE"
          );
        }

        return deny(response.status,data.error);
      }

      if(data?.success!==true){

        return deny(
          503,"SESSION_SERVICE_UNAVAILABLE"
        );
      }

      if(url.pathname.endsWith("/logout")){

        if(data.status!=="OWNER_LOGGED_OUT"){

          return deny(
            503,"SESSION_SERVICE_UNAVAILABLE"
          );
        }

        return reply(200,{
          success:true,
          status:"OWNER_LOGGED_OUT"
        });
      }

      const status=expected==="GET"
        ?"OWNER_SESSION_VALID"
        :"OWNER_SESSION_RENEWED";

      if(
        data.status!==status ||
        (expected==="GET" && data.role!=="OWNER") ||
        !uuid(data.ownerId) ||
        !uuid(data.branchId) ||
        (expected==="GET" && !uuid(data.businessId)) ||
        !canonicalTime(data.databaseNow) ||
        !canonicalTime(data.expiresAt) ||
        Date.parse(data.expiresAt)<=
          Date.parse(data.databaseNow)
      ){

        return deny(
          503,"SESSION_SERVICE_UNAVAILABLE"
        );
      }

      // Only return explicitly allowed fields.
      // Never forward cookies or unexpected secrets.

      return reply(200,{

        success:true,

        status,

        role:"OWNER",

        ownerId:data.ownerId,

        branchId:data.branchId,

        ...(expected==="GET"
          ? { businessId:data.businessId }
          : {}),
        ...(expected==="GET"
          ? projectOwnerDisplayIdentity(data)
          : {}),

        databaseNow:data.databaseNow,

        expiresAt:data.expiresAt
      });

    }catch{

      return deny(
        503,"SESSION_SERVICE_UNAVAILABLE"
      );

    }finally{

      clearTimeout(timer);
    }
  };
}

function projectOwnerDisplayIdentity(data) {

  const keys=[
    "ownerName",
    "businessName",
    "loginAt"
  ];

  const present=keys.filter(
    key=>Object.prototype.hasOwnProperty.call(data,key)
  );

  if(present.length===0){

    return {};
  }

  if(present.length!==keys.length){

    throw new Error("PARTIAL_OWNER_DISPLAY_IDENTITY");
  }

  function validName(value){

    return (
      typeof value==="string" &&
      value.length>0 &&
      value.length<=256 &&
      value===value.trim() &&
      !/[\u0000-\u001f\u007f]/.test(value)
    );
  }

  function validTime(value){

    if(
      typeof value!=="string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    ){
      return false;
    }

    const time=new Date(value);

    return (
      Number.isFinite(time.getTime()) &&
      time.toISOString()===value
    );
  }

  if(
    !validName(data.ownerName) ||
    !validName(data.businessName) ||
    !validTime(data.loginAt) ||
    !validTime(data.databaseNow) ||
    Date.parse(data.loginAt)>Date.parse(data.databaseNow)
  ){

    throw new Error("INVALID_OWNER_DISPLAY_IDENTITY");
  }

    const hasBranchName =
    Object.prototype.hasOwnProperty.call(
      data, "branchName"
    );

  const hasUsername =
    Object.prototype.hasOwnProperty.call(
      data, "username"
    );

  if (hasBranchName !== hasUsername) {
    throw Error("PARTIAL_OWNER_SETTINGS_IDENTITY");
  }

  if (
    hasBranchName &&
    (
      !validName(data.branchName) ||
      data.branchName.length > 80 ||
      typeof data.username !== "string" ||
      !/^[a-z0-9._]{3,64}$/.test(data.username)
    )
  ) {
    throw Error("INVALID_OWNER_SETTINGS_IDENTITY");
  }

  return {
    ...(hasBranchName
      ? {
          branchName:data.branchName,
          username:data.username
        }
      : {}),
    ownerName:data.ownerName,
    businessName:data.businessName,
    loginAt:data.loginAt
  };
}
