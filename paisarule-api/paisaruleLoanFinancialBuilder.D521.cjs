"use strict";

// PAISARULE D521 - TASK H
// Server-authoritative STANDARD Loan builder.
// Financial schedule uses the existing shared engine.

function fail(code){
    const error=new Error(code);
    error.code=code;
    throw error;
}

const STRING_FIELDS=[
    "loanAmount",
    "interest",
    "processingFee",
    "advanceDeduction",
    "penaltyType",
    "penaltyValue",
    "lateFee",
    "emiCalculation",
    "firstInstallmentDate",
    "repaymentType",
    "duration",
    "durationType",
    "guarantorName",
    "guarantorPhone",
    "guarantorOccupation",
    "guarantorAddress",
    "guarantorRelationship",
    "guarantorVerificationStatus",
    "guarantorIdentityVerification",
    "purpose",
    "remarks",
    "paymentMode",
    "transactionStatus",
    "disbursementSavedAt"
];

const ALLOWED_FIELDS=new Set([
    ...STRING_FIELDS,
    "schemaVersion",
    "customerId",
    "loanBusinessDate",
    "documents",
    "disbursementDraftStatus"
]);

function numeric(value,field,optional=false){

    if(typeof value!=="string"){
        fail("INVALID_NUMERIC_FIELD:"+field);
    }

    const text=value.trim().replace(/,/g,"");

    if(optional && text===""){
        return 0;
    }

    if(!/^\d+(?:\.\d+)?$/.test(text)){
        fail("INVALID_NUMERIC_FIELD:"+field);
    }

    const result=Number(text);

    if(!Number.isFinite(result) ||
       result<0 ||
       result>Number.MAX_SAFE_INTEGER){

        fail("INVALID_NUMERIC_FIELD:"+field);
    }

    return result;
}

function validDate(value){

    if(typeof value!=="string" ||
       !/^\d{4}-\d{2}-\d{2}$/.test(value)){
        return false;
    }

    const date=new Date(
        value+"T00:00:00.000Z"
    );

    return Number.isFinite(date.getTime()) &&
        date.toISOString().slice(0,10)===value;
}

function businessToday(now){

    const parts=new Intl.DateTimeFormat(
        "en-GB",{
            timeZone:"Asia/Kolkata",
            year:"numeric",
            month:"2-digit",
            day:"2-digit"
        }
    ).formatToParts(now);

    const get=type=>
        parts.find(p=>p.type===type)?.value;

    return get("year")+"-"+
        get("month")+"-"+get("day");
}

function dateParts(value){

    const text=value.trim();

    const short=/^(\d{2})-(\d{2})$/
        .exec(text);

    const iso=/^\d{4}-(\d{2})-(\d{2})/
        .exec(text);

    const day=short
        ? Number(short[1])
        : iso ? Number(iso[2]) : 0;

    const month=short
        ? Number(short[2])
        : iso ? Number(iso[1]) : 0;

    if(month<1 || month>12 || day<1){
        fail("INVALID_COLLECTION_DATE");
    }

    const max=new Date(
        Date.UTC(2000,month,0)
    ).getUTCDate();

    if(day>max){
        fail("INVALID_COLLECTION_DATE");
    }

    return {day,month};
}

function collectionDueDate(year,month,day){

    const max=new Date(
        Date.UTC(year,month+1,0)
    ).getUTCDate();

    return new Date(
        Date.UTC(year,month,Math.min(day,max))
    );
}

function applyCollectionDates(
    rows,input,loanDate,repaymentType
){

    if(!input.trim()){
        return rows;
    }

    const parts=dateParts(input);

    const year=loanDate.getUTCFullYear();

    const candidates=[
        year-1,year,year+1
    ].map(y=>collectionDueDate(
        y,parts.month-1,parts.day
    ));

    const first=candidates.reduce(
        (nearest,current)=>
            Math.abs(current-loanDate)<
            Math.abs(nearest-loanDate)
                ? current
                : nearest
    );

    return rows.map((row,index)=>{

        const y=first.getUTCFullYear();
        const m=first.getUTCMonth();

        const date=repaymentType==="YEARLY"
            ? collectionDueDate(
                y+index,m,parts.day
            )
            : collectionDueDate(
                y+Math.floor((m+index)/12),
                (m+index)%12,
                parts.day
            );

        return {
            ...row,
            dueDate:date.toISOString()
        };
    });
}

