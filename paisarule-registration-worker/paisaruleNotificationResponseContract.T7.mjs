const invalid = () => {
    throw Error("NOTIFICATION_RESPONSE_DENIED");
};

const plain = value =>
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype;

function exact(value, fields) {
    if (!plain(value)) invalid();

    const keys = Reflect.ownKeys(value);

    if (
        keys.length !== fields.length ||
        !keys.every(key =>
            typeof key === "string" &&
            fields.includes(key)
        )
    ) invalid();

    for (const key of fields) {
        const d = Object.getOwnPropertyDescriptor(value,key);

        if (!d || !Object.hasOwn(d,"value") ||
            !d.enumerable) invalid();
    }

    return value;
}

const text = (v,max=500) =>
    typeof v === "string" && v.length <= max;

const nullable = (v,check) =>
    v === null || check(v);

const bool = v => typeof v === "boolean";

const count = v =>
    typeof v === "string" &&
    /^(0|[1-9]\d{0,18})$/.test(v) &&
    BigInt(v) <= 9223372036854775807n;

const integer = v =>
    Number.isSafeInteger(v) && v >= 0;

const customerId = v =>
    typeof v === "string" &&
    /^PAISA-CUS-(?!000000$)\d{6}$/.test(v);

const date = v =>
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0,10) === v;

const timestamp = v =>
    typeof v === "string" &&
    v.length <= 40 &&
    /^\d{4}-\d{2}-\d{2}T/.test(v) &&
    Number.isFinite(Date.parse(v));

const notificationId = v =>
    count(v) && v !== "0";

const rowFields = [
    "notificationId",
    "customerId",
    "notificationType",
    "sourceReference",
    "loanNumber",
    "disbursedAmountPaise",
    "businessDate",
    "amountPaise",
    "recipientEmail",
    "status",
    "sentAt",
    "deliveredAt",
    "failedAt",
    "scheduledAt",
    "createdAt",
    "failureCode",
    "failureReason",
    "historyTime",
    "historyDate",
    "unread"
];

const listFields = [
    "today","keepFrom","selectedDate",
    "unreadCount","totalCount","sentCount",
    "failedCount","deliveredCount","rows"
];

const preferenceFields = [
    "customerId","registeredEmail","enabled",
    "eligibleToEnable","verificationRequired",
    "verificationReason","emailVerifiedAt",
    "consentAt","firstEnabledAt","lastEnabledAt",
    "lastDisabledAt","revision"
];

const toggleFields = [
    "changed","enabled","revision",
    "firstEnabledAt","lastEnabledAt","lastDisabledAt"
];

const errors = Object.freeze({
    400:[
        "INVALID_NOTIFICATION_INPUT",
        "INVALID_REQUEST",
        "INVALID_BODY",
        "BODY_LENGTH_MISMATCH"
    ],
    401:[
        "NOTIFICATION_GATEWAY_DENIED",
        "NOTIFICATION_SESSION_INVALID",
        "SESSION_REQUIRED",
        "SESSION_INVALID"
    ],
    403:["REQUEST_NOT_AUTHORIZED"],
    404:["ROUTE_NOT_FOUND"],
    409:[
        "CONSENT_REQUIRED",
        "LATEST_EMAIL_VERIFICATION_REQUIRED",
        "CUSTOMER_EMAIL_MISSING"
    ],
    413:[
        "INVALID_BODY_SIZE",
        "BODY_LIMIT_EXCEEDED","NOTIFICATION_BODY_TOO_LARGE"
    ],
    503:[
        "NOTIFICATION_UNAVAILABLE",
        "NOTIFICATION_DISABLED",
        "RECONCILIATION_REQUIRED"
    ]
});

