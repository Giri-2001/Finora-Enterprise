
"use strict";

function validatePaymentDetails(input){

    if(
        !["cash","upi","bank","cheque"]
            .includes(input.paymentMethod)
    ){

        throw Error(
            "COLLECTION_PAYMENT_METHOD_INVALID"
        );
    }

    if(
        typeof input.paymentReference!=="string" ||
        input.paymentReference.length>200 ||
        /[\u0000-\u001F\u007F]/.test(
            input.paymentReference
        )
    ){

        throw Error(
            "COLLECTION_PAYMENT_REFERENCE_INVALID"
        );
    }

    if(
        typeof input.remarks!=="string" ||
        input.remarks.length>2000 ||
        /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(
            input.remarks
        )
    ){

        throw Error(
            "COLLECTION_REMARKS_INVALID"
        );
    }

    if(
        input.mode==="PRECLOSE" &&
        input.remarks.replace(/\s/g,"").length<10
    ){

        throw Error(
            "COLLECTION_PRECLOSE_REASON_REQUIRED"
        );
    }

    return {

        paymentMethod:input.paymentMethod,

        paymentReference:
            input.paymentReference.trim(),

        remarks:input.remarks.trim()
    };
}

module.exports=Object.freeze({
    validatePaymentDetails
});
