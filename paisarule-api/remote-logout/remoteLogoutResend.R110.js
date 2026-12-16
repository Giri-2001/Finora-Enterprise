"use strict";

const {

    createRegistrationOtpResendTransport

}=require("../registrationOtpResendTransport.js");

const {

    createRemoteLogoutMail

}=require("../paisaruleRemoteLogoutMail.R74.js");

function createRemoteLogoutResend({

    apiKey,

    fetchImpl=globalThis.fetch,

    timeoutMs=8000

}={}){

    const transport=

        createRegistrationOtpResendTransport({

            apiKey,

            fetchImpl,

            timeoutMs
        });

    const mail=createRemoteLogoutMail({

        transport
    });

    async function sendOtp(message){

        try{

            const result=

                await mail.sendOtp(message);

            return Object.freeze({

                accepted:
                    result?.accepted===true
            });

        }catch{

            return Object.freeze({

                accepted:false
            });
        }
    }

    return Object.freeze({

        sendOtp
    });
}

module.exports=Object.freeze({

    createRemoteLogoutResend
});