function createLoanFinancialBuilder({
    generateSchedule,
    resolveCustomer,
    now=()=>new Date()
}={}){

    if(typeof generateSchedule!=="function" ||
       typeof resolveCustomer!=="function" ||
       typeof now!=="function"){

        fail("FINANCIAL_BUILDER_DEPENDENCIES_REQUIRED");
    }

    return async function buildValidatedLoan({
        draft,
        customer
    }={}){

        if(!draft ||
           typeof draft!=="object" ||
           Array.isArray(draft) ||
           draft.schemaVersion!==1 ||
           Object.keys(draft).length!==
                ALLOWED_FIELDS.size ||
           Object.keys(draft).some(
                key=>!ALLOWED_FIELDS.has(key)
           )){

            fail("INVALID_FINANCIAL_DRAFT");
        }

        for(const key of STRING_FIELDS){

            if(typeof draft[key]!=="string"){
                fail("INVALID_DRAFT_FIELD:"+key);
            }
        }

        if(typeof draft.customerId!=="string" ||
           !/^PAISA-CUS-(?!000000$)\d{6}$/
                .test(draft.customerId)){

            fail("INVALID_CUSTOMER_ID");
        }

        if(!Array.isArray(draft.documents) ||
           draft.documents.length!==0){

            fail("PRIVATE_DOCUMENTS_NOT_CONNECTED");
        }

        if(draft.disbursementDraftStatus!=="Draft" ||
           draft.transactionStatus.trim()
                .toLowerCase()!=="completed"){

            fail("LOAN_TRANSACTION_NOT_COMPLETED");
        }

    // PAISARULE_SERVER_GUARANTOR_VERIFICATION
    if (
        draft.guarantorVerificationStatus
            !== "verified"
    ) {
        const error = new Error(
            "INVALID_FINANCIAL_DRAFT"
        );
        error.code =
            "INVALID_FINANCIAL_DRAFT";
        throw error;
    }



        const clock=now();

        if(!(clock instanceof Date) ||
           !Number.isFinite(clock.getTime())){

            fail("INVALID_SERVER_CLOCK");
        }

        if(!validDate(draft.loanBusinessDate) ||
           draft.loanBusinessDate<"2026-01-01" ||
           draft.loanBusinessDate>
                businessToday(clock)){

            fail("INVALID_LOAN_BUSINESS_DATE");
        }

        const principal=numeric(
            draft.loanAmount,"loanAmount"
        );

        const interest=numeric(
            draft.interest,"interest"
        );

        const processingFee=numeric(
            draft.processingFee,
            "processingFee",true
        );

        const advance=numeric(
            draft.advanceDeduction,
            "advanceDeduction",true
        );

        const lateFee=numeric(
            draft.lateFee,"lateFee",true
        );

        const penaltyValue=numeric(
            draft.penaltyValue,
            "penaltyValue",true
        );

        const duration=numeric(
            draft.duration,"duration"
        );

        if(!Number.isSafeInteger(principal) ||
           principal<=0 ||
           !Number.isSafeInteger(duration) ||
           duration<1 ||
           duration>999){

            fail("INVALID_LOAN_AMOUNT_OR_DURATION");
        }

        const mode=draft.emiCalculation;

        if(![
            "fixed",
            "reducing",
            "interestOnly"
        ].includes(mode)){

            fail("INVALID_EMI_MODE");
        }

        const unit=draft.durationType;

        if(!["months","years"].includes(unit)){
            fail("INVALID_DURATION_UNIT");
        }

        const repaymentType=
            unit==="months"
                ? "MONTHLY"
                : "YEARLY";

        if(draft.repaymentType!==repaymentType){
            fail("REPAYMENT_TYPE_MISMATCH");
        }

        if(mode==="reducing" && advance!==0){
            fail("REDUCING_ADVANCE_NOT_ALLOWED");
        }

        const netDisbursement=
            principal-processingFee-advance;

        if(!Number.isFinite(netDisbursement) ||
           netDisbursement<=0){

            fail("INVALID_NET_DISBURSEMENT");
        }

        const months=unit==="years"
            ? duration*12
            : duration;

        // Original Loan Studio formula.
        const flatInterest=Math.round(
            (principal*interest/100)*months
        );

        const flatPayable=Math.round(
            principal+flatInterest
        );

        if(!Number.isSafeInteger(flatInterest) ||
           !Number.isSafeInteger(flatPayable)){

            fail("FINANCIAL_OVERFLOW");
        }

        const loanDate=new Date(
            draft.loanBusinessDate+
            "T00:00:00.000Z"
        );

        const maturity=new Date(loanDate);

        if(unit==="months"){
            maturity.setUTCMonth(
                maturity.getUTCMonth()+duration
            );
        }else{
            maturity.setUTCFullYear(
                maturity.getUTCFullYear()+duration
            );
        }

        // Preserve the seven-argument contract
        // used by the existing Loan Studio.
        const base=generateSchedule(
            duration,
            new Date(loanDate),
            repaymentType.toLowerCase(),
            flatPayable,
            flatInterest,
            mode,
            advance
        );

        const schedule=applyCollectionDates(
            base,
            draft.firstInstallmentDate,
            loanDate,
            repaymentType
        );

        if(!Array.isArray(schedule) ||
           schedule.length!==duration){

            fail("INVALID_SCHEDULE_COUNT");
        }

        let outstanding=0;
        let scheduledInterest=0;
        let scheduledPrincipal=0;
        let previousDate=null;

        for(let i=0;i<schedule.length;i++){

            const row=schedule[i];

            if(row.installmentNumber!==i+1 ||
               row.status!=="Pending" ||
               row.paidAmount!==0 ||
               row.penaltyAmount!==0){

                fail("INVALID_INITIAL_EMI_STATE");
            }

            for(const key of [
                "installmentAmount",
                "principalAmount",
                "interestAmount",
                "outstandingBalance"
            ]){

                if(!Number.isSafeInteger(row[key]) ||
                   row[key]<0){

                    fail("INVALID_EMI_AMOUNT");
                }
            }

            if(row.principalAmount+
               row.interestAmount!==
               row.installmentAmount){

                fail("EMI_COMPONENT_MISMATCH");
            }

            const date=new Date(row.dueDate);

            if(!Number.isFinite(date.getTime()) ||
               date<loanDate ||
               (previousDate && date<=previousDate)){

                fail("INVALID_EMI_DUE_DATE");
            }

            previousDate=date;

            outstanding+=row.installmentAmount;
            scheduledInterest+=row.interestAmount;
            scheduledPrincipal+=row.principalAmount;
        }

        const effectiveAdvance=
            mode==="reducing"
                ? 0
                : Math.round(advance);

        const expectedInterest=
            mode==="reducing"
                ? scheduledInterest
                : flatInterest;

        if(![
            outstanding,
            scheduledInterest,
            scheduledPrincipal
        ].every(Number.isSafeInteger) ||
           scheduledInterest!==expectedInterest ||
           scheduledPrincipal!==
                principal-effectiveAdvance ||
           outstanding!==
                principal+expectedInterest-
                effectiveAdvance){

            fail("FINANCIAL_RECONCILIATION_FAILED");
        }

        if(!Number.isSafeInteger(advance)){
            fail("FRACTIONAL_ADVANCE_REVIEW_REQUIRED");
        }

        if(![
            "cash","cheque","bank","upi"
        ].includes(draft.paymentMode)){

            fail("INVALID_PAYMENT_MODE");
        }

        // Resolve Customer identity from the trusted
        // server profile, never from renderer input.
        const identity=await resolveCustomer(customer);

        if(!identity ||
           identity.customerId!==draft.customerId ||
           typeof identity.customerName!=="string" ||
           !identity.customerName.trim() ||
           typeof identity.phoneNumber!=="string"){

            fail("CUSTOMER_PROFILE_MAPPING_INVALID");
        }

        return {

            title:repaymentType==="MONTHLY"
                ? "Monthly Loan"
                : "Yearly Loan",

            amount:principal,
            outstanding,
            interest,
            interestType:mode,
            processingFee,
            lateFee,

            loanDate:loanDate.toISOString(),
            dueDate:maturity.toISOString(),

            guarantor:draft.guarantorName,

            customerId:identity.customerId,
            customerName:identity.customerName,
            phoneNumber:identity.phoneNumber,

            loanType:repaymentType,
            repaymentType,

            duration,
            durationType:unit,

            advanceDeduction:advance,
            netDisbursement,

            purpose:draft.purpose,
            remarks:draft.remarks,

            penaltyType:draft.penaltyType,
            penaltyValue,

            status:"ACTIVE",
            schedule,

            paymentMode:draft.paymentMode,

            entryMode:"STANDARD",
            isGoldLoan:false,

            documents:[],
            documentCount:0,
            documentsCustomerId:identity.customerId,
            documentsLinkedAt:clock.toISOString(),

            guarantorName:draft.guarantorName,
            guarantorPhone:draft.guarantorPhone,
            guarantorOccupation:
                draft.guarantorOccupation,
            guarantorAddress:
                draft.guarantorAddress,
            guarantorRelationship:
                draft.guarantorRelationship,
            guarantorVerificationStatus:
                draft.guarantorVerificationStatus,
            guarantorIdentityVerification:
                draft.guarantorIdentityVerification
        };
    };
}

module.exports=Object.freeze({
    createLoanFinancialBuilder
});