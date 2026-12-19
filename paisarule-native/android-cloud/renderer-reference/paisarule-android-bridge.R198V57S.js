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

    const settingsSection = section =>
        [
            "BUSINESS","BRANCH","OWNER","NUMBERING",
            "GOLD_STORAGE","GOLD_CUSTODY"
        ].includes(section);

    const photoSection = section =>
        section === "BRANCH" ||
        section === "OWNER";

    let active = null;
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

    function finish(result) {

        const item = active;

        if (!item) return;

        active = null;

        clearTimeout(item.timer);

        item.resolve(result);

        pump();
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

            if (active) {
                active.invalidated = true;
            }

            return;
        }

        revokedBindings.add(binding);

        // Keep the native in-flight slot occupied
        // until its response or timeout arrives.

        if (
            active &&
            settingsOperation(active.operation) &&
            active.binding === binding
        ) {
            active.invalidated = true;
        }

        // Reject only requests belonging to
        // the revoked Settings session.

        for (let i = queue.length - 1; i >= 0; i--) {

            const item = queue[i];

            if (
                settingsOperation(item.operation) &&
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

    function pump() {

        if (
            suspended ||
            poisoned ||
            active ||
            !queue.length
        ) {
            return;
        }

        active = queue.shift();

        const item = active;

        item.timer = setTimeout(() => {

            if (active !== item) return;

            // A timed-out native mutation might
            // still complete. Never retry it blindly.

            poisoned = true;

            rejectQueue("NATIVE_CONTEXT_UNAVAILABLE");

            finish(
                failure("NATIVE_REQUEST_TIMEOUT")
            );

        }, settingsOperation(item.operation)
            ? SETTINGS_TIMEOUT
            : TIMEOUT);

        try {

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
                        failure("REQUEST_BODY_TOO_LARGE")
                    );

                    return;
                }
            }

            native.postMessage(message);

        } catch {

            item.input = null;

            finish(
                failure("NATIVE_OPERATION_UNAVAILABLE")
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
            settingsOperation(operation) &&
            revokedBindings.has(input.binding)
        ) {
            return Promise.resolve(
                failure("SESSION_INVALID")
            );
        }

        if (queue.length >= MAX_QUEUE) {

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
                binding:settingsOperation(operation)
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

        let data;

        try {

            if (
                typeof message.data !== "string" ||
                message.data.length > (
                    active && settingsOperation(active.operation)
                        ? (
                            active.section === "GOLD_CUSTODY"
                                ? 8 * 1024 * 1024 + 8192
                                : active.section === "GOLD_STORAGE"
                                    ? 1024 * 1024 + 8192
                                    : photoSection(active.section)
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

        if (
            data?.type === "response" &&
            active &&
            data.id === active.id &&
            data.result &&
            typeof data.result === "object" &&
            !Array.isArray(data.result)
        ) {

            // Larger responses are accepted only for
            // the matching active Settings request.
            finish(
                active.invalidated
                    ? failure("SESSION_INVALID")
                    : data.result
            );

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

                if (active) {

                    // Native may discard the response
                    // after a lifecycle generation change.
                    // Never retry an interrupted mutation.

                    reloadOnResume = true;
                    poisoned = true;

                    finish(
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

        if (active) {

            finish(
                failure("NATIVE_CONTEXT_CHANGED")
            );
        }

        listeners.clear();
    });

})();