function validateRow(row) {
    exact(row,rowFields);

    if (
        !notificationId(row.notificationId) ||
        !customerId(row.customerId) ||
        !text(row.notificationType,100) ||
        !text(row.sourceReference,512) ||
        !nullable(row.loanNumber,v=>text(v,128)) ||
        !nullable(row.disbursedAmountPaise,count) ||
        !(
            date(row.businessDate) ||
            (
                row.notificationType === "MEMBERSHIP_WELCOME" &&
                row.businessDate === null
            )
        ) ||
        !nullable(row.amountPaise,count) ||
        !nullable(row.recipientEmail,v=>text(v,320)) ||
        !text(row.status,100) ||
        !nullable(row.failureCode,v=>text(v,128)) ||
        !nullable(row.failureReason,v=>text(v,500)) ||
        !timestamp(row.createdAt) ||
        !timestamp(row.historyTime) ||
        !date(row.historyDate) ||
        !bool(row.unread)
    ) invalid();

    for (const key of [
        "sentAt","deliveredAt","failedAt","scheduledAt"
    ]) {
        if (!nullable(row[key],timestamp)) invalid();
    }
}

function validateList(data,request) {
    exact(data,listFields);

    for (const key of ["today","keepFrom","selectedDate"]) {
        if (!date(data[key])) invalid();
    }

    for (const key of [
        "unreadCount","totalCount","sentCount",
        "failedCount","deliveredCount"
    ]) {
        if (!count(data[key])) invalid();
    }

    const limit = request.limit ?? 40;

    if (
        !Number.isSafeInteger(limit) ||
        limit < 1 || limit > 100 ||
        !Array.isArray(data.rows) ||
        data.rows.length > limit ||
        BigInt(data.rows.length) > BigInt(data.totalCount)
    ) invalid();

    if (
        data.selectedDate !==
        (request.date ?? data.today)
    ) invalid();

    const seen = new Set();

    const rows=data.rows;

    if(Object.getPrototypeOf(rows)!==Array.prototype) invalid();

    if(Reflect.ownKeys(rows).length!==rows.length+1) invalid();

    for(let index=0;index<rows.length;index++){
        const descriptor=Object.getOwnPropertyDescriptor(
            rows,String(index)
        );

        if(
            !descriptor ||
            !Object.hasOwn(descriptor,"value") ||
            !descriptor.enumerable
        ) invalid();

        const row=descriptor.value;
        validateRow(row);

        if (
            seen.has(row.notificationId) ||
            row.historyDate !== data.selectedDate
        ) invalid();

        seen.add(row.notificationId);
    }
}

function validatePreference(data,request) {
    exact(data,preferenceFields);

    if (
        !customerId(data.customerId) ||
        data.customerId !== request.customerId ||
        !nullable(data.registeredEmail,v=>text(v,320)) ||
        !bool(data.enabled) ||
        !bool(data.eligibleToEnable) ||
        !bool(data.verificationRequired) ||
        data.eligibleToEnable === data.verificationRequired ||
        !nullable(data.verificationReason,v=>text(v,128)) ||
        !count(data.revision)
    ) invalid();

    for (const key of [
        "emailVerifiedAt","consentAt","firstEnabledAt",
        "lastEnabledAt","lastDisabledAt"
    ]) {
        if (!nullable(data[key],timestamp)) invalid();
    }
}

function validateToggle(data,request) {
    exact(data,toggleFields);

    if (
        !bool(data.changed) ||
        !bool(data.enabled) ||
        data.enabled !== request.enabled ||
        !count(data.revision)
    ) invalid();

    for (const key of [
        "firstEnabledAt","lastEnabledAt","lastDisabledAt"
    ]) {
        if (!nullable(data[key],timestamp)) invalid();
    }
}

function validateOtpResponse(data,request) {
    if (!plain(data)) invalid();

    if (request.action==="otpIssue") {

        exact(request,[
            "action","customerId","consentConfirmed"
        ]);

        if (
            !customerId(request.customerId) ||
            !bool(request.consentConfirmed)
        ) invalid();

        if (data.status==="DELIVERY_ACCEPTED") {

            exact(data,[
                "status","challengeId","expiresAt"
            ]);

            if (
                typeof data.challengeId!=="string" ||
                !/^[a-f0-9]{32}$/.test(data.challengeId) ||
                !integer(data.expiresAt) ||
                data.expiresAt===0
            ) invalid();

            return;
        }

        if ([
            "RESEND_COOLDOWN","RATE_LIMITED"
        ].includes(data.status)) {

            exact(data,["status","retryAfterMs"]);

            if (
                !integer(data.retryAfterMs) ||
                data.retryAfterMs<1 ||
                data.retryAfterMs>3600000
            ) invalid();

            return;
        }

        exact(data,["status"]);

        if (![
            "ALREADY_VERIFIED",
            "CUSTOMER_EMAIL_MISSING",
            "CONSENT_CONFIRMATION_REQUIRED",
            "DELIVERY_INACTIVE",
            "STALE_CHALLENGE"
        ].includes(data.status)) invalid();

        return;
    }

    exact(request,[
        "action","customerId","challengeId","code"
    ]);

    if (
        !customerId(request.customerId) ||
        typeof request.challengeId!=="string" ||
        !/^[a-f0-9]{32}$/.test(request.challengeId) ||
        typeof request.code!=="string" ||
        !/^\d{6}$/.test(request.code)
    ) invalid();

    if (data.status==="VERIFIED") {

        exact(data,[
            "status","customerId","enabled"
        ]);

        if (
            data.customerId!==request.customerId ||
            data.enabled!==false
        ) invalid();

        return;
    }

    exact(data,["status"]);

    if (![
        "OTP_NOT_FOUND",
        "OTP_NOT_ACTIVE",
        "OTP_EXPIRED",
        "OTP_INCORRECT",
        "RATE_LIMITED",
        "EMAIL_CHANGED",
        "STALE_CHALLENGE",
        "CUSTOMER_EMAIL_MISSING"
    ].includes(data.status)) invalid();
}

function validateNotificationResponseCore(
    request,status,response
) {
    if (!plain(request) ||
        ![
            "list","markRead","markAllRead",
            "preference","toggle","otpIssue","otpVerify"
        ].includes(request.action)
    ) invalid();

    if (status !== 200) {
        exact(response,["success","error"]);

        if (
            response.success !== false ||
            typeof response.error !== "string" ||
            !Object.hasOwn(errors,status) ||
            !errors[status].includes(response.error)
        ) invalid();

        return response;
    }

    exact(response,["success","data"]);

    if (response.success !== true) invalid();

    const data = response.data;

    switch (request.action) {
        case "list":
            validateList(data,request);
            break;

        case "markRead":
            exact(data,["status"]);

            if (!["READ","NOT_FOUND"].includes(data.status))
                invalid();

            break;

        case "markAllRead":
            exact(data,["status","markedCount"]);

            if (data.status !== "READ" ||
                !integer(data.markedCount)) invalid();

            break;

        case "preference":
            validatePreference(data,request);
            break;

        case "toggle":
            validateToggle(data,request);
            break;

        case "otpIssue":
        case "otpVerify":
            validateOtpResponse(data,request);
            break;

        default:
            invalid();
    }

    return response;
}

export function validateNotificationResponse(request,status,response){
    if(!plain(request)) invalid();

    for(const key of Reflect.ownKeys(request)){
        const descriptor=Object.getOwnPropertyDescriptor(request,key);

        if(
            typeof key!=="string" ||
            !descriptor ||
            !Object.hasOwn(descriptor,"value") ||
            !descriptor.enumerable
        ) invalid();
    }

    const action=Object.getOwnPropertyDescriptor(request,"action");

    if(!action || !Object.hasOwn(action,"value")) invalid();

    if(action.value==="toggle" && status===200){
        exact(response,["success","data"]);

        if(response.success!==true) invalid();

        const data=response.data;

        if(!plain(data)) invalid();

        const changed=Object.getOwnPropertyDescriptor(data,"changed");

        if(
            !changed ||
            !Object.hasOwn(changed,"value") ||
            !changed.enumerable
        ) invalid();

        if(changed.value===false){
            exact(data,[
                "changed",
                "enabled",
                "revision",
                "lastEnabledAt",
                "lastDisabledAt"
            ]);

            validateNotificationResponseCore(
                request,
                status,
                {
                    success:true,
                    data:{
                        ...data,
                        firstEnabledAt:null
                    }
                }
            );

            return response;
        }
    }

    return validateNotificationResponseCore(
        request,status,response
    );
}
