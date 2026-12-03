"use strict";

const {
  randomBytes,
  randomInt,
  randomUUID,
  createHmac,
  timingSafeEqual
}=require("node:crypto");

const OTP_VALIDITY_MS=600000;
const RESEND_COOLDOWN_MS=60000;
const MAX_ATTEMPTS=5;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEX64=/^[a-f0-9]{64}$/;

function createRecoveryOtpCore({secretHex}={}){

  if(
    typeof secretHex!=="string" ||
    !/^[a-f0-9]{64}$/i.test(secretHex)
  ){
    throw Error("RECOVERY_OTP_SECRET_REQUIRED");
  }

  const key=Buffer.from(secretHex,"hex");

  function digest(record,code){

    return createHmac("sha256",key)
      .update(JSON.stringify([
        "PAISARULE_OWNER_PASSWORD_RECOVERY_V1",
        record.challengeId,
        record.ownerId,
        record.email,
        record.salt,
        code
      ]))
      .digest("hex");
  }

  function validTime(value){

    return Number.isSafeInteger(value) &&
      value>=0 &&
      value<=Number.MAX_SAFE_INTEGER-OTP_VALIDITY_MS;
  }

  function create({ownerId,email,now}){

    if(
      typeof ownerId!=="string" ||
      !UUID.test(ownerId) ||
      typeof email!=="string" ||
      email.length>254 ||
      !/^[a-z0-9][a-z0-9._+-]*@gmail\.com$/.test(email) ||
      !validTime(now)
    ){
      throw Error("INVALID_RECOVERY_IDENTITY");
    }

    const code=String(
      randomInt(0,1000000)
    ).padStart(6,"0");

    const record={
      challengeId:randomUUID(),
      ownerId,
      email,
      salt:randomBytes(32).toString("hex"),
      issuedAt:now,
      expiresAt:now+OTP_VALIDITY_MS,
      resendAfter:now+RESEND_COOLDOWN_MS,
      attempts:0,
      consumed:false,
      revoked:false
    };

    record.codeDigest=digest(record,code);

    // Code is transient and for trusted mail delivery only.
    // Persist the record, never the plaintext OTP.

    return Object.freeze({
      code,
      record:Object.freeze(record)
    });
  }

  function validRecord(record){

    return Boolean(
      record &&
      typeof record.challengeId==="string" &&
      UUID.test(record.challengeId) &&
      typeof record.ownerId==="string" &&
      UUID.test(record.ownerId) &&
      typeof record.email==="string" &&
      record.email.length<=254 &&
      /^[a-z0-9][a-z0-9._+-]*@gmail\.com$/.test(record.email) &&
      typeof record.salt==="string" &&
      HEX64.test(record.salt) &&
      typeof record.codeDigest==="string" &&
      HEX64.test(record.codeDigest) &&
      validTime(record.issuedAt) &&
      record.expiresAt===record.issuedAt+OTP_VALIDITY_MS &&
      record.resendAfter===record.issuedAt+RESEND_COOLDOWN_MS &&
      Number.isInteger(record.attempts) &&
      record.attempts>=0 &&
      record.attempts<=MAX_ATTEMPTS &&
      typeof record.consumed==="boolean" &&
      typeof record.revoked==="boolean"
    );
  }

  function verify({record,code,now}){

    if(
      !validRecord(record) ||
      !validTime(now) ||
      now<record.issuedAt
    ){
      return {status:"INVALID",record};
    }

    if(record.revoked || record.consumed){
      return {status:"UNAVAILABLE",record};
    }

    if(now>=record.expiresAt){
      return {status:"EXPIRED",record};
    }

    if(record.attempts>=MAX_ATTEMPTS){
      return {status:"LOCKED",record};
    }

    const candidate=
      typeof code==="string" &&
      /^[0-9]{6}$/.test(code)
        ? code
        : "INVALID_CODE";

    const expected=Buffer.from(
      record.codeDigest,"hex"
    );

    const actual=Buffer.from(
      digest(record,candidate),"hex"
    );

    if(timingSafeEqual(expected,actual)){

      return {
        status:"VERIFIED",
        record:{
          ...record,
          consumed:true
        }
      };
    }

    const attempts=record.attempts+1;

    return {
      status:
        attempts>=MAX_ATTEMPTS
          ? "LOCKED"
          : "INCORRECT",
      record:{
        ...record,
        attempts
      }
    };
  }

  function canResend({record,now}){

    return Boolean(
      validRecord(record) &&
      validTime(now) &&
      now>=record.resendAfter &&
      now<record.expiresAt &&
      !record.consumed &&
      !record.revoked &&
      record.attempts<MAX_ATTEMPTS
    );
  }

  return Object.freeze({
    create,
    verify,
    canResend
  });
}

module.exports=Object.freeze({
  OTP_VALIDITY_MS,
  RESEND_COOLDOWN_MS,
  MAX_ATTEMPTS,
  createRecoveryOtpCore
});