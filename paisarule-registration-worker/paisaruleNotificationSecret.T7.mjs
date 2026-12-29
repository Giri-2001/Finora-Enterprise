const HEX=/^[a-fA-F0-9]{64}$/;

const forbidden=[
    "PAISARULE_CUSTOMER_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET",
    "PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX",
    "PAISARULE_OWNER_AUTH_RATE_SECRET_HEX"
];

export function independentNotificationSecret(env){
    const secret=env?.PAISARULE_NOTIFICATION_GATEWAY_SECRET;

    if(typeof secret!=="string" || !HEX.test(secret)){
        return false;
    }

    const normalized=secret.toLowerCase();

    for(const name of forbidden){
        const other=env[name];

        if(
            typeof other==="string" &&
            other.toLowerCase()===normalized
        ){
            return false;
        }
    }

    return true;
}