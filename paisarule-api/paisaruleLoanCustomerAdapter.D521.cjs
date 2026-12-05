"use strict";

// PAISARULE D521 TASK H.
// Map the authoritative scoped database Customer profile.
// No renderer identity, local storage or USB fallback.

const CUSTOMER_ID=
    /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

function fail(code){

    const error=new Error(code);
    error.code=code;
    throw error;
}

function object(value){

    return value!==null &&
        typeof value==="object" &&
        !Array.isArray(value);
}

function resolveLoanCustomer(profile){

    if(!object(profile) ||
       !object(profile.identity) ||
       !object(profile.basic) ||
       !object(profile.internal)){

        fail("INVALID_LOAN_CUSTOMER_PROFILE");
    }

    const identity=profile.identity;
    const basic=profile.basic;

    if(typeof identity.customerId!=="string" ||
       !CUSTOMER_ID.test(identity.customerId)){

        fail("INVALID_LOAN_CUSTOMER_ID");
    }

    // Match active Customer eligibility.
    // Missing active/deleted authority fails closed.

    if(identity.isActive!==true ||
       identity.isDeleted!==false ||
       profile.internal.isArchived===true){

        fail("LOAN_CUSTOMER_UNAVAILABLE");
    }

    if(typeof basic.fullName!=="string" ||
       !basic.fullName.trim() ||
       basic.fullName.length>512){

        fail("INVALID_LOAN_CUSTOMER_NAME");
    }

    if(typeof basic.mobileNumber!=="string" ||
       !basic.mobileNumber.trim() ||
       basic.mobileNumber.length>64){

        fail("INVALID_LOAN_CUSTOMER_MOBILE");
    }

    return Object.freeze({

        customerId:identity.customerId,

        customerName:basic.fullName,

        phoneNumber:basic.mobileNumber
    });
}

module.exports=Object.freeze({

    resolveLoanCustomer
});