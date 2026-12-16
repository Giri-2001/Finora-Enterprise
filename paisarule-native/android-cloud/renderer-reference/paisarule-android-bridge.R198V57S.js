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

    let active = null;
    let suspended = false;
    let poisoned = false;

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

        }, TIMEOUT);

        try {

            const message = JSON.stringify({
                id: item.id,
                operation: item.operation,
                input: item.input
            });

            item.input = null;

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

        if (queue.length >= MAX_QUEUE) {

            return Promise.resolve(
                failure("REQUEST_IN_PROGRESS")
            );
        }

        return new Promise(resolve => {

            queue.push({
                id: randomId(),
                operation,
                input,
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
                message.data.length > 262144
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

            finish(data.result);

            return;
        }

        if (data?.type !== "event") return;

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

            } else {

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