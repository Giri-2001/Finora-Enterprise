(function () {

    "use strict";

    if (
        location.origin !== "https://localhost" ||
        window.top !== window ||
        window.isSecureContext !== true
    ) {
        return;
    }

    const native = window.PaisaruleAndroidNative;

    if (
        !native ||
        typeof native.postMessage !== "function"
    ) {
        return;
    }

    const MAX_QUEUE = 12;
    const TIMEOUT = 45000;

    // PAISARULE R199S11B
    const SETTINGS_TIMEOUT = 120000;
    const SETTINGS_SMALL_LIMIT = 36 * 1024;
    const SETTINGS_PHOTO_LIMIT =
        22 * 1024 * 1024 + 4096;

    const SETTINGS_PHOTO_RESPONSE =
        24 * 1024 * 1024 + 4096;

    const settingsOperation = operation =>
        operation === "settings.read" ||
        operation === "settings.save";

    const loanOperations = Object.freeze([
        "notification-customer",
        "commit",
        "confirmations",
        "create",
        "details",
        "document-download",
        "document-preview",
        "document-recovery",
        "document-remove",
        "collection-list",
            "collection-quote",
            "collection-save",
            "collection-recover",
            "document-upload",
        "get",
        "history",
        "list",
        "portfolio",
        "recover",
        "reject",
        "rejected",
        "save"
    ]);

    function loanRequestLimit(operation) {

        if (operation === "notification-customer")
            return 8192;

        if (operation === "collection-list" ||
            operation === "collection-quote" ||
            operation === "collection-save" ||
            operation === "collection-recover")
            return 32768;


        if (operation === "document-upload")
            return 11206656;

        if (operation === "create")
            return 2101248;

        if (operation === "save")
            return 2101248;

        if (operation === "reject")
            return 8192;

        return 1024;
    }

    const boundOperation = operation =>
        operation === "loan.request"
            ? true
            : settingsOperation(operation)
                || operation === "customer.read"
                || operation === "customer.photo"
                || operation === "customer.write";

    const settingsSection = section =>
        [
            "BUSINESS","BRANCH","OWNER","NUMBERING",
            "GOLD_STORAGE","GOLD_CUSTODY"
        ].includes(section);

    const photoSection = section =>
        section === "BRANCH" ||
        section === "OWNER";

    let active = null;
    const activePhotos = new Map();
    const MAX_ACTIVE_PHOTOS = 3;

    function activeItems() {
        return [
            ...(active ? [active] : []),
            ...activePhotos.values()
        ];
    }

    function isActive(item) {
        return active === item ||
            activePhotos.get(item.id) === item;
    }
    let suspended = false;
    let poisoned = false;

    let reloadOnResume = false;
    let reloadRequested = false;

    const revokedBindings = new Set();

    const queue = [];
    const listeners = new Set();

    function failure(status) {

        return {
            success: false,
            status
        };
    }

    function accountFailure(status, code = 503) {

        return {
            code,
            data: failure(status)
        };
    }

    function randomId() {

        const bytes = new Uint8Array(16);

        crypto.getRandomValues(bytes);

        return Array.from(
            bytes,
            value => value.toString(16).padStart(2,"0")
        ).join("");
    }

    function finish(result, item = active) {

        if (!item || !isActive(item)) return;

        if (active === item) {
            active = null;
        } else {
            activePhotos.delete(item.id);
        }

        clearTimeout(item.timer);

        item.resolve(result);

        pump();
    }

    function finishAll(result) {
        for (const item of activeItems()) {
            finish(result,item);
        }
    }
    function rejectQueue(status) {

        while (queue.length) {

            const item = queue.shift();

            item.input = null;

            item.resolve(failure(status));
        }
    }

    function revokeSettingsBinding(binding) {

        // Remember revoked bindings only for this
        // renderer lifetime. Fail closed at capacity.

        if (
            !revokedBindings.has(binding) &&
            revokedBindings.size >= 128
        ) {
            poisoned = true;
            rejectQueue("NATIVE_CONTEXT_UNAVAILABLE");

            for (const item of activeItems()) {
                item.invalidated = true;
            }

            return;
        }

        revokedBindings.add(binding);

        // Keep the native in-flight slot occupied
        // until its response or timeout arrives.

        const revokedPhotos = [];

        for (const item of activeItems()) {
            if (
                boundOperation(item.operation) &&
                item.binding === binding
            ) {
                item.invalidated = true;

                if (
                    item.operation === "customer.photo" &&
                    activePhotos.get(item.id) === item
                ) {
                    revokedPhotos.push(item);
                }
            }
        }

        for (const item of revokedPhotos) {
            activePhotos.delete(item.id);
            clearTimeout(item.timer);
            item.resolve(failure("SESSION_INVALID"));
        }

        // Reject only requests belonging to
        // the revoked Settings session.

        for (let i = queue.length - 1; i >= 0; i--) {

            const item = queue[i];

            if (
                boundOperation(item.operation) &&
                item.binding === binding
            ) {
                queue.splice(i,1);

                item.input = null;

                item.resolve(
                    failure("SESSION_INVALID")
                );
            }
        }
    }

    function isLogoutOperation(operation) {
        return operation === "auth.logout" ||
            operation === "reception.logout";
    }

    function invalidatePhotosForLogout() {

        for (const item of activePhotos.values()) {
            item.invalidated = true;
            clearTimeout(item.timer);
            item.resolve(failure("SESSION_INVALID"));
        }

        activePhotos.clear();

        for (let i = queue.length - 1; i >= 0; i--) {
            const item = queue[i];

            if (item.operation === "customer.photo") {
                queue.splice(i,1);
                item.invalidated = true;
                item.input = null;
                item.resolve(failure("SESSION_INVALID"));
            }
        }
    }

    function pump() {

        if (suspended || poisoned || active ||
            !queue.length) return;

        const logoutIndex = queue.findIndex(
            item => isLogoutOperation(item.operation)
        );

        if (logoutIndex >= 0) {

            active = queue.splice(logoutIndex,1)[0];

            invalidatePhotosForLogout();

            // Reject previously queued work rather than
            // replay it against a changing Owner session.
            rejectQueue("SESSION_INVALID");

            dispatch(active);
            return;
        }

        // F8-G3-B3: defer queued photo reads for an
        // authenticated portfolio read of the same binding.
        // Never overtake another non-photo operation.
        {
            const firstNonPhoto = queue.findIndex(
                item => item.operation !== "customer.photo"
            );

            if (firstNonPhoto > 0) {
                const portfolio = queue[firstNonPhoto];

                if (
                    portfolio.operation === "loan.request" &&
                    portfolio.input &&
                    portfolio.input.operation === "portfolio" &&
                    /^[a-f0-9]{64}$/.test(portfolio.binding) &&
                    !revokedBindings.has(portfolio.binding) &&
                    queue.slice(0, firstNonPhoto).every(
                        item =>
                            item.operation === "customer.photo" &&
                            item.binding === portfolio.binding &&
                            !item.invalidated
                    )
                ) {
                    queue.splice(firstNonPhoto, 1);
                    queue.unshift(portfolio);
                }
            }
        }

        const next = queue[0];

        if (next.operation === "customer.photo") {

            if (activePhotos.size >= MAX_ACTIVE_PHOTOS)
                return;

            const item = queue.shift();

            activePhotos.set(item.id,item);

            dispatch(item);

            pump();

            return;
        }

        if (activePhotos.size > 0) return;

        active = queue.shift();

        dispatch(active);
    }

    function dispatch(item) {

        item.timer = setTimeout(() => {

            if (!isActive(item)) return;

            // A timed-out native mutation might
            // still complete. Never retry it blindly.

            poisoned = true;

            rejectQueue("NATIVE_CONTEXT_UNAVAILABLE");

            finish(
                failure("NATIVE_REQUEST_TIMEOUT"),item
            );

        }, item.operation === "loan.request"
            ? 210000
            : item.operation === "customer.write"
            ? 210000
            : (settingsOperation(item.operation) || item.operation === "customer.photo")
                ? SETTINGS_TIMEOUT
                : TIMEOUT);

        try {

            const writeMessageLimit =
                item.operation === "loan.request"
                    ? loanRequestLimit(item.input.operation) * 2 + 4096
                    :
                item.operation === "customer.write"
                    ? item.input.operation === "media/part"
                        ? Math.ceil(5242880/3)*4+8192
                        : 8192
                    : null;

            const message = JSON.stringify({
                id: item.id,
                operation: item.operation,
                input: item.input
            });

            item.input = null;

            if (settingsOperation(item.operation)) {

                const limit =
                    item.operation === "settings.save"
                        ? (
                            photoSection(item.section)
                                ? SETTINGS_PHOTO_LIMIT
                                : SETTINGS_SMALL_LIMIT
                        )
                        : 8192;

                if (
                    new TextEncoder().encode(message).length
                        > limit
                ) {

                    finish(
                        failure("REQUEST_BODY_TOO_LARGE"),item
                    );

                    return;
                }
            }

            if (writeMessageLimit !== null) {

                if (new TextEncoder().encode(message).length >
                    writeMessageLimit) {

                    finish(
                        failure("REQUEST_BODY_TOO_LARGE"),item
                    );

                    return;
                }
            }

            native.postMessage(message);

        } catch {

            item.input = null;

            finish(
                failure("NATIVE_OPERATION_UNAVAILABLE"),item
            );
        }
    }

    function request(operation, input = {}) {

        if (
            suspended ||
            poisoned ||
            document.visibilityState === "hidden"
        ) {

            return Promise.resolve(
                failure("NATIVE_CONTEXT_UNAVAILABLE")
            );
        }

        if (
            boundOperation(operation) &&
            revokedBindings.has(input.binding)
        ) {
            return Promise.resolve(
                failure("SESSION_INVALID")
            );
        }

        const logoutPending =
            (active && isLogoutOperation(active.operation)) ||
            queue.some(item => isLogoutOperation(item.operation));

        if (logoutPending) {
            return Promise.resolve(
                failure(
                    isLogoutOperation(operation)
                        ? "REQUEST_IN_PROGRESS"
                        : "SESSION_INVALID"
                )
            );
        }

        if (
            queue.length >= MAX_QUEUE &&
            !isLogoutOperation(operation)
        ) {

            return Promise.resolve(
                failure("REQUEST_IN_PROGRESS")
            );
        }

        return new Promise(resolve => {

            queue.push({
                id: randomId(),
                operation,
                section:settingsOperation(operation)
                    ? input.section
                    : null,
                input,
                binding:boundOperation(operation)
                    ? input.binding
                    : null,
                invalidated:false,
                resolve,
                timer: null
            });

            pump();
        });
    }

    function exactKeys(input, fields) {

        if (
            !input ||
            typeof input !== "object" ||
            Array.isArray(input)
        ) {
            return false;
        }

        const keys = Object.keys(input);

        return (
            keys.length === fields.length &&
            fields.every(key =>
                Object.prototype.hasOwnProperty.call(
                    input,key
                )
            )
        );
    }

    function credentials(input, remember) {

        const fields = remember
            ? ["username","password","consent"]
            : ["username","password"];

        return (
            exactKeys(input,fields) &&
            typeof input.username === "string" &&
            typeof input.password === "string" &&
            /^[a-z0-9._]{3,64}$/.test(input.username) &&
            input.password.length >= 12 &&
            input.password.length <= 128 &&
            new TextEncoder()
                .encode(input.password).length <= 256 &&
            !/[\u0000-\u001f\u007f]/.test(input.password) &&
            (!remember || input.consent === true)
        );
    }

    function invalid() {

        return Promise.resolve(
            failure("IPC_INVALID_ARGUMENTS")
        );
    }

    function noArgs(operation) {

        return (...args) => args.length === 0
            ? request(operation)
            : invalid();
    }

    function idOperation(operation) {

        return (...args) => {

            if (
                args.length !== 1 ||
                typeof args[0] !== "string" ||
                !/^[a-f0-9]{64}$/.test(args[0])
            ) {

                return invalid();
            }

            return request(
                operation,{id:args[0]}
            );
        };
    }

    async function account(operation,input) {

        const result = await request(
            operation,input
        );

        if (
            result &&
            Number.isInteger(result.code) &&
            result.data &&
            typeof result.data === "object"
        ) {

            return result;
        }

        return accountFailure(
            result?.status ||
            "ACCOUNT_OPERATION_NOT_CONFIRMED"
        );
    }

    native.onmessage = message => {

        const responseAuthority =
            active || activePhotos.values().next().value;

        let data;

        try {

            if (
                typeof message.data !== "string" ||
                message.data.length > (
                    responseAuthority && responseAuthority.operation === "loan.request"
                        ? 11206656 * 2 + 16384
                        :
                    responseAuthority && responseAuthority.operation === "customer.photo"
                        ? SETTINGS_PHOTO_RESPONSE + 4096
                        : responseAuthority && responseAuthority.operation === "customer.write"
                        ? 8 * 1024 * 1024 + 8192
                        : responseAuthority && responseAuthority.operation === "customer.read"
                        ? 8 * 1024 * 1024 + 8192
                        : responseAuthority && settingsOperation(responseAuthority.operation)
                        ? (
                            responseAuthority.section === "GOLD_CUSTODY"
                                ? 8 * 1024 * 1024 + 8192
                                : responseAuthority.section === "GOLD_STORAGE"
                                    ? 1024 * 1024 + 8192
                                    : photoSection(responseAuthority.section)
                                        ? SETTINGS_PHOTO_RESPONSE + 4096
                                        : 262144
                          )
                        : 262144
                )
            ) {
                return;
            }

            data = JSON.parse(message.data);

        } catch {

            return;
        }

        const matched =
            active && data?.id === active.id
                ? active
                : activePhotos.get(data?.id);

        if (
            data?.type === "response" &&
            matched &&
            data.id === matched.id &&
            data.result &&
            typeof data.result === "object" &&
            !Array.isArray(data.result)
        ) {

            // Larger responses are accepted only for
            // the matching active Settings request.
            const result = matched.invalidated
                ? failure("SESSION_INVALID")
                : data.result;

            finish(result, matched);

            return;
        }

        if (
            message.data.length > 262144 ||
            data?.type !== "event"
        ) return;

        const event = data.event;

        if (
            !event ||
            ![
                "SESSION_REVOKED",
                "SESSION_REVALIDATION_REQUIRED"
            ].includes(event.status) ||
            typeof event.binding !== "string" ||
            !/^[a-f0-9]{64}$/.test(event.binding)
        ) {
            return;
        }

        if (event.status === "SESSION_REVOKED") {

            revokeSettingsBinding(event.binding);
        }

        const safe = Object.freeze({
            status: event.status,
            binding: event.binding
        });

        for (const listener of [...listeners]) {

            try {

                listener(safe);

            } catch {}
        }
    };

    function subscribe(callback) {

        if (typeof callback !== "function") {

            throw Error("INVALID_EVENT_CALLBACK");
        }

        listeners.add(callback);

        return () => listeners.delete(callback);
    }

    function expose(name,value) {

        Object.defineProperty(window,name,{
            value:Object.freeze(value),
            configurable:false,
            enumerable:false,
            writable:false
        });
    }

    expose("paisaruleNativeAuth",{

        login: (...args) => {

            if (
                args.length !== 1 ||
                !credentials(args[0],false)
            ) {
                return invalid();
            }

            return request(
                "auth.login",
                {
                    username:args[0].username,
                    password:args[0].password
                }
            );
        },

        verifySession:noArgs("auth.verify"),

        recoverSession:noArgs("auth.recover"),

        getResumeNavigation:noArgs("auth.navigation.read"),

        saveResumeNavigation:(...args) => {

            if (args.length !== 1) return invalid();

            const value = args[0];

            if (
                !value ||
                typeof value !== 'object' ||
                Array.isArray(value) ||
                Object.keys(value).sort().join(',') !==
                    'collectionStudioOpen,page' ||
                typeof value.page !== 'string' ||
                typeof value.collectionStudioOpen !== 'boolean'
            ) {
                return invalid();
            }

            return request(
                "auth.navigation.save",
                {
                    page:value.page,
                    collectionStudioOpen:
                        value.collectionStudioOpen
                }
            );
        },

        touchSession:noArgs("auth.touch"),

        logout:noArgs("auth.logout"),

        sendRemoteLogoutOtp:noArgs("auth.otp.send"),

        verifyRemoteLogoutOtp:(...args) => {

            if (args.length !== 1) return invalid();

            const input = args[0];

            const code = typeof input === "string"
                ? input
                : exactKeys(input,["code"])
                    ? input.code
                    : null;

            if (
                typeof code !== "string" ||
                !/^[0-9]{6}$/.test(code)
            ) {
                return invalid();
            }

            return request(
                "auth.otp.verify",{code}
            );
        },

        cancelRemoteLogout:noArgs("auth.otp.cancel"),

        onSessionEvent:subscribe
    });

    function receptionResult(operation,expectedStatus) {

        return async (...args) => {

            if (args.length !== 0) {

                return {
                    success:false,
                    status:"INVALID_REQUEST",
                    httpStatus:400
                };
            }

            const result = await request(operation);

            if (
                result?.success === true &&
                result.status === expectedStatus
            ) {

                return Object.freeze({
                    ...result,
                    httpStatus:200
                });
            }

            const invalid =
                result?.success === false &&
                [
                    "SESSION_REQUIRED",
                    "SESSION_INVALID",
                    "OWNER_SESSION_INVALID",
                    "SESSION_EXPIRED"
                ].includes(result.status);

            return Object.freeze({
                success:false,
                status:invalid
                    ? "SESSION_INVALID"
                    : "SESSION_UNAVAILABLE",
                httpStatus:invalid ? 401 : 503
            });
        };
    }

    const validate = receptionResult(
        "reception.validate",
        "OWNER_SESSION_VALID"
    );

    const touch = receptionResult(
        "reception.touch",
        "OWNER_SESSION_RENEWED"
    );

    const logout = receptionResult(
        "reception.logout",
        "OWNER_LOGGED_OUT"
    );

    expose("paisaruleNativeReception",{

        validate,
        verifySession:validate,
        validateSession:validate,
        touch,
        touchSession:touch,
        logout,
        logoutSession:logout
    });

    expose("paisaruleNativeSavedAccounts",{

        list:noArgs("saved.list"),

        rememberAndLogin:(...args) => {

            if (
                args.length !== 1 ||
                !credentials(args[0],true)
            ) {
                return invalid();
            }

            return request(
                "saved.rememberLogin",
                {
                    username:args[0].username,
                    password:args[0].password,
                    consent:true
                }
            );
        },

        loginSaved:idOperation("saved.login"),

        remove:idOperation("saved.remove")
    });

    function lockedRegistration() {

        return Promise.resolve(
            accountFailure(
                "REGISTRATION_RELEASE_PENDING"
            )
        );
    }

    expose("paisaruleNativeAccount",{

        requestRecovery:input =>
            account("account.recovery.request",input),

        verifyRecovery:input =>
            account("account.recovery.verify",input),

        resetPassword:input =>
            account("account.recovery.reset",input),

        checkUsername:lockedRegistration,

        createRegistrationIntent:lockedRegistration,

        sendRegistrationOtp:lockedRegistration,

        verifyRegistrationOtp:lockedRegistration
    });

    expose("paisaruleNativeRecoveryLifecycle",{

        cancelRecovery:(...args) => {

            if (args.length) {

                return Promise.resolve(
                    accountFailure(
                        "INVALID_ACCOUNT_ARGUMENTS",400
                    )
                );
            }

            return account(
                "account.recovery.cancel",{}
            );
        }
    });

    function settingsFailure(errorCode,httpStatus=503) {

        return {
            httpStatus,
            body:{
                success:false,
                errorCode
            }
        };
    }

    async function settingsRequest(operation,input) {

        const result = await request(operation,input);

        if (
            result &&
            Number.isInteger(result.httpStatus) &&
            result.body &&
            typeof result.body === "object" &&
            !Array.isArray(result.body)
        ) {
            return result;
        }

        const status =
            typeof result?.status === "string" &&
            /^[A-Z0-9_]{1,100}$/.test(result.status)
                ? result.status
                : "SETTINGS_SERVICE_UNAVAILABLE";

        return settingsFailure(
            status,
            status === "SESSION_INVALID"
                ? 401
                : status === "REQUEST_IN_PROGRESS"
                    ? 409
                    : status === "REQUEST_BODY_TOO_LARGE"
                        ? 413
                        : 503
        );
    }

    expose("paisaruleNativeSettings",{

        read:(...args) => {

            if (
                args.length !== 2 ||
                typeof args[1] !== "string" ||
                !/^[a-f0-9]{64}$/.test(args[1]) ||
                !settingsSection(args[0])
            ) {

                return Promise.resolve(
                    settingsFailure(
                        "IPC_INVALID_ARGUMENTS",400
                    )
                );
            }

            return settingsRequest(
                "settings.read",
                {section:args[0],binding:args[1]}
            );
        },

        save:(...args) => {

            if (
                args.length !== 3 ||
                typeof args[2] !== "string" ||
                !/^[a-f0-9]{64}$/.test(args[2]) ||
                !settingsSection(args[0]) ||
                args[0] === "GOLD_CUSTODY" ||
                !args[1] ||
                typeof args[1] !== "object" ||
                Array.isArray(args[1])
            ) {

                return Promise.resolve(
                    settingsFailure(
                        "IPC_INVALID_ARGUMENTS",400
                    )
                );
            }

            // Snapshot the payload before queuing.
            // Native validation remains authoritative.

            let payload;

            try {

                const serialized =
                    JSON.stringify(args[1]);

                const limit =
                    photoSection(args[0])
                        ? 22 * 1024 * 1024
                        : 32 * 1024;

                if (
                    new TextEncoder()
                        .encode(serialized).length > limit
                ) {

                    return Promise.resolve(
                        settingsFailure(
                            "REQUEST_BODY_TOO_LARGE",413
                        )
                    );
                }

                payload = JSON.parse(serialized);

            } catch {

                return Promise.resolve(
                    settingsFailure(
                        "IPC_INVALID_ARGUMENTS",400
                    )
                );
            }

            // Do not queue multiple large photo saves.
            if (
                (active &&
                    settingsOperation(active.operation)) ||
                queue.some(item =>
                    settingsOperation(item.operation)
                )
            ) {

                return Promise.resolve(
                    settingsFailure(
                        "REQUEST_IN_PROGRESS",409
                    )
                );
            }

            return settingsRequest(
                "settings.save",
                {
                    section:args[0],
                    payload,
                    binding:args[2]
                }
            );
        }

    });

    // TASK3 R12: narrow read-only bridge, session-bound and revoked with other operations.
    expose("paisaruleNativeCustomers",{
        // TASK4 - Same restricted requestLoan API as Windows.
        requestLoan:async (...args) => {

            const denied = (httpStatus,error) => ({
                httpStatus,
                body:{success:false,error}
            });

            const uncertain = () => denied(
                503,"LOAN_DRAFT_RECONCILIATION_REQUIRED"
            );

            if (args.length !== 3)
                return denied(400,"IPC_INVALID_ARGUMENTS");

            const [operation,rawBody,binding] = args;

            if (!loanOperations.includes(operation))
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (typeof rawBody !== "string")
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (rawBody.length < 1)
                return denied(400,"IPC_INVALID_ARGUMENTS");

            const limit = loanRequestLimit(operation);

            if (rawBody.length > limit)
                return denied(413,"LOAN_REQUEST_LIMIT");

            if (new TextEncoder().encode(rawBody).length > limit)
                return denied(413,"LOAN_REQUEST_LIMIT");

            if (typeof binding !== "string")
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (!/^[a-f0-9]{64}$/.test(binding))
                return denied(400,"IPC_INVALID_ARGUMENTS");

            try {

                const result = await request(
                    "loan.request",
                    {operation,rawBody,binding}
                );

                if (!result)
                    return uncertain();

                if (!Number.isInteger(result.httpStatus))
                    return uncertain();

                if (result.httpStatus < 200)
                    return uncertain();

                if (result.httpStatus > 599)
                    return uncertain();

                if (result.httpStatus >= 300) {
                    if (result.httpStatus < 400)
                        return uncertain();
                }

                if (!result.body)
                    return uncertain();

                if (typeof result.body !== "object")
                    return uncertain();

                if (Array.isArray(result.body))
                    return uncertain();

                if (Object.keys(result).length !== 2)
                    return uncertain();

                if (revokedBindings.has(binding))
                    return uncertain();

                return result;

            } catch {
                return uncertain();
            }
        },
        write:async (...args) => {

            const denied = (status,error) => ({
                httpStatus:status,
                body:{success:false,error}
            });

            if (args.length !== 3)
                return denied(400,"IPC_INVALID_ARGUMENTS");

            const [operation,payload,binding] = args;

            const allowed = [
                "save","update",
                "draft/patch","draft/recover",
                "draft/discover","draft/cancel",
                "draft/edit/start","draft/edit/recover",
                "draft/edit/discover",
                "media/start","media/status",
                "media/part","media/finish",
                "media/replace"
            ];

            if (!allowed.includes(operation))
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (!payload)
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (typeof payload !== "object")
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (Array.isArray(payload))
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (typeof binding !== "string")
                return denied(400,"IPC_INVALID_ARGUMENTS");

            if (!/^[a-f0-9]{64}$/.test(binding))
                return denied(400,"IPC_INVALID_ARGUMENTS");

            let input;

            try {

                if (operation === "media/part") {

                    let bytes;

                    if (payload.bytes instanceof ArrayBuffer) {

                        bytes = new Uint8Array(payload.bytes);

                    } else if (payload.bytes instanceof Uint8Array) {

                        bytes = payload.bytes;

                    } else {

                        return denied(
                            400,"IPC_INVALID_ARGUMENTS"
                        );
                    }

                    if (bytes.byteLength < 1)
                        return denied(400,"IPC_INVALID_ARGUMENTS");

                    if (bytes.byteLength > 5242880)
                        return denied(400,"IPC_INVALID_ARGUMENTS");

                    let raw = "";

                    for (let offset=0;
                         offset<bytes.byteLength;
                         offset+=32768) {

                        raw += String.fromCharCode(
                            ...bytes.subarray(offset,offset+32768)
                        );
                    }

                    const partBase64 = btoa(raw);

                    const metadata = {...payload};

                    delete metadata.bytes;

                    input = {
                        operation,
                        payload:JSON.parse(
                            JSON.stringify(metadata)
                        ),
                        binding,
                        partBase64
                    };

                } else {

                    if (Object.prototype.hasOwnProperty.call(
                        payload,"bytes"
                    ))
                        return denied(400,"IPC_INVALID_ARGUMENTS");

                    input = {
                        operation,
                        payload:JSON.parse(
                            JSON.stringify(payload)
                        ),
                        binding
                    };
                }

            } catch {

                return denied(
                    400,"IPC_INVALID_ARGUMENTS"
                );
            }

            const uncertain =
                operation.startsWith("media/")
                    ? "MEDIA_RECONCILIATION_REQUIRED"
                    : "RECONCILIATION_REQUIRED";

            try {

                const result = await request(
                    "customer.write",input
                );

                if (!result)
                    return denied(503,uncertain);

                if (!Number.isInteger(result.httpStatus))
                    return denied(503,uncertain);

                if (!result.body)
                    return denied(503,uncertain);

                if (typeof result.body !== "object")
                    return denied(503,uncertain);

                return result;

            } catch {

                return denied(503,uncertain);
            }
        },
        read:(...args) => {
            const query = args[0], binding = args[1];
            if (args.length !== 2 || !query || typeof query !== "object" || Array.isArray(query) ||
                !Object.keys(query).every(key=>["id","limit","offset"].includes(key)) ||
                !Number.isSafeInteger(query.limit) || query.limit < 1 || query.limit > 100 ||
                !Number.isSafeInteger(query.offset) || query.offset < 0 || query.offset > 1000000 ||
                (query.id !== undefined && (typeof query.id !== "string" || !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(query.id))) ||
                typeof binding !== "string" || !/^[a-f0-9]{64}$/.test(binding)) {
                return Promise.resolve({httpStatus:400,body:{success:false,error:"IPC_INVALID_ARGUMENTS"}});
            }
            const safe = {limit:query.limit,offset:query.offset,...(query.id === undefined ? {} : {id:query.id})};
            return settingsRequest("customer.read",{query:safe,binding});
        }
    });

    expose("paisaruleNativeCustomerPhotos",{

        readPhoto:(...args)=>{

            const mediaId=args[0], binding=args[1];

            if(args.length!==2||
               typeof mediaId!=="string"||
               !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(mediaId)||
               typeof binding!=="string"||
               !/^[a-f0-9]{64}$/.test(binding)){

                return Promise.resolve({
                    httpStatus:400,
                    body:{success:false,error:"IPC_INVALID_ARGUMENTS"}
                });
            }

            return settingsRequest("customer.photo",{mediaId,binding});
        }
    });

    expose("paisaruleNativeHealth",{

        check:noArgs("health.check")
    });

    document.addEventListener(
        "visibilitychange",
        () => {

            suspended =
                document.visibilityState === "hidden";

            if (suspended) {

                rejectQueue("NATIVE_CONTEXT_UNAVAILABLE");

                if (activeItems().length) {

                    // Native may discard the response
                    // after a lifecycle generation change.
                    // Never retry an interrupted mutation.

                    reloadOnResume = true;
                    poisoned = true;

                    finishAll(
                        failure("NATIVE_CONTEXT_CHANGED")
                    );
                }

            } else {

                if (reloadOnResume) {

                    if (!reloadRequested) {

                        reloadRequested = true;

                        // Start a fresh renderer context.
                        // Do not resubmit the old request.

                        location.reload();
                    }

                    return;
                }

                pump();
            }
        }
    );

    window.addEventListener("pagehide",() => {

        suspended = true;

        rejectQueue("NATIVE_CONTEXT_CHANGED");

        if (activeItems().length) {
            finishAll(
                failure("NATIVE_CONTEXT_CHANGED")
            );
        }

        listeners.clear();
    });

})();