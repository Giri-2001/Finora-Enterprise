"use strict";

const {
  verifyWebhook,
  createDeliveryService
}=require("./paisaruleNotificationDeliveryEvidence.T7.cjs");

const PATH="/webhooks/resend/customer-notifications";

const LOGIN="paisarule_notification_delivery_login";
const ROLE="paisarule_notification_delivery";

const MAX_BODY=1048576;

const SUBJECTS=new Set([
  "Paisarule | Membership Welcome",
  "Paisarule | Loan Disbursement",
  "Paisarule | Collection Receipt",
  "Paisarule | Upcoming Payment Reminder",
  "Paisarule | Overdue Payment Reminder"
]);

function createDeliveryLifecycle({
  env=process.env,
  createPool,
  log=()=>{}
}={}){

  if(typeof createPool!=="function"){
    throw Error("DELIVERY_POOL_FACTORY_REQUIRED");
  }

  let pool=null;
  let poolUrl=null;
  let timer=null;
  let running=false;
  let stopped=false;
  let stopPromise=null;

  function configuration(){

    if(stopped ||
       env.PAISARULE_NOTIFICATION_DELIVERY_RELEASE_APPROVED!=="1" ||
       env.PAISARULE_NOTIFICATION_DELIVERY_ENABLED!=="1"){
      return null;
    }

    try{

      const raw=env.PAISARULE_NOTIFICATION_DELIVERY_DATABASE_URL;
      const secret=env.PAISARULE_NOTIFICATION_DELIVERY_WEBHOOK_SECRET;
      const url=new URL(raw);

      if(!["postgres:","postgresql:"].includes(url.protocol) ||
         decodeURIComponent(url.username)!==LOGIN ||
         !url.password ||
         !url.hostname.endsWith(".railway.internal") ||
         url.pathname!=="/railway" ||
         typeof secret!=="string" ||
         !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret) ||
         Buffer.from(secret.slice(6),"base64").length<24){
        return null;
      }

      for(const key of url.searchParams.keys()){
        if(["user","password","host","port","dbname","database"]
            .includes(key.toLowerCase())){
          return null;
        }
      }

      for(const name of [
        "PAISARULE_NOTIFICATION_REMINDER_DATABASE_URL",
        "PAISARULE_NOTIFICATION_DISPATCH_DATABASE_URL"
      ]){

        if(!env[name]) return null;

        const other=new URL(env[name]);

        if(other.hostname!==url.hostname ||
           other.port!==url.port ||
           other.pathname!==url.pathname ||
           decodeURIComponent(other.password)===
             decodeURIComponent(url.password)){
          return null;
        }
      }

      return {raw,secret};

    }catch{
      return null;
    }
  }

  async function withTransaction(work){

    const config=configuration();

    if(!config){
      throw Error("DELIVERY_RELEASE_DENIED");
    }

    if(!pool){

      pool=createPool({
        connectionString:config.raw,
        max:2,
        connectionTimeoutMillis:5000,
        idleTimeoutMillis:10000,
        statement_timeout:8000,
        query_timeout:12000
      });

      poolUrl=config.raw;

      if(typeof pool.on==="function"){
        pool.on("error",()=>{
          log("DELIVERY_IDLE_CONNECTION_ERROR");
        });
      }
    }

    if(poolUrl!==config.raw){
      throw Error("DELIVERY_DATABASE_CHANGE_DENIED");
    }

    const client=await pool.connect();
    let discard=false;

    try{

      await client.query("BEGIN");

      await client.query(
        "SET LOCAL statement_timeout='8s'"
      );

      await client.query(
        "SET LOCAL lock_timeout='3s'"
      );

      const identity=await client.query(`
        SELECT session_user AS login,
               current_user AS role,
               current_database() AS database,
               rolsuper,rolbypassrls,
               pg_has_role(
                 current_user,
                 'paisarule_notification_delivery',
                 'MEMBER'
               ) AS member,
               pg_has_role(
                 current_user,
                 'paisarule_notification_delivery',
                 'USAGE'
               ) AS inherited
        FROM pg_roles
        WHERE rolname=current_user
      `);

      const row=identity.rows[0];

      if(identity.rowCount!==1 ||
         row.login!==LOGIN ||
         row.role!==LOGIN ||
         row.database!=="railway" ||
         row.rolsuper!==false ||
         row.rolbypassrls!==false ||
         row.member!==true ||
         row.inherited!==false){
        throw Error("DELIVERY_LOGIN_AUTHORITY_DENIED");
      }

      await client.query(
        "SET LOCAL ROLE paisarule_notification_delivery"
      );

      const outcome=await work(client);

      await client.query("COMMIT");

      return outcome;

    }catch(error){

      try{
        await client.query("ROLLBACK");
      }catch{
        discard=true;
      }

      throw error;

    }finally{
      client.release(discard);
    }
  }

  function readRaw(req){

    return new Promise((resolve,reject)=>{

      let size=0;
      let finished=false;
      const chunks=[];

      const deadline=setTimeout(()=>{
        finish(Error("BODY_TIMEOUT"));
      },10000);

      function clean(){
        clearTimeout(deadline);
        req.removeListener("data",onData);
        req.removeListener("end",onEnd);
        req.removeListener("aborted",onAborted);
        req.removeListener("error",onError);
      }

      function finish(error,value){

        if(finished) return;
        finished=true;

        clean();

        if(error){
          req.pause();
          reject(error);
        }else{
          resolve(value);
        }
      }

      function onData(chunk){

        size+=chunk.length;

        if(size>MAX_BODY){
          finish(Error("BODY_TOO_LARGE"));
          return;
        }

        chunks.push(Buffer.from(chunk));
      }

      function onEnd(){
        finish(null,Buffer.concat(chunks,size));
      }

      function onAborted(){
        finish(Error("BODY_ABORTED"));
      }

      function onError(){
        finish(Error("BODY_READ_FAILED"));
      }

      req.on("data",onData);
      req.once("end",onEnd);
      req.once("aborted",onAborted);
      req.once("error",onError);
    });
  }

  function reply(res,status,code){

    if(res.destroyed || res.writableEnded) return;

    res.statusCode=status;

    res.setHeader(
      "Content-Type","application/json; charset=utf-8"
    );

    res.setHeader("Cache-Control","no-store");

    res.setHeader(
      "X-Content-Type-Options","nosniff"
    );

    if(status>=400){
      res.setHeader("Connection","close");
    }

    res.end(JSON.stringify({
      success:status===200,
      status:code
    }));
  }

  async function handle(req,res){

    const path=String(req.url||"").split("?")[0];

    if(path!==PATH) return false;

    if(req.url!==PATH || req.method!=="POST"){
      res.setHeader("Allow","POST");
      reply(res,405,"METHOD_NOT_ALLOWED");
      return true;
    }

    const config=configuration();

    if(!config){
      reply(res,503,"DELIVERY_UNAVAILABLE");
      return true;
    }

    const type=String(req.headers["content-type"]||"");

    if(!/^application\/json(?:\s*;|$)/i.test(type)){
      reply(res,415,"INVALID_CONTENT_TYPE");
      return true;
    }

    const encoding=String(
      req.headers["content-encoding"]||"identity"
    ).toLowerCase();

    if(encoding!=="identity"){
      reply(res,415,"INVALID_CONTENT_ENCODING");
      return true;
    }

    const signatures=[
      "svix-id",
      "svix-timestamp",
      "svix-signature"
    ];

    for(const name of signatures){

      let count=0;

      for(let i=0;i<req.rawHeaders.length;i+=2){
        if(req.rawHeaders[i].toLowerCase()===name){
          count++;
        }
      }

      if(count!==1){
        reply(res,401,"WEBHOOK_AUTHORIZATION_DENIED");
        return true;
      }
    }

    if(Number(req.headers["content-length"]||0)>MAX_BODY){
      reply(res,413,"BODY_TOO_LARGE");
      return true;
    }

    let raw;

    try{
      raw=await readRaw(req);
    }catch(error){

      reply(
        res,
        error.message==="BODY_TOO_LARGE"?413:400,
        "WEBHOOK_BODY_DENIED"
      );

      return true;
    }

    let verified;
    let payload;

    try{

      verified=verifyWebhook(
        raw,req.headers,config.secret
      );

      payload=JSON.parse(raw.toString("utf8"));

    }catch{
      reply(res,401,"WEBHOOK_AUTHORIZATION_DENIED");
      return true;
    }

    if(verified.status==="IGNORED_EVENT"){
      reply(res,200,"IGNORED_EVENT");
      return true;
    }

    // Ignore unrelated account emails, including login OTPs.
    // Only the five approved customer notification subjects
    // enter the original provider evidence processor.

    const sender=String(
      payload.data?.from||""
    ).trim().toLowerCase();

    const approvedSender=
      sender==="noreply@paisarule.com" ||
      sender==="paisarule <noreply@paisarule.com>";

    if(!approvedSender ||
       !SUBJECTS.has(payload.data?.subject)){
      reply(res,200,"IGNORED_UNRELATED_EMAIL");
      return true;
    }

    try{

      const service=createDeliveryService({
        secret:config.secret,
        withTransaction
      });

      await service.receive(raw,req.headers);

      reply(res,200,"EVIDENCE_ACCEPTED");

    }catch{
      log("DELIVERY_EVIDENCE_PROCESSING_FAILED");
      reply(res,503,"EVIDENCE_RETRY_REQUIRED");
    }

    return true;
  }

  async function reconcile(){

    const config=configuration();

    if(running || !config) return;

    running=true;

    try{

      const service=createDeliveryService({
        secret:config.secret,
        withTransaction
      });

      await service.reconcilePending(50);

    }catch{
      log("DELIVERY_RECONCILIATION_FAILED");
    }finally{
      running=false;
    }
  }

  function start(){

    if(timer || !configuration()) return false;

    timer=setInterval(()=>{
      void reconcile();
    },5000);

    timer.unref();

    void reconcile();

    log("DELIVERY_WEBHOOK_RUNTIME_STARTED");

    return true;
  }

  function stop(){

    if(stopPromise) return stopPromise;

    stopped=true;

    if(timer){
      clearInterval(timer);
      timer=null;
    }

    stopPromise=(async()=>{
      if(pool){
        await pool.end();
      }
    })();

    return stopPromise;
  }

  return Object.freeze({
    handle,
    start,
    stop,
    reconcile
  });
}

module.exports=Object.freeze({
  PATH,
  createDeliveryLifecycle
});