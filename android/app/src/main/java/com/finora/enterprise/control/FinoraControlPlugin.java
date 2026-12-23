package com.finora.enterprise.control;

import com.finora.enterprise.usb.FinoraUsbStorage;

import android.util.Log;

// ============================================================
// FINORA ENTERPRISE OS™
//
// ANDROID CONTROL PLUGIN
//
// RESPONSIBILITY:
//
// - Expose read-only FINORA native control-state operations
// - Read installation identity from encrypted native storage
// - Read branch activation state
// - Check per-login LOCAL / USB storage entitlement
// - Keep encrypted storage implementation outside the WebView
//
// SECURITY:
//
// Renderer MAY:
// - Read installation identity
// - Read branch activation state
// - Check LOCAL / USB entitlement status
//
// Renderer MUST NOT:
// - Create branch activation
// - Modify branch activation
// - Grant LOCAL entitlement
// - Grant USB entitlement
// - Change entitlement status
//
// IMPORTANT:
//
// - No customer data.
// - No loan data.
// - No collection data.
// - No Gold custody data.
// - No pricing amount.
// - No wallet balance.
// - No plaintext storage fallback.
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================

// ============================================================
// IMPORTS
// ============================================================

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

// ============================================================
// PLUGIN
// ============================================================

@CapacitorPlugin(
    name = "FinoraControl"
)
public final class FinoraControlPlugin
    extends Plugin {



    // ========================================================
    // CONSTANTS
    // ========================================================

    static final String CONTROL_VERSION =
        "1.0";

    // ========================================================
    // STATE
    // ========================================================

    // FINORA_C80_AUTH_R143_SAVED_OWNER_VAULT
    private FinoraSavedOwnerLoginVault savedOwnerLoginVault;

    private FinoraControlStore controlStore;

    private FinoraInstallationBindingService installationBindingService;
    private FinoraBranchPasswordFirstLoginAuthority
        passwordFirstLoginAuthority;

    private FinoraPortableFreshDeviceLoginRecoveryCoordinator
        freshDeviceLoginRecoveryCoordinator;

    private FinoraBranchAccessRuntimeAuthority
        branchAccessRuntimeAuthority;

    private FinoraBranchLoginSessionAuthority
        loginSessionAuthority;

    private FinoraPortableBranchAuthStore
        walletBranchCertificationPortableAuthStore;

    private FinoraWalletBranchCertificationDeviceVault
        walletBranchCertificationDeviceVault;

    private FinoraPortableBranchAuthEnrollmentAuthority
        portableBranchAuthEnrollmentAuthority;

    // ========================================================
    // LOAD
    // ========================================================

    @Override
    public void load() {
        this.controlStore =
            new FinoraControlStore(
                getContext()
            );

        // FINORA_C80_AUTH_R143_INIT
        this.savedOwnerLoginVault =
            new FinoraSavedOwnerLoginVault(getContext());

        this.installationBindingService =
            new FinoraInstallationBindingService(
                getContext()
            );


        FinoraPortableBranchAuthStore portableBranchAuthStore =
            new FinoraPortableBranchAuthStore(
                getContext()
            );

        this.walletBranchCertificationPortableAuthStore =
            portableBranchAuthStore;

        this.walletBranchCertificationDeviceVault =
            new FinoraWalletBranchCertificationDeviceVault(
                getContext()
            );

        this.portableBranchAuthEnrollmentAuthority =
            new FinoraPortableBranchAuthEnrollmentAuthority(
                this.controlStore,
                portableBranchAuthStore,
                this.walletBranchCertificationDeviceVault
            );

        FinoraBranchDeviceTrustStore branchDeviceTrustStore =
            new FinoraBranchDeviceTrustStore(
                getContext()
            );

        this.passwordFirstLoginAuthority =
            FinoraBranchPasswordFirstLoginProductionFactory.create(
                getContext(),
                portableBranchAuthStore,
                this.installationBindingService,
                branchDeviceTrustStore
            );

        this.freshDeviceLoginRecoveryCoordinator =
            FinoraPortableFreshDeviceRecoveryProductionFactory.create(
                getContext(),
                portableBranchAuthStore,
                this.installationBindingService,
                this.controlStore
            );
        FinoraClockHighWaterStore branchAccessClockStore =
            new FinoraClockHighWaterStore(
                getContext()
            );

        FinoraClockHighWaterAuthorityService branchAccessClockAuthority =
            new FinoraClockHighWaterAuthorityService(
                branchAccessClockStore,
                this.installationBindingService
            );

        this.branchAccessRuntimeAuthority =
            FinoraBranchAccessRuntimeProductionAdapters.create(
                new FinoraBranchAccessRuntimeProductionAdapters
                    .ValidatedControlStatePort() {
                        @Override
                        public String readValidated()
                            throws Exception {
                            JSONObject validated =
                                readValidatedControlPackage();

                            return validated == null
                                ? null
                                : validated.toString();
                        }
                    },
                branchAccessClockAuthority
            );

        FinoraBranchCredentialStore branchCredentialStore =
            new FinoraBranchCredentialStore(
                getContext()
            );

        FinoraBranchAccessRuntimeProductionAdapters.ValidatedControlStatePort
            sessionControlState =
                new FinoraBranchAccessRuntimeProductionAdapters
                    .ValidatedControlStatePort() {
                        @Override
                        public String readValidated()
                            throws Exception {
                            JSONObject validated =
                                readValidatedControlPackage();

                            return validated == null
                                ? null
                                : validated.toString();
                        }
                    };

        FinoraBranchDeviceTrustAuthority sessionDeviceTrust =
            FinoraBranchDeviceTrustProductionAdapters.create(
                portableBranchAuthStore,
                this.installationBindingService,
                branchDeviceTrustStore
            );

        FinoraBranchLoginSessionProductionAuthorizationAdapter
            sessionAuthorization =
                new FinoraBranchLoginSessionProductionAuthorizationAdapter(
                    branchCredentialStore,
                    this.branchAccessRuntimeAuthority,
                    sessionControlState,
                    new FinoraBranchLoginSessionProductionAuthorizationAdapter.DeviceTrustCheckPort() {
                        @Override
                        public FinoraBranchDeviceTrustAuthority.Result check(
                            FinoraBranchDeviceTrustAuthority.Principal principal
                        ) {
                            return sessionDeviceTrust.check(principal);
                        }
                    },
                    false
                );

        this.loginSessionAuthority =
            new FinoraBranchLoginSessionAuthority(
                sessionAuthorization
            );

        super.load();
    }

    // ========================================================
    // PASSWORD-FIRST BRANCH LOGIN
    // ========================================================

    /**
     * Android native Password-first branch login.
     *
     * Renderer supplies Username + Password and, only after
     * SECURITY_CODE_REQUIRED, the Security Code.
     *
     * Expected authentication failures resolve as structured
     * results. This method does not create a login session.
     */
    // ========================================================
    // SECURE RECIPIENT CREDENTIAL ENROLLMENT
    //
    // Renderer provides only:
    // - username
    // - password
    // - securityCode
    //
    // Native authority derives authenticated user / owner /
    // business / branch / storage scope exclusively from the
    // signed pending Branch Access enrollment authorization.
    // ========================================================

    @PluginMethod
    public void diagnoseCredentialEnrollment(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        JSObject response =
            new JSObject();

        try {

            String raw =
                controlStore == null
                    ? null
                    : controlStore.read();

            if (raw == null) {
                response.put(
                    "success",
                    false
                );

                response.put(
                    "error",
                    "FINORA Control Store is unavailable."
                );

                call.resolve(
                    response
                );

                return;
            }

            JSONObject root =
                new JSONObject(
                    raw
                );

            JSONArray authorizations =
                root.optJSONArray(
                    "branchCredentialEnrollmentAuthorizations"
                );

            JSONArray credentials =
                root.optJSONArray(
                    "branchCredentials"
                );

            JSONArray transactions =
                root.optJSONArray(
                    "portableBranchAuthEnrollmentTransactions"
                );

            JSObject data =
                new JSObject();

            data.put(
                "authorizationCount",
                authorizations == null
                    ? 0
                    : authorizations.length()
            );

            data.put(
                "credentialCount",
                credentials == null
                    ? 0
                    : credentials.length()
            );

            data.put(
                "transactionCount",
                transactions == null
                    ? 0
                    : transactions.length()
            );

            com.getcapacitor.JSArray authorizationViews =
                new com.getcapacitor.JSArray();

            if (authorizations != null) {

                for (
                    int i = 0;
                    i < authorizations.length();
                    i++
                ) {

                    JSONObject value =
                        authorizations.optJSONObject(
                            i
                        );

                    if (value == null) {
                        continue;
                    }

                    JSObject view =
                        new JSObject();

                    view.put(
                        "authorizationId",
                        value.optString(
                            "authorizationId",
                            ""
                        )
                    );

                    view.put(
                        "username",
                        value.optString(
                            "username",
                            ""
                        )
                    );

                    view.put(
                        "userId",
                        value.optString(
                            "userId",
                            ""
                        )
                    );

                    view.put(
                        "branchId",
                        value.optString(
                            "branchId",
                            ""
                        )
                    );

                    view.put(
                        "storageMode",
                        value.optString(
                            "storageMode",
                            ""
                        )
                    );

                    authorizationViews.put(
                        view
                    );
                }
            }

            data.put(
                "authorizations",
                authorizationViews
            );

            JSONArray evidence =
                root.optJSONArray(
                    "branchCredentialAuthorizationVerificationEvidence"
                );

            JSONArray applied =
                root.optJSONArray(
                    "appliedControlPackages"
                );

            JSONArray grants =
                root.optJSONArray(
                    "branchAccessGrants"
                );

            data.put(
                "verificationEvidenceCount",
                evidence == null
                    ? 0
                    : evidence.length()
            );

            data.put(
                "branchAccessGrantCount",
                grants == null
                    ? 0
                    : grants.length()
            );

            com.getcapacitor.JSArray rootKeys =
                new com.getcapacitor.JSArray();

            java.util.Iterator<String> keys =
                root.keys();

            while (keys.hasNext()) {
                rootKeys.put(
                    keys.next()
                );
            }

            data.put(
                "rootKeys",
                rootKeys
            );

            data.put(
                "hasInstallation",
                root.has(
                    "installation"
                )
            );

            data.put(
                "hasBranchActivation",
                root.has(
                    "branchActivation"
                )
            );

            data.put(
                "hasBranchActivations",
                root.has(
                    "branchActivations"
                )
            );

            data.put(
                "hasStorageEntitlements",
                root.has(
                    "storageEntitlements"
                )
            );

            JSONArray controlSequences =
                root.optJSONArray(
                    "controlSequences"
                );

            JSONArray portableBranchAccessSequences =
                root.optJSONArray(
                    "portableBranchAccessSequences"
                );

            JSONArray activations =
                root.optJSONArray(
                    "activations"
                );

            data.put(
                "controlSequenceCount",
                controlSequences == null
                    ? 0
                    : controlSequences.length()
            );

            data.put(
                "portableBranchAccessSequenceCount",
                portableBranchAccessSequences == null
                    ? 0
                    : portableBranchAccessSequences.length()
            );

            data.put(
                "activationCount",
                activations == null
                    ? 0
                    : activations.length()
            );

            com.getcapacitor.JSArray branchAccessSequences =
                new com.getcapacitor.JSArray();

            if (controlSequences != null) {
                for (
                    int i = 0;
                    i < controlSequences.length();
                    i++
                ) {
                    JSONObject value =
                        controlSequences.optJSONObject(i);

                    if (value == null) {
                        continue;
                    }

                    if (
                        "BRANCH_ACCESS".equals(
                            value.optString(
                                "purpose",
                                ""
                            )
                        )
                    ) {
                        branchAccessSequences.put(
                            value
                        );
                    }
                }
            }

            data.put(
                "branchAccessSequences",
                branchAccessSequences
            );

            com.getcapacitor.JSArray relevantPackages =
                new com.getcapacitor.JSArray();

            if (applied != null) {

                for (
                    int i = 0;
                    i < applied.length();
                    i++
                ) {

                    JSONObject value =
                        applied.optJSONObject(i);

                    if (value == null) {
                        continue;
                    }

                    String purpose =
                        value.optString(
                            "purpose",
                            ""
                        );

                    String action =
                        value.optString(
                            "action",
                            ""
                        );

                    if (
                        "BRANCH_ACCESS".equals(purpose) ||
                        "AUTHORIZE_CREDENTIAL".equals(action)
                    ) {

                        JSObject view =
                            new JSObject();

                        view.put(
                            "packageId",
                            value.optString(
                                "packageId",
                                ""
                            )
                        );

                        view.put(
                            "purpose",
                            purpose
                        );

                        view.put(
                            "action",
                            action
                        );

                        view.put(
                            "sequence",
                            value.optInt(
                                "sequence",
                                0
                            )
                        );

                        relevantPackages.put(
                            view
                        );
                    }
                }
            }

            data.put(
                "relevantAppliedPackages",
                relevantPackages
            );

            response.put(
                "success",
                true
            );

            response.put(
                "data",
                data
            );

            call.resolve(
                response
            );

        }
        catch (Exception error) {

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                error.getMessage() == null
                    ? "Unable to inspect credential enrollment state."
                    : error.getMessage()
            );

            call.resolve(
                response
            );
        }
    }


    // ========================================================
    // TEMPORARY READ-ONLY BRANCH CREDENTIAL EVIDENCE DIAGNOSTIC
    // ========================================================


    // ========================================================
    // TEMPORARY GUARDED BRANCH2 PORTABILITY PROOF REPAIR
    // ========================================================

    @PluginMethod
    public void enrollCredential(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        if (
            portableBranchAuthEnrollmentAuthority == null
        ) {

            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                "FINORA secure credential enrollment authority is unavailable."
            );

            call.resolve(
                response
            );

            return;
        }

        try {

            String username =
                call.getString(
                    "username"
                );

            String password =
                call.getString(
                    "password"
                );

            String securityCode =
                call.getString(
                    "securityCode"
                );


            FinoraPortableBranchAuthEnrollmentAuthority.Result
                result =
                    portableBranchAuthEnrollmentAuthority
                        .enroll(
                            username,
                            password,
                            securityCode
                        );


            JSObject response =
                new JSObject();

            response.put(
                "success",
                result.success
            );


            if (!result.success) {

                response.put(
                    "error",
                    result.error == null
                        ? "Unable to create the FINORA secure credential."
                        : result.error
                );

                call.resolve(
                    response
                );

                return;
            }


            JSObject data =
                new JSObject();

            data.put(
                "credentialId",
                result.credentialId
            );

            data.put(
                "userId",
                result.userId
            );

            data.put(
                "username",
                result.username
            );

            data.put(
                "storageMode",
                result.storageMode
            );


            response.put(
                "data",
                data
            );

            call.resolve(
                response
            );

        }
        catch (Exception error) {

            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            String message =
                error.getMessage();

            response.put(
                "error",
                message == null ||
                    message.trim().isEmpty()
                    ? "Unable to create the FINORA secure credential."
                    : message
            );

            call.resolve(
                response
            );
        }
    }

    @PluginMethod
    public void passwordFirstLogin(
        PluginCall call
    ) {

        try {

            if (
                passwordFirstLoginAuthority == null ||
                freshDeviceLoginRecoveryCoordinator == null
            ) {

                JSObject unavailable =
                    new JSObject();

                unavailable.put(
                    "success",
                    false
                );

                unavailable.put(
                    "errorCode",
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .PASSWORD_FIRST_LOGIN_FAILED
                );

                unavailable.put(
                    "error",
                    "FINORA Password-first login authority is unavailable."
                );

                call.resolve(
                    unavailable
                );

                return;
            }

                        FinoraPortableFreshDeviceLoginRecoveryCoordinator.Result
                recoveryResult =
                    freshDeviceLoginRecoveryCoordinator.recover(
                        new FinoraPortableFreshDeviceLoginRecoveryCoordinator
                            .Request(
                                call.getString(
                                    "username"
                                ),
                                call.getString(
                                    "password"
                                ),
                                call.getString(
                                    "storageMode"
                                ),
                                call.getString(
                                    "securityCode"
                                )
                            )
                    );

            if (
                recoveryResult == null
            ) {
                JSObject recoveryFailure =
                    new JSObject();

                recoveryFailure.put(
                    "success",
                    false
                );

                recoveryFailure.put(
                    "errorCode",
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .PASSWORD_FIRST_LOGIN_FAILED
                );

                recoveryFailure.put(
                    "error",
                    "FINORA fresh-device recovery returned no result."
                );

                call.resolve(
                    recoveryFailure
                );

                return;
            }

            if (!recoveryResult.success) {
                JSObject recoveryFailure =
                    new JSObject();

                recoveryFailure.put(
                    "success",
                    false
                );

                recoveryFailure.put(
                    "errorCode",
                    recoveryResult.errorCode
                );

                recoveryFailure.put(
                    "error",
                    recoveryResult.error
                );

                call.resolve(
                    recoveryFailure
                );

                return;
            }

            if (
                "SECURITY_CODE_REQUIRED".equals(
                    recoveryResult.status
                )
            ) {
                JSObject challenge =
                    new JSObject();

                challenge.put(
                    "success",
                    true
                );

                challenge.put(
                    "status",
                    "SECURITY_CODE_REQUIRED"
                );

                call.resolve(
                    challenge
                );

                return;
            }

            if (
                !"NOT_APPLICABLE".equals(
                    recoveryResult.status
                ) &&
                !"RECOVERED".equals(
                    recoveryResult.status
                )
            ) {
                JSObject recoveryFailure =
                    new JSObject();

                recoveryFailure.put(
                    "success",
                    false
                );

                recoveryFailure.put(
                    "errorCode",
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .PASSWORD_FIRST_LOGIN_FAILED
                );

                recoveryFailure.put(
                    "error",
                    "FINORA fresh-device recovery returned an unexpected state."
                );

                call.resolve(
                    recoveryFailure
                );

                return;
            }

            /*
             * NOT_APPLICABLE:
             *   local credential already exists.
             *
             * RECOVERED:
             *   verified fresh-device hydration has just completed.
             *
             * In both cases continue through the canonical local
             * Password-first + Device Trust authority below.
             */

            FinoraBranchPasswordFirstLoginAuthority.Result
                authorityResult =
                    passwordFirstLoginAuthority.login(
                        new FinoraBranchPasswordFirstLoginAuthority
                            .Request(
                                call.getString(
                                    "username"
                                ),
                                call.getString(
                                    "password"
                                ),
                                call.getString(
                                    "storageMode"
                                ),
                                call.getString(
                                    "securityCode"
                                )
                            )
                    );

            FinoraBranchPasswordFirstLoginBridgeContract.Response
                bridgeResult =
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .fromAuthorityResult(
                            authorityResult
                        );

            JSObject response =
                new JSObject();

            response.put(
                "success",
                bridgeResult.success
            );

            if (bridgeResult.success) {

                response.put(
                    "status",
                    bridgeResult.status
                );

                FinoraBranchPasswordFirstLoginBridgeContract.Data source =
                    bridgeResult.data;

                JSObject data =
                    new JSObject();

                data.put(
                    "credentialId",
                    source.credentialId
                );

                data.put(
                    "authGeneration",
                    source.authGeneration
                );

                data.put(
                    "userId",
                    source.userId
                );

                data.put(
                    "username",
                    source.username
                );

                data.put(
                    "fullName",
                    source.fullName
                );

                data.put(
                    "role",
                    source.role
                );

                data.put(
                    "ownerId",
                    source.ownerId
                );

                data.put(
                    "businessId",
                    source.businessId
                );

                data.put(
                    "branchId",
                    source.branchId
                );

                data.put(
                    "storageMode",
                    source.storageMode
                );

                data.put(
                    "dataContext",
                    source.dataContext
                );

                if (source.demoId != null) {

                    data.put(
                        "demoId",
                        source.demoId
                    );
                }

                data.put(
                    "authenticatedAt",
                    source.authenticatedAt
                );

                response.put(
                    "data",
                    data
                );
            }
            else {

                response.put(
                    "errorCode",
                    bridgeResult.errorCode
                );

                response.put(
                    "error",
                    bridgeResult.error
                );
            }

            call.resolve(
                response
            );
        }
        catch (Exception error) {

            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "errorCode",
                FinoraBranchPasswordFirstLoginBridgeContract
                    .PASSWORD_FIRST_LOGIN_FAILED
            );

            response.put(
                "error",
                "FINORA Password-first login could not be completed."
            );

            call.resolve(
                response
            );
        }
    }

    // ========================================================
    // AUTHORITATIVE LOGIN SESSION LIFECYCLE
    // ========================================================

    /**
     * Explicit server-first enrollment into an already
     * SAF-authorized account-scoped V2 USB folder.
     *
     * Enrollment does not establish an authenticated login session.
     * Legacy V1 login and offline collection paths remain unchanged.
     */
    @PluginMethod
    public void enrollServerFirstLoginV2(
        final PluginCall call
    ) {
        if (call == null) {
            return;
        }

        final String username = call.getString("username");
        final String password = call.getString("password");
        final String securityCode = call.getString("securityCode");

        final android.content.Context context = getContext();

        new Thread(new Runnable() {
            @Override
            public void run() {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();

                try {
                    String canonical =
                        FinoraPortableBranchAccountUsbRoot
                            .canonicalUsername(username);

                    if (
                        password == null ||
                        password.isEmpty() ||
                        securityCode == null ||
                        securityCode.isEmpty()
                    ) {
                        response.put("success", false);
                        response.put("errorCode", "INVALID_REQUEST");
                        call.resolve(response);
                        return;
                    }

                    com.finora.enterprise.usb.FinoraUsbStorage
                        .PortableAuthRoot usb =
                            new com.finora.enterprise.usb
                                .FinoraUsbStorage(context)
                                    .resolvePortableAuthRoot();

                    if (
                        usb == null ||
                        !usb.isReady() ||
                        usb.root == null
                    ) {
                        response.put("success", false);
                        response.put(
                            "errorCode",
                            "USB_AUTHORITY_UNAVAILABLE"
                        );
                        call.resolve(response);
                        return;
                    }


                    FinoraServerFirstLoginClient.Result server =
                        FinoraServerFirstLoginClient.verify(
                            username,
                            password,
                            securityCode
                        );

                    if (
                        server == null ||
                        !server.success ||
                        server.signedBootstrap == null
                    ) {
                        response.put("success", false);
                        response.put(
                            "errorCode",
                            server != null && server.errorCode != null
                                ? server.errorCode
                                : "SERVER_VERIFICATION_FAILED"
                        );
                        call.resolve(response);
                        return;
                    }

                    // FINORA_P1_082S_VERIFIED_FOLDER
                    // Server signature and scope verified above.
                    androidx.documentfile.provider.DocumentFile account =
                        FinoraPortableBranchAccountUsbRoot
                            .resolveExisting(usb.root, canonical);

                    if (account == null) {
                        if (!usb.root.canWrite()) {
                            response.put("success", false);
                            response.put("errorCode", "USB_ROOT_NOT_WRITABLE");
                            call.resolve(response);
                            return;
                        }

                        androidx.documentfile.provider.DocumentFile conflict =
                            usb.root.findFile(canonical);

                        if (conflict != null) {
                            response.put("success", false);
                            response.put("errorCode", "ACCOUNT_FOLDER_CONFLICT");
                            call.resolve(response);
                            return;
                        }

                        account = usb.root.createDirectory(canonical);
                    }

                    if (
                        account == null ||
                        !account.isDirectory() ||
                        !account.canWrite() ||
                        !FinoraServerFirstLoginRuntimeAuthorityUsbStore
                            .accountMatches(account.getName(), canonical)
                    ) {
                        response.put("success", false);
                        response.put(
                            "errorCode",
                            "ACCOUNT_USB_FOLDER_UNAVAILABLE"
                        );
                        call.resolve(response);
                        return;
                    }

                    FinoraServerFirstLoginV2UsbEnrollmentCoordinator
                        .Result enrollment =
                            FinoraServerFirstLoginV2UsbEnrollmentCoordinator
                                .enrollNew(
                                    context.getContentResolver(),
                                    account,
                                    server,
                                    username,
                                    password,
                                    securityCode
                                );

                    // FINORA_P1_097_GUARDED_RUNTIME_REPAIR
                    FinoraServerFirstLoginV2PartialEnrollmentRepair.Status
                        repairStatus = null;

                    if (
                        enrollment != null &&
                        (
                            enrollment.success() ||
                            enrollment.status ==
                                FinoraServerFirstLoginV2UsbEnrollmentCoordinator
                                    .Status.EXISTING_AUTH_CONFLICT
                        )
                    ) {
                        repairStatus =
                            FinoraServerFirstLoginV2PartialEnrollmentRepair
                                .repair(
                                    context,
                                    account,
                                    server,
                                    username,
                                    password,
                                    securityCode
                                );
                    }

                    if (enrollment == null) {
                        response.put("success", false);
                        response.put(
                            "errorCode",
                            "V2_ENROLLMENT_UNAVAILABLE"
                        );
                    }
                    else {
                        response.put(
                            "enrollmentStatus",
                            String.valueOf(enrollment.status)
                        );

                        // Enrollment is NOT an authenticated session.
                        boolean complete =
                            repairStatus ==
                                FinoraServerFirstLoginV2PartialEnrollmentRepair
                                    .Status.WRITTEN;

                        response.put("success", complete);
                        if (!complete && repairStatus != null) {
                            response.put(
                                "errorCode",
                                "RUNTIME_REPAIR_" + repairStatus.name()
                            );
                        }
                        response.put("loginAuthorized", false);
                    }

                    call.resolve(response);
                }
                catch (Exception error) {
                    response.put("success", false);
                    response.put(
                        "errorCode",
                        "SERVER_FIRST_LOGIN_ENROLLMENT_FAILED"
                    );
                    call.resolve(response);
                }
            }
        }, "finora-server-first-login-v2").start();
    }

    /**
     * Explicit V2 recovery on an already authorized account USB.
     * No server bypass and no login-session issuance.
     */
    /**
     * Read-only local credential presence check.
     * Errors fail closed; this method never issues a session.
     */
    @PluginMethod
    public void checkServerFirstV2RecoveryEligibility(
        PluginCall call
    ) {
        JSObject result = new JSObject();
        result.put("eligible", false);

        try {
            String username = call.getString("username");
            if (username == null || username.trim().isEmpty()) {
                result.put("errorCode", "INVALID_REQUEST");
            } else {
                FinoraBranchCredentialStore store =
                    new FinoraBranchCredentialStore(getContext());

                if (store.findActiveByUsername(username) == null) {
                    result.put("eligible", true);
                } else {
                    result.put("errorCode", "LOCAL_CREDENTIAL_EXISTS");
                }
            }
        } catch (Exception error) {
            result.put("errorCode", "CREDENTIAL_PRESENCE_CHECK_FAILED");
        }

        call.resolve(result);
    }

    @PluginMethod
    public void recoverServerFirstLoginV2(
        final PluginCall call
    ) {
        if (call == null) {
            return;
        }

        final String username = call.getString("username");
        final String password = call.getString("password");
        final String securityCode = call.getString("securityCode");

        final android.content.Context context = getContext();

        new Thread(new Runnable() {
            @Override
            public void run() {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();

                response.put("success", false);
                response.put("loginAuthorized", false);

                String finoraP1085Stage = "REQUEST_VALIDATION";

                try {
                    if (
                        username == null ||
                        username.trim().isEmpty() ||
                        password == null ||
                        password.isEmpty()
                    ) {
                        response.put("errorCode", "INVALID_REQUEST");
                        call.resolve(response);
                        return;
                    }

                    if (
                        securityCode == null ||
                        securityCode.trim().isEmpty()
                    ) {
                        response.put(
                            "errorCode",
                            "SECURITY_CODE_REQUIRED"
                        );
                        call.resolve(response);
                        return;
                    }

                    if (
                        context == null ||
                        controlStore == null ||
                        installationBindingService == null
                    ) {
                        response.put(
                            "errorCode",
                            "NATIVE_AUTHORITY_UNAVAILABLE"
                        );
                        call.resolve(response);
                        return;
                    }

                    /*
                     * Never silently replace existing local FINORA
                     * Control State during server-first V2 recovery.
                     * Existing owners must use the established
                     * branch-switch / restore authority instead.
                     */
                    String currentControlState = controlStore.read();

                    if (
                        currentControlState != null &&
                        !currentControlState.trim().isEmpty()
                    ) {
                        response.put(
                            "errorCode",
                            "EXISTING_LOCAL_CONTROL_STATE"
                        );
                        call.resolve(response);
                        return;
                    }

                    finoraP1085Stage = "V2_USB_AUTH_VERIFICATION";
                    FinoraServerFirstLoginV2RecoveryVerificationGate
                        .VerifiedPair verified =
                            new FinoraServerFirstLoginV2UsbRecoveryBridge(
                                context
                            ).verifyExisting(
                                username,
                                password,
                                securityCode
                            );

                    finoraP1085Stage = "CREDENTIAL_PROJECTION";

                    // FINORA_P1_113_PROJECTION_MAPPING
                    FinoraBranchCredentialContract.Credential credential;

                    try {
                        credential =
                            FinoraServerFirstLoginV2CredentialProjector
                                .project(verified);
                    } catch (Exception projectionError) {
                        String projectionMarker =
                            projectionError.getMessage();

                        if ("P112_PASSWORD_FACTOR".equals(projectionMarker)) {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_PASSWORD_FACTOR";
                        } else if ("P112_SECURITY_FACTOR".equals(projectionMarker)) {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_SECURITY_FACTOR";
                        } else if ("P117_SCOPE_CONTINUITY".equals(projectionMarker)) {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_SCOPE";
                        } else if (
                            projectionMarker != null &&
                            projectionMarker.startsWith("P119_NATIVE_") &&
                            projectionMarker.matches(
                                "P119_NATIVE_(CREATED_AT|UPDATED_AT|USERNAME|ROLE|VERIFIER|SCHEMA|DEMO_SCOPE|CREDENTIAL_ID|AUTHORIZATION_ID|AUTH_GENERATION|OTHER)"
                            )
                        ) {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_" + projectionMarker;
                        } else if ("P117_NATIVE_CREDENTIAL_VALIDATION".equals(projectionMarker)) {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_NATIVE_VALIDATION";
                        } else {
                            finoraP1085Stage =
                                "CREDENTIAL_PROJECTION_OTHER";
                        }

                        // Never return verifier values, decrypted
                        // credentials, private keys or raw exceptions.
                        throw new SecurityException(
                            "V2 credential projection rejected."
                        );
                    }

                    finoraP1085Stage = "INSTALLATION_BINDING";
                    FinoraInstallationBindingCrypto.PublicBinding binding =
                        installationBindingService.ensure();

                    if (binding == null) {
                        response.put(
                            "errorCode",
                            "INSTALLATION_BINDING_UNAVAILABLE"
                        );
                        call.resolve(response);
                        return;
                    }

                    finoraP1085Stage = "NATIVE_HYDRATION";
                    FinoraPortableFreshDeviceHydrationService hydration =
                        new FinoraPortableFreshDeviceHydrationService(
                            new FinoraPortableFreshDeviceHydrationService
                                .ControlStatePort() {
                                @Override
                                public String read() throws Exception {
                                    return controlStore.read();
                                }

                                @Override
                                public void write(
                                    String serialized
                                ) throws Exception {
                                    controlStore.write(serialized);
                                }
                            }
                        );

                    FinoraPortableFreshDeviceHydrationService.Result result =
                        hydration.hydrate(
                            new FinoraPortableFreshDeviceHydrationService
                                .Request(
                                    credential,
                                    verified.runtimeAuthority,
                                    verified.portableAuthFingerprint,
                                    new FinoraPortableFreshDeviceHydrationService
                                        .NativeBinding(
                                            binding.installationId,
                                            binding.bindingKeyId,
                                            binding.fingerprintAlgorithm,
                                            binding.publicKeyFingerprint
                                        ),
                                    java.time.Instant.now().toString()
                                )
                        );

                    if (result == null || !result.success) {
                        response.put(
                            "errorCode",
                            result != null && result.errorCode != null
                                ? result.errorCode
                                : "V2_HYDRATION_FAILED"
                        );
                        call.resolve(response);
                        return;
                    }

                    // FINORA_P159_V2_WALLET_CERTIFICATION
                    // Only material from the independently verified
                    // Server-First V2 password + Security Code pair
                    // may initialize the branch-scoped secure vault.
                    try {
                        org.json.JSONObject key =
                            verified.portablePayload.getJSONObject(
                                "branchCertificationKeyMaterial"
                            );

                        FinoraBranchCertificationCryptoValidator.Material
                            v2Material =
                                new FinoraBranchCertificationCryptoValidator.Material(
                                    key.getString("keyId"),
                                    key.getString("algorithm"),
                                    key.getString("publicKeyFormat"),
                                    key.getString("publicKey"),
                                    key.getString("fingerprintAlgorithm"),
                                    key.getString("publicKeyFingerprint"),
                                    key.getString("createdAt"),
                                    key.getInt("schemaVersion"),
                                    key.getString("privateKeyFormat"),
                                    key.getString("privateKey"),
                                    key.getInt("vaultSchemaVersion")
                                );

                        FinoraBranchCertificationCryptoValidator.assertValid(
                            v2Material
                        );

                        if (walletBranchCertificationDeviceVault == null) {
                            throw new SecurityException(
                                "V2 certification vault unavailable."
                            );
                        }

                        walletBranchCertificationDeviceVault.write(
                            verified.runtimeAuthority.ownerId,
                            verified.runtimeAuthority.businessId,
                            verified.runtimeAuthority.branchId,
                            v2Material
                        );
                    }
                    catch (Exception certificationError) {
                        response.put(
                            "errorCode",
                            "V2_WALLET_CERTIFICATION_RESTORE_FAILED"
                        );
                        call.resolve(response);
                        return;
                    }
                    // Hydration is not login authorization.
                    response.put("success", true);
                    response.put("status", "RECOVERED");
                    response.put("loginAuthorized", false);
                    call.resolve(response);
                }
                catch (Exception error) {
                    response.put(
                        "errorCode",
                        "V2_FAILED_" + finoraP1085Stage
                    );
                    call.resolve(response);
                }
            }
        }, "finora-v2-verified-recovery").start();
    }

    @PluginMethod
    public void login(
        PluginCall call
    ) {
        if (
            passwordFirstLoginAuthority == null ||
                freshDeviceLoginRecoveryCoordinator == null ||
                loginSessionAuthority == null
        ) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA secure login session authority is unavailable."
            );
            return;
        }

        String storageMode =
            normalizeStorageMode(
                call.getString(
                    "storageMode"
                )
            );

        if (storageMode == null) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_INVALID_REQUEST,
                "FINORA storage mode must be LOCAL or USB."
            );
            return;
        }

        try {
            FinoraPortableFreshDeviceLoginRecoveryCoordinator.Result
                recoveryResult =
                    freshDeviceLoginRecoveryCoordinator.recover(
                        new FinoraPortableFreshDeviceLoginRecoveryCoordinator
                            .Request(
                                call.getString(
                                    "username"
                                ),
                                call.getString(
                                    "password"
                                ),
                                call.getString(
                                    "storageMode"
                                ),
                                call.getString(
                                    "securityCode"
                                )
                            )
                    );

            if (recoveryResult == null) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA fresh-device recovery returned no result."
                );
                return;
            }

            if (!recoveryResult.success) {
                resolveLoginSessionFailure(
                    call,
                    recoveryResult.errorCode,
                    recoveryResult.error
                );
                return;
            }

            if (
                "SECURITY_CODE_REQUIRED".equals(
                    recoveryResult.status
                )
            ) {
                resolveLoginSessionFailure(
                    call,
                    "SECURITY_CODE_REQUIRED",
                    "Security Code is required to authorize this device."
                );
                return;
            }

            if (
                !"NOT_APPLICABLE".equals(
                    recoveryResult.status
                ) &&
                !"RECOVERED".equals(
                    recoveryResult.status
                )
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA fresh-device recovery returned an unexpected state."
                );
                return;
            }

            /*
             * NOT_APPLICABLE:
             *   native credential already exists.
             *
             * RECOVERED:
             *   verified fresh-device hydration completed.
             *
             * Continue through canonical password-first
             * authentication and login-session issuance.
             */
            FinoraBranchPasswordFirstLoginAuthority.Result
                authorityResult =
                    passwordFirstLoginAuthority.login(
                        new FinoraBranchPasswordFirstLoginAuthority
                            .Request(
                                call.getString(
                                    "username"
                                ),
                                call.getString(
                                    "password"
                                ),
                                call.getString(
                                    "storageMode"
                                ),
                                call.getString(
                                    "securityCode"
                                )
                            )
                    );

            if (!authorityResult.success) {
                FinoraBranchPasswordFirstLoginBridgeContract.Response
                    bridgeResult =
                        FinoraBranchPasswordFirstLoginBridgeContract
                            .fromAuthorityResult(
                                authorityResult
                            );

                resolveLoginSessionFailure(
                    call,
                    bridgeResult.errorCode,
                    bridgeResult.error
                );
                return;
            }

            if (
                authorityResult.data == null ||
                !storageMode.equals(
                    authorityResult.data.storageMode
                )
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_STORAGE_MODE_MISMATCH,
                    "FINORA login storage mode does not match the authenticated credential."
                );
                return;
            }

            if (
                !restoreWalletBranchCertificationAuthority(
                    call,
                    storageMode,
                    authorityResult.data
                )
            ) {
                return;
            }
            // FINORA_P249_VERIFIED_SERVER_PROFILE_REPAIR
            repairMissingServerFirstBusinessProfile(
                call,
                storageMode,
                authorityResult.data
            );

            resolveLoginSessionResult(
                call,
                loginSessionAuthority.issue(
                    authorityResult.data
                )
            );
        }
        catch (Exception error) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA secure login session could not be created."
            );
        }
    }

    // FINORA_P249_VERIFIED_SERVER_PROFILE_REPAIR
    // Only the original server-signed bootstrap authorizes profile identity.
    // USB Runtime Authority is read-only. No new signing authority is minted.
    private void repairMissingServerFirstBusinessProfile(
        PluginCall call,
        String storageMode,
        FinoraBranchPasswordFirstLoginAuthority.AuthenticatedIdentity identity
    ) throws Exception {
        if (!"USB".equals(storageMode) || identity == null) {
            return;
        }

        // Normal password-only login remains unchanged. The security
        // code is required only for a one-time missing-profile repair.
        // FINORA_P261_HARDENED_REPAIR
        // One-time repair only; never require Security Code
        // for an ordinary password-only login.
        String securityCode = call.getString("securityCode");
        if (securityCode == null || securityCode.trim().isEmpty()) {
            return;
        }

        if (controlStore == null || installationBindingService == null) {
            throw new SecurityException("FINORA profile repair prerequisites unavailable.");
        }

        synchronized (FinoraControlPackageApplyLock.LOCK) {
            String serialized = controlStore.read();
            if (serialized == null || serialized.trim().isEmpty()) {
                throw new SecurityException("FINORA Control Store unavailable.");
            }

            JSONObject root = new JSONObject(serialized);
            JSONArray profiles = root.optJSONArray("businessProfiles");
            if (profiles == null) {
                throw new SecurityException("FINORA Business Profile store malformed.");
            }

            // Existing branch profile must never be overwritten.
            for (int i = 0; i < profiles.length(); i++) {
                JSONObject existing = profiles.getJSONObject(i);
                if (identity.ownerId.equals(existing.optString("ownerId")) &&
                    identity.businessId.equals(existing.optString("businessId")) &&
                    identity.branchId.equals(existing.optString("branchId"))) {
                    return;
                }
            }

            FinoraServerFirstLoginV2RecoveryVerificationGate.VerifiedPair
                verified = new FinoraServerFirstLoginV2UsbRecoveryBridge(
                    getContext()
                ).verifyExisting(
                    identity.username,
                    call.getString("password"),
                    securityCode
                );

            JSONObject portable = verified.portablePayload;
            FinoraPortableFreshDeviceRuntimeAuthorityContract.Payload
                runtime = verified.runtimeAuthority;

            JSONObject evidence = portable.getJSONObject(
                "sourceAuthorizationVerificationEvidence"
            );
            JSONObject server = evidence.getJSONObject(
                "signedBootstrap"
            ).getJSONObject("payload");

            if (!identity.ownerId.equals(runtime.ownerId) ||
                !identity.businessId.equals(runtime.businessId) ||
                !identity.branchId.equals(runtime.branchId) ||
                !identity.userId.equals(runtime.userId) ||
                !identity.username.equals(runtime.username) ||
                !identity.role.equals(runtime.role) ||
                identity.authGeneration != runtime.authGeneration ||
                !identity.ownerId.equals(server.getString("ownerId")) ||
                !identity.businessId.equals(server.getString("businessId")) ||
                !identity.branchId.equals(server.getString("branchId")) ||
                !identity.userId.equals(server.getString("userId")) ||
                !identity.username.equals(server.getString("username")) ||
                !"USB".equals(runtime.storageMode) ||
                !"REAL".equals(runtime.dataContext) ||
                !"REGISTERED".equals(runtime.branchAccessType) ||
                !"ACTIVE".equals(runtime.accessMode) ||
                !"ACTIVE".equals(runtime.activationStatus) ||
                !"ACTIVE".equals(runtime.storageEntitlementStatus) ||
                !verified.portableAuthFingerprint.equals(
                    runtime.portableAuthFingerprint
                )) {
                throw new SecurityException("FINORA verified profile scope mismatch.");
            }

            JSONObject installation = root.getJSONObject("installation");
            if (!identity.ownerId.equals(installation.getString("ownerId")) ||
                !identity.businessId.equals(installation.getString("businessId")) ||
                !identity.branchId.equals(installation.getString("branchId"))) {
                throw new SecurityException("FINORA installed profile scope mismatch.");
            }

            FinoraInstallationBindingCrypto.PublicBinding binding =
                installationBindingService.get();

            if (binding == null ||
                !binding.installationId.equals(
                    installation.getString("installationId")
                )) {
                throw new SecurityException("FINORA native binding mismatch.");
            }

            String businessName = server.getString("businessName");
            String branchName = server.getString("branchName");

            if (businessName.trim().isEmpty() ||
                branchName.trim().isEmpty()) {
                throw new SecurityException("FINORA signed business identity missing.");
            }

            JSONObject profile = new JSONObject();
            profile.put("profileId",
                "FINORA-SERVER-PROFILE-" + identity.branchId);
            profile.put("ownerId", identity.ownerId);
            profile.put("businessId", identity.businessId);
            profile.put("branchId", identity.branchId);

            String businessCode = server.optString("businessCode", "");
            String branchCode = server.optString("branchCode", "");

            // Optional signed codes: use only server-authorized values.
            // Do not invent or substitute local identifiers.
            profile.put("businessCode", businessCode);
            profile.put("branchCode", branchCode);

            profile.put("businessName", businessName);
            profile.put("branchName", branchName);
            profile.put("installationId", binding.installationId);
            profile.put("bindingKeyId", binding.bindingKeyId);
            profile.put("fingerprintAlgorithm", binding.fingerprintAlgorithm);
            profile.put("publicKeyFingerprint", binding.publicKeyFingerprint);
            profile.put("createdAt", server.getString("issuedAt"));
            profile.put("updatedAt", server.getString("issuedAt"));
            profile.put("schemaVersion", 1);

            // No modifications to credentials, subscriptions, wallet,
            // activation, customers, loans or USB artifacts.
            profiles.put(profile);
            root.put("businessProfiles", profiles);
            controlStore.write(root.toString());

            android.util.Log.i(
                "FINORA_P249",
                "Verified server-first Business Profile restored."
            );
        }
    }
    private boolean restoreWalletBranchCertificationAuthority(
        PluginCall call,
        String storageMode,
        FinoraBranchPasswordFirstLoginAuthority.AuthenticatedIdentity identity
    ) {

        if (
            call == null ||
            identity == null ||
            walletBranchCertificationDeviceVault == null ||
            walletBranchCertificationPortableAuthStore == null
        ) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA Wallet Branch Certification secure authority is unavailable."
            );

            return false;
        }

        FinoraBranchCertificationCryptoValidator.Material material;

        try {
            material =
                walletBranchCertificationDeviceVault.read(
                    identity.ownerId,
                    identity.businessId,
                    identity.branchId
                );
        }
        catch (Exception error) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA Wallet Branch Certification secure vault could not be validated."
            );

            return false;
        }

        // FINORA_P174_V2_WALLET_SELF_REPAIR
        // Existing native password authentication has succeeded.
        // A missing USB wallet vault may be restored only using
        // independently verified V2 authentication and signed scope.
        if (
            material == null &&
            "USB".equals(storageMode)
        ) {
            try {
                String v2Password =
                    call.getString("password");

                String v2SecurityCode =
                    call.getString("securityCode");

                FinoraServerFirstLoginV2RecoveryVerificationGate
                    .VerifiedPair v2Verified =
                        new FinoraServerFirstLoginV2UsbRecoveryBridge(
                            getContext()
                        ).verifyExisting(
                            identity.username,
                            v2Password,
                            v2SecurityCode
                        );

                org.json.JSONObject v2Payload =
                    v2Verified.portablePayload;

                FinoraPortableFreshDeviceRuntimeAuthorityContract
                    .Payload v2Runtime =
                        v2Verified.runtimeAuthority;

                if (
                    !java.util.Objects.equals(
                        identity.ownerId,
                        v2Runtime.ownerId
                    ) ||
                    !java.util.Objects.equals(
                        identity.businessId,
                        v2Runtime.businessId
                    ) ||
                    !java.util.Objects.equals(
                        identity.branchId,
                        v2Runtime.branchId
                    ) ||
                    !java.util.Objects.equals(
                        identity.ownerId,
                        v2Payload.getString("ownerId")
                    ) ||
                    !java.util.Objects.equals(
                        identity.businessId,
                        v2Payload.getString("businessId")
                    ) ||
                    !java.util.Objects.equals(
                        identity.branchId,
                        v2Payload.getString("branchId")
                    ) ||
                    !java.util.Objects.equals(
                        identity.userId,
                        v2Payload.getString("userId")
                    ) ||
                    !java.util.Objects.equals(
                        identity.username,
                        v2Payload.getString("username")
                    ) ||
                    !java.util.Objects.equals(
                        identity.role,
                        v2Payload.getString("role")
                    ) ||
                    identity.authGeneration !=
                        v2Payload.getLong("authGeneration")
                ) {
                    throw new SecurityException(
                        "V2 Wallet Certification identity mismatch."
                    );
                }

                FinoraBranchCertificationCryptoValidator.Material
                    verifiedV2Material =
                        FinoraPortableBranchAuthCertificationMaterialParser
                            .parse(
                                v2Payload.getJSONObject(
                                    "branchCertificationKeyMaterial"
                                )
                            );

                // Never replace an existing vault record.
                FinoraBranchCertificationCryptoValidator.Material
                    currentV2Material =
                        walletBranchCertificationDeviceVault.read(
                            identity.ownerId,
                            identity.businessId,
                            identity.branchId
                        );

                if (currentV2Material == null) {
                    walletBranchCertificationDeviceVault.write(
                        identity.ownerId,
                        identity.businessId,
                        identity.branchId,
                        verifiedV2Material
                    );
                    material = verifiedV2Material;
                }
                else {
                    material = currentV2Material;
                }
            }
            catch (Exception v2RepairError) {
                // Legacy V1 authentication remains authoritative
                // for legacy credentials. Never treat a failed
                // V2 verification as successful authorization.
            }
        }
        if (material == null) {
            String securityCode =
                call.getString(
                    "securityCode"
                );

            if (
                securityCode == null ||
                securityCode.trim().length() == 0
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .SECURITY_CODE_REQUIRED,
                    "Security Code is required once to secure Wallet Branch Certification on this device."
                );

                return false;
            }

            final String serializedPortableAuth;

            try {
                serializedPortableAuth =
                    walletBranchCertificationPortableAuthStore.read(
                        storageMode
                    );
            }
            catch (Exception error) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA Portable Branch Auth could not be read for Wallet Branch Certification."
                );

                return false;
            }

            if (
                serializedPortableAuth == null ||
                serializedPortableAuth.trim().length() == 0
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA Portable Branch Auth is unavailable for Wallet Branch Certification."
                );

                return false;
            }

            final FinoraPortableBranchAuthEnvelopeCodec.Envelope envelope;

            try {
                envelope =
                    FinoraPortableBranchAuthEnvelopeCodec.parse(
                        serializedPortableAuth
                    );
            }
            catch (IllegalArgumentException error) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA Portable Branch Auth envelope is invalid."
                );

                return false;
            }

            final FinoraPortableBranchAuthPayloadCodec.Payload payload;

            try {
                payload =
                    FinoraPortableBranchAuthAuthenticatedDecryptAuthority
                        .decrypt(
                            envelope,
                            call.getString(
                                "password"
                            ),
                            securityCode,
                            new FinoraPortableBranchAuthEnvelopeCodec.Scope(
                                identity.ownerId,
                                identity.businessId,
                                identity.branchId
                            )
                        );
            }
            catch (
                FinoraPortableBranchAuthDecryptAuthority.CryptoException
                    error
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchPasswordFirstLoginBridgeContract
                        .SECURITY_CODE_INVALID,
                    "FINORA Security Code is invalid."
                );

                return false;
            }

            if (
                payload == null ||
                payload.branchCertificationKeyMaterial == null ||
                payload.authGeneration != identity.authGeneration ||
                !java.util.Objects.equals(
                    payload.userId,
                    identity.userId
                ) ||
                !java.util.Objects.equals(
                    payload.username,
                    identity.username
                ) ||
                !java.util.Objects.equals(
                    payload.fullName,
                    identity.fullName
                ) ||
                !java.util.Objects.equals(
                    payload.role,
                    identity.role
                ) ||
                !java.util.Objects.equals(
                    payload.ownerId,
                    identity.ownerId
                ) ||
                !java.util.Objects.equals(
                    payload.businessId,
                    identity.businessId
                ) ||
                !java.util.Objects.equals(
                    payload.branchId,
                    identity.branchId
                ) ||
                !java.util.Objects.equals(
                    payload.storageMode,
                    identity.storageMode
                ) ||
                !java.util.Objects.equals(
                    payload.dataContext,
                    identity.dataContext
                ) ||
                !java.util.Objects.equals(
                    payload.demoId,
                    identity.demoId
                )
            ) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA Portable Branch Auth does not match the authenticated Wallet branch."
                );

                return false;
            }

            material =
                payload.branchCertificationKeyMaterial;

            try {
                FinoraBranchCertificationCryptoValidator.assertValid(
                    material
                );

                walletBranchCertificationDeviceVault.write(
                    identity.ownerId,
                    identity.businessId,
                    identity.branchId,
                    material
                );
            }
            catch (Exception error) {
                resolveLoginSessionFailure(
                    call,
                    FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED,
                    "FINORA Wallet Branch Certification could not be secured on this device."
                );

                return false;
            }
        }

        try {
            FinoraBranchCertificationCryptoValidator.assertValid(
                material
            );

            FinoraWalletBranchCertificationSessionAuthority.install(
                identity.ownerId,
                identity.businessId,
                identity.branchId,
                material
            );

            return true;
        }
        catch (Exception error) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA Wallet Branch Certification runtime authority could not be restored."
            );

            return false;
        }
    }
    @PluginMethod
    public void validate(
        PluginCall call
    ) {
        if (loginSessionAuthority == null) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA secure login session authority is unavailable."
            );
            return;
        }

        resolveLoginSessionResult(
            call,
            loginSessionAuthority.validate(
                call.getString(
                    "sessionId"
                )
            )
        );
    }

    @PluginMethod
    public void touch(
        PluginCall call
    ) {
        if (loginSessionAuthority == null) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA secure login session authority is unavailable."
            );
            return;
        }

        FinoraBranchLoginSessionAuthority.TouchResult result =
            loginSessionAuthority.touch(
                call.getString(
                    "sessionId"
                )
            );

        if (!result.success) {
            resolveLoginSessionFailure(
                call,
                result.errorCode,
                result.error
            );
            return;
        }

        JSObject data =
            new JSObject();

        data.put(
            "sessionId",
            result.data.sessionId
        );

        data.put(
            "lastActivity",
            result.data.lastActivity
        );

        JSObject response =
            createSuccessResult();

        response.put(
            "data",
            data
        );

        call.resolve(
            response
        );
    }

    @PluginMethod
    public void invalidate(
        PluginCall call
    ) {
        if (loginSessionAuthority == null) {
            resolveLoginSessionFailure(
                call,
                FinoraBranchLoginSessionAuthority
                    .ERROR_CONTROL_STATE_FAILED,
                "FINORA secure login session authority is unavailable."
            );
            return;
        }

        boolean invalidated =
            loginSessionAuthority.invalidate(
                call.getString(
                    "sessionId"
                )
            );

        JSObject data =
            new JSObject();

        data.put(
            "invalidated",
            invalidated
        );

        JSObject response =
            createSuccessResult();

        response.put(
            "data",
            data
        );

        call.resolve(
            response
        );
    }

    // ========================================================
    // GET INSTALLATION
    // ========================================================

    /**
     * Return the installation identity bound to this device.
     *
     * Missing control file / missing installation returns:
     *
     * {
     *   success: true
     * }
     *
     * The renderer therefore treats data as undefined.
     */

    // ========================================================
    // INSTALLATION ENROLLMENT REQUEST EXPORT
    // ========================================================

    private static final class PendingInstallationEnrollmentExport {

        final byte[] bytes;
        final String fileName;
        final String requestId;

        PendingInstallationEnrollmentExport(
            byte[] bytes,
            String fileName,
            String requestId
        ) {
            this.bytes = bytes;
            this.fileName = fileName;
            this.requestId = requestId;
        }
    }

    private PendingInstallationEnrollmentExport
        pendingInstallationEnrollmentExport;

    @PluginMethod
    public void exportInstallationEnrollmentRequest(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        if (pendingInstallationEnrollmentExport != null) {
            resolveFailure(
                call,
                "A FINORA Installation Enrollment Request export is already in progress."
            );
            return;
        }

        try {

            if (
                installationBindingService == null ||
                controlStore == null
            ) {
                throw new IllegalStateException(
                    "FINORA native enrollment authority is unavailable."
                );
            }

            FinoraInstallationBindingCrypto.PublicBinding binding =
                installationBindingService.ensure();

            if (binding == null) {
                throw new IllegalStateException(
                    "FINORA native installation binding is unavailable."
                );
            }

            FinoraBranchCertificationCryptoValidator.Material
                certificationMaterial;

            String createdAt;

            boolean branch3Recovery =
                (getContext().getApplicationInfo().flags &
                    android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
                getActivity() != null &&
                getActivity().getIntent() != null &&
                getActivity().getIntent().getBooleanExtra(
                    "finora_dev_branch3_recover_certification",
                    false
                );

            if (branch3Recovery) {

                if (walletBranchCertificationDeviceVault == null) {
                    throw new IllegalStateException(
                        "FINORA Branch Certification device vault is unavailable."
                    );
                }

                certificationMaterial =
                    walletBranchCertificationDeviceVault.read(
                        "OWNER-C04E782A-F2F9-4463-B827-E8460569115A",
                        "BUSINESS-E85D70F4-0EE0-4182-9046-A5066B8C9584",
                        "BRANCH-550F6660-B944-4C25-B2F2-5B3D1D5D769E"
                    );

                if (certificationMaterial == null) {
                    throw new IllegalStateException(
                        "FINORA Branch3 recovery certification material is unavailable."
                    );
                }

                FinoraBranchCertificationCryptoValidator.assertValid(
                    certificationMaterial
                );

                if (
                    !"FINORA-BRANCH-CERT-5ACA35B32C3F003F0F2B6B1B3579572B"
                        .equals(
                            certificationMaterial.keyId
                        ) ||
                    !"5aca35b32c3f003f0f2b6b1b3579572bcc70c2899f62777cf9f95e25745c449d"
                        .equals(
                            certificationMaterial.publicKeyFingerprint
                        )
                ) {
                    throw new IllegalStateException(
                        "FINORA Branch3 recovery certification does not match the expected pinned authority."
                    );
                }

                createdAt =
                    java.time.Instant
                        .now()
                        .toString();

            } else {

                java.security.KeyPairGenerator certificationGenerator =
                    java.security.KeyPairGenerator.getInstance(
                        "EC"
                    );

                certificationGenerator.initialize(
                    new java.security.spec.ECGenParameterSpec(
                        "secp256r1"
                    )
                );

                java.security.KeyPair certificationKeyPair =
                    certificationGenerator.generateKeyPair();

                String certificationPublicKey =
                    java.util.Base64
                        .getEncoder()
                        .encodeToString(
                            certificationKeyPair
                                .getPublic()
                                .getEncoded()
                        );

                String certificationPrivateKey =
                    java.util.Base64
                        .getEncoder()
                        .encodeToString(
                            certificationKeyPair
                                .getPrivate()
                                .getEncoded()
                        );

                byte[] certificationFingerprintBytes =
                    java.security.MessageDigest
                        .getInstance(
                            "SHA-256"
                        )
                        .digest(
                            certificationKeyPair
                                .getPublic()
                                .getEncoded()
                        );

                StringBuilder certificationFingerprintBuilder =
                    new StringBuilder(
                        certificationFingerprintBytes.length * 2
                    );

                for (byte item : certificationFingerprintBytes) {
                    certificationFingerprintBuilder.append(
                        String.format(
                            java.util.Locale.ROOT,
                            "%02x",
                            item & 0xff
                        )
                    );
                }

                String certificationFingerprint =
                    certificationFingerprintBuilder.toString();

                String certificationKeyId =
                    FinoraBranchCertificationCryptoValidator
                        .KEY_ID_PREFIX +
                    certificationFingerprint
                        .substring(
                            0,
                            32
                        )
                        .toUpperCase(
                            java.util.Locale.ROOT
                        );

                createdAt =
                    java.time.Instant
                        .now()
                        .toString();

                certificationMaterial =
                    new FinoraBranchCertificationCryptoValidator.Material(
                        certificationKeyId,
                        FinoraBranchCertificationCryptoValidator.ALGORITHM,
                        FinoraBranchCertificationCryptoValidator.PUBLIC_KEY_FORMAT,
                        certificationPublicKey,
                        FinoraBranchCertificationCryptoValidator.FINGERPRINT_ALGORITHM,
                        certificationFingerprint,
                        createdAt,
                        FinoraBranchCertificationCryptoValidator.SCHEMA_VERSION,
                        FinoraBranchCertificationCryptoValidator.PRIVATE_KEY_FORMAT,
                        certificationPrivateKey,
                        FinoraBranchCertificationCryptoValidator.VAULT_SCHEMA_VERSION
                    );

                FinoraBranchCertificationCryptoValidator.assertValid(
                    certificationMaterial
                );
            }
            String requestId =
                "FINORA-ENROLLMENT-" +
                java.util.UUID
                    .randomUUID()
                    .toString();

            JSONObject deviceBinding =
                new JSONObject();

            deviceBinding.put(
                "installationId",
                binding.installationId
            );

            deviceBinding.put(
                "bindingKeyId",
                binding.bindingKeyId
            );

            deviceBinding.put(
                "platform",
                FinoraInstallationBindingCrypto.PLATFORM
            );

            deviceBinding.put(
                "algorithm",
                FinoraInstallationBindingCrypto.ALGORITHM
            );

            deviceBinding.put(
                "publicKeyFormat",
                FinoraInstallationBindingCrypto.PUBLIC_KEY_FORMAT
            );

            deviceBinding.put(
                "publicKey",
                binding.publicKey
            );

            deviceBinding.put(
                "fingerprintAlgorithm",
                binding.fingerprintAlgorithm
            );

            deviceBinding.put(
                "publicKeyFingerprint",
                binding.publicKeyFingerprint
            );

            deviceBinding.put(
                "createdAt",
                binding.createdAt
            );

            deviceBinding.put(
                "schemaVersion",
                1
            );

            JSONObject branchCertificationPublicKey =
                new JSONObject();

            branchCertificationPublicKey.put(
                "keyId",
                certificationMaterial.keyId
            );

            branchCertificationPublicKey.put(
                "algorithm",
                certificationMaterial.algorithm
            );

            branchCertificationPublicKey.put(
                "publicKeyFormat",
                certificationMaterial.publicKeyFormat
            );

            branchCertificationPublicKey.put(
                "publicKey",
                certificationMaterial.publicKey
            );

            branchCertificationPublicKey.put(
                "fingerprintAlgorithm",
                certificationMaterial.fingerprintAlgorithm
            );

            branchCertificationPublicKey.put(
                "publicKeyFingerprint",
                certificationMaterial.publicKeyFingerprint
            );

            branchCertificationPublicKey.put(
                "createdAt",
                certificationMaterial.createdAt
            );

            branchCertificationPublicKey.put(
                "schemaVersion",
                certificationMaterial.schemaVersion
            );

            JSONObject payload =
                new JSONObject();

            payload.put(
                "requestId",
                requestId
            );

            payload.put(
                "deviceBinding",
                deviceBinding
            );

            payload.put(
                "branchCertificationPublicKey",
                branchCertificationPublicKey
            );

            payload.put(
                "requestedAt",
                java.time.Instant
                    .now()
                    .toString()
            );

            payload.put(
                "schemaVersion",
                2
            );

            String canonicalPayload =
                FinoraCanonicalJson.canonicalize(
                    FinoraJsonBridge.toMap(
                        payload
                    )
                );

            String signatureValue =
                FinoraInstallationBindingCrypto
                    .signCanonicalEnrollment(
                        canonicalPayload
                    );

            JSONObject signature =
                new JSONObject();

            signature.put(
                "algorithm",
                "ECDSA_P256_SHA256"
            );

            signature.put(
                "encoding",
                "IEEE_P1363"
            );

            signature.put(
                "canonicalization",
                "FINORA_CANONICAL_JSON_V1"
            );

            signature.put(
                "bindingKeyId",
                binding.bindingKeyId
            );

            signature.put(
                "value",
                signatureValue
            );

            JSONObject request =
                new JSONObject();

            request.put(
                "payload",
                payload
            );

            request.put(
                "signature",
                signature
            );

            request.put(
                "schemaVersion",
                2
            );

            JSONObject file =
                new JSONObject();

            file.put(
                "format",
                "FINORA_INSTALLATION_ENROLLMENT_REQUEST_V2"
            );

            file.put(
                "request",
                request
            );

            file.put(
                "schemaVersion",
                2
            );

            /*
             * Preserve exact request provenance + Branch Certification
             * private material inside FINORA encrypted Control Store.
             *
             * Renderer never receives this private material.
             */
            String serializedControl =
                controlStore.read();

            JSONObject controlRoot =
                serializedControl == null ||
                serializedControl.trim().isEmpty()
                    ? new JSONObject()
                    : new JSONObject(
                        serializedControl
                    );

            JSONObject pendingEnrollment =
                new JSONObject();

            pendingEnrollment.put(
                "requestId",
                requestId
            );

            pendingEnrollment.put(
                "installationId",
                binding.installationId
            );

            pendingEnrollment.put(
                "bindingKeyId",
                binding.bindingKeyId
            );

            pendingEnrollment.put(
                "publicKeyFingerprint",
                binding.publicKeyFingerprint
            );

            pendingEnrollment.put(
                "createdAt",
                createdAt
            );

            pendingEnrollment.put(
                "schemaVersion",
                1
            );

            JSONObject pendingCertification =
                new JSONObject();

            pendingCertification.put(
                "keyId",
                certificationMaterial.keyId
            );

            pendingCertification.put(
                "algorithm",
                certificationMaterial.algorithm
            );

            pendingCertification.put(
                "publicKeyFormat",
                certificationMaterial.publicKeyFormat
            );

            pendingCertification.put(
                "publicKey",
                certificationMaterial.publicKey
            );

            pendingCertification.put(
                "fingerprintAlgorithm",
                certificationMaterial.fingerprintAlgorithm
            );

            pendingCertification.put(
                "publicKeyFingerprint",
                certificationMaterial.publicKeyFingerprint
            );

            pendingCertification.put(
                "createdAt",
                certificationMaterial.createdAt
            );

            pendingCertification.put(
                "schemaVersion",
                certificationMaterial.schemaVersion
            );

            pendingCertification.put(
                "privateKeyFormat",
                certificationMaterial.privateKeyFormat
            );

            pendingCertification.put(
                "privateKey",
                certificationMaterial.privateKey
            );

            pendingCertification.put(
                "vaultSchemaVersion",
                certificationMaterial.vaultSchemaVersion
            );

            pendingEnrollment.put(
                "branchCertificationKeyMaterial",
                pendingCertification
            );

            controlRoot.put(
                "pendingInstallationEnrollment",
                pendingEnrollment
            );

            controlStore.write(
                controlRoot.toString()
            );

            byte[] bytes =
                file
                    .toString(
                        2
                    )
                    .getBytes(
                        java.nio.charset.StandardCharsets.UTF_8
                    );

            String fileName =
                "FINORA-INSTALLATION-ENROLLMENT-" +
                binding.installationId +
                ".finora";

            pendingInstallationEnrollmentExport =
                new PendingInstallationEnrollmentExport(
                    bytes,
                    fileName,
                    requestId
                );

            android.content.Intent intent =
                new android.content.Intent(
                    android.content.Intent.ACTION_CREATE_DOCUMENT
                );

            intent.addCategory(
                android.content.Intent.CATEGORY_OPENABLE
            );

            intent.setType(
                "application/octet-stream"
            );

            intent.putExtra(
                android.content.Intent.EXTRA_TITLE,
                fileName
            );

            startActivityForResult(
                call,
                intent,
                "completeInstallationEnrollmentRequestExport"
            );

        } catch (Exception error) {

            pendingInstallationEnrollmentExport =
                null;

            resolveFailure(
                call,
                error,
                "Unable to export the FINORA Installation Enrollment Request."
            );
        }
    }

    @com.getcapacitor.annotation.ActivityCallback
    private void completeInstallationEnrollmentRequestExport(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {

        PendingInstallationEnrollmentExport pending =
            pendingInstallationEnrollmentExport;

        pendingInstallationEnrollmentExport =
            null;

        if (
            pending == null
        ) {
            resolveFailure(
                call,
                "FINORA Installation Enrollment Request export state is unavailable."
            );
            return;
        }

        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {
            JSObject cancelled =
                new JSObject();

            cancelled.put(
                "success",
                true
            );

            cancelled.put(
                "cancelled",
                true
            );

            call.resolve(
                cancelled
            );

            return;
        }

        try {

            android.net.Uri uri =
                result
                    .getData()
                    .getData();

            try (
                java.io.OutputStream output =
                    getContext()
                        .getContentResolver()
                        .openOutputStream(
                            uri,
                            "wt"
                        )
            ) {

                if (output == null) {
                    throw new IllegalStateException(
                        "Unable to open the selected FINORA Enrollment Request destination."
                    );
                }

                output.write(
                    pending.bytes
                );

                output.flush();
            }

            JSObject success =
                new JSObject();

            success.put(
                "success",
                true
            );

            success.put(
                "cancelled",
                false
            );

            success.put(
                "fileName",
                pending.fileName
            );

            success.put(
                "bytesWritten",
                pending.bytes.length
            );

            success.put(
                "requestId",
                pending.requestId
            );

            call.resolve(
                success
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to save the FINORA Installation Enrollment Request."
            );
        }
    }
    // ========================================================
    // OWNER WALLET RECHARGE REQUEST EXPORT
    // ========================================================

    private static final long
        OWNER_WALLET_REQUEST_MAX_SAFE_INTEGER =
            9_007_199_254_740_991L;

    private static final int
        OWNER_WALLET_REQUEST_MAX_FILE_BYTES =
            64 * 1024;


    private static final class OwnerWalletRequestExport {

        final byte[] bytes;
        final String fileName;
        final String requestId;
        final String paymentReference;

        OwnerWalletRequestExport(
            byte[] bytes,
            String fileName,
            String requestId,
            String paymentReference
        ) {
            this.bytes = bytes;
            this.fileName = fileName;
            this.requestId = requestId;
            this.paymentReference = paymentReference;
        }
    }


    private OwnerWalletRequestExport
        pendingOwnerWalletRequestExport;


    @PluginMethod
    public void exportWalletRechargeRequest(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }


        if (pendingOwnerWalletRequestExport != null) {

            resolveOwnerWalletExportFailure(
                call,
                "A FINORA Wallet Recharge Request export is already in progress."
            );

            return;
        }


        try {

            String sessionId =
                requireOwnerWalletText(
                    call.getString("sessionId"),
                    "FINORA session ID"
                );

            String paymentReference =
                requireOwnerWalletText(
                    call.getString("paymentReference"),
                    "Wallet Recharge payment reference"
                );

            String paymentMethod =
                requireOwnerWalletText(
                    call.getString("paymentMethod"),
                    "Wallet Recharge payment method"
                );

            String paymentSource =
                requireOwnerWalletText(
                    call.getString("paymentSource"),
                    "Wallet Recharge payment source"
                );


            Double rawAmount =
                call.getDouble("amountMinor");


            if (
                rawAmount == null ||
                !Double.isFinite(rawAmount.doubleValue()) ||
                rawAmount.doubleValue() <= 0.0d ||
                rawAmount.doubleValue() >
                    OWNER_WALLET_REQUEST_MAX_SAFE_INTEGER ||
                Math.rint(rawAmount.doubleValue()) !=
                    rawAmount.doubleValue()
            ) {

                throw new IllegalArgumentException(
                    "Wallet Recharge amountMinor must be a positive JavaScript-safe integer."
                );
            }


            long amountMinor =
                rawAmount.longValue();


            if (
                !ownerWalletPaymentMethodAllowed(paymentMethod) ||
                !ownerWalletPaymentSourceAllowed(paymentSource)
            ) {

                throw new IllegalArgumentException(
                    "Wallet Recharge payment method/source is invalid."
                );
            }


            if (loginSessionAuthority == null) {

                throw new IllegalStateException(
                    "FINORA login session authority is unavailable."
                );
            }


            FinoraBranchLoginSessionAuthority.SessionResult
                sessionResult =
                    loginSessionAuthority.validate(
                        sessionId
                    );


            if (
                sessionResult == null ||
                !sessionResult.success ||
                sessionResult.data == null
            ) {

                throw new IllegalStateException(
                    sessionResult != null &&
                    sessionResult.error != null
                        ? sessionResult.error
                        : "A valid FINORA login session is required."
                );
            }


            FinoraBranchLoginSessionAuthority.SessionView
                session =
                    sessionResult.data;


            if (
                !"REAL".equals(session.dataContext) ||
                !FinoraBranchLoginSessionAuthority
                    .ACCESS_MODE_ACTIVE
                    .equals(session.accessMode)
            ) {

                throw new IllegalStateException(
                    "Only an ACTIVE REAL FINORA session may export a Wallet Recharge Request."
                );
            }


            JSONObject controlPackage =
                readValidatedControlPackage();


            if (controlPackage == null) {

                throw new IllegalStateException(
                    "Validated FINORA Control State is unavailable."
                );
            }


            org.json.JSONArray profiles =
                controlPackage.optJSONArray(
                    "businessProfiles"
                );


            if (profiles == null) {

                throw new IllegalStateException(
                    "Trusted FINORA Business Profile is unavailable."
                );
            }


            JSONObject profile =
                null;


            for (
                int index = 0;
                index < profiles.length();
                index++
            ) {

                JSONObject candidate =
                    profiles.optJSONObject(
                        index
                    );


                if (candidate == null) {
                    continue;
                }


                if (
                    session.ownerId.equals(
                        candidate.optString("ownerId", "")
                    ) &&
                    session.businessId.equals(
                        candidate.optString("businessId", "")
                    ) &&
                    session.branchId.equals(
                        candidate.optString("branchId", "")
                    )
                ) {

                    if (profile != null) {

                        throw new IllegalStateException(
                            "Multiple trusted FINORA Business Profiles match the active branch."
                        );
                    }


                    profile =
                        candidate;
                }
            }


            if (profile == null) {

                throw new IllegalStateException(
                    "Trusted FINORA Business Profile does not match the active branch."
                );
            }


            String businessCode =
                requireOwnerWalletText(
                    profile.optString(
                        "businessCode",
                        null
                    ),
                    "FINORA businessCode"
                );

            String branchCode =
                requireOwnerWalletText(
                    profile.optString(
                        "branchCode",
                        null
                    ),
                    "FINORA branchCode"
                );


            FinoraInstallationBindingCrypto.PublicBinding
                binding =
                    installationBindingService.get();


            if (binding == null) {

                throw new IllegalStateException(
                    "FINORA Android installation binding is unavailable."
                );
            }
            /*
             * ANY-DEVICE WALLET REQUEST POLICY
             *
             * The authenticated FINORA branch session controls
             * ownerId / businessId / branchId.
             *
             * A fresh authorized device has its own native P-256
             * installation key. It MUST NOT be required to equal
             * the historical installation recorded in the trusted
             * Business Profile.
             *
             * The current native device key is still used below to
             * sign request integrity. This block only removes the
             * historical-device equality gate.
             */


            String requestId =
                "FINORA-WAL-REQ-" +
                ownerWalletSha256(
                    "WALLET_RECHARGE_REQUEST" +
                    "\u0000" +
                    session.ownerId +
                    "\u0000" +
                    session.businessId +
                    "\u0000" +
                    session.branchId +
                    "\u0000" +
                    paymentReference
                ).toUpperCase(
                    java.util.Locale.ROOT
                );


            String requestedAt =
                java.time.format.DateTimeFormatter
                    .ofPattern(
                        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
                    )
                    .withZone(
                        java.time.ZoneOffset.UTC
                    )
                    .format(
                        java.time.Instant.now()
                    );


            JSONObject scope =
                new JSONObject();

            scope.put(
                "ownerId",
                session.ownerId
            );

            scope.put(
                "businessId",
                session.businessId
            );

            scope.put(
                "branchId",
                session.branchId
            );


            JSONObject displayIdentity =
                new JSONObject();

            displayIdentity.put(
                "businessCode",
                businessCode
            );

            displayIdentity.put(
                "branchCode",
                branchCode
            );


            JSONObject installation =
                new JSONObject();

            installation.put(
                "installationId",
                binding.installationId
            );

            installation.put(
                "bindingKeyId",
                binding.bindingKeyId
            );

            installation.put(
                "fingerprintAlgorithm",
                "SHA-256"
            );

            installation.put(
                "publicKeyFingerprint",
                binding.publicKeyFingerprint
            );
            installation.put(
                "platform",
                "ANDROID"
            );
            installation.put(
                "algorithm",
                "ECDSA_P256_SHA256"
            );
            installation.put(
                "publicKeyFormat",
                binding.publicKeyFormat
            );
            installation.put(
                "publicKey",
                binding.publicKey
            );
            installation.put(
                "createdAt",
                binding.createdAt
            );
            installation.put(
                "schemaVersion",
                binding.schemaVersion
            );


            JSONObject payload =
                new JSONObject();

            payload.put(
                "purpose",
                "WALLET_RECHARGE_REQUEST"
            );

            payload.put(
                "requestId",
                requestId
            );

            payload.put(
                "paymentReference",
                paymentReference
            );

            payload.put(
                "scope",
                scope
            );

            payload.put(
                "displayIdentity",
                displayIdentity
            );

            payload.put(
                "installation",
                installation
            );

            payload.put(
                "amountMinor",
                amountMinor
            );

            payload.put(
                "currency",
                "INR"
            );

            payload.put(
                "paymentMethod",
                paymentMethod
            );

            payload.put(
                "paymentSource",
                paymentSource
            );

            payload.put(
                "requestedAt",
                requestedAt
            );

            payload.put(
                "schemaVersion",
                2
            );


            String canonicalPayload =
                FinoraCanonicalJson.canonicalize(
                    FinoraJsonBridge.toMap(
                        payload
                    )
                );


            String signatureValue =
                installationBindingService
                    .signEnrollment(
                        canonicalPayload
                    );


            byte[] signatureBytes =
                android.util.Base64.decode(
                    signatureValue,
                    android.util.Base64.DEFAULT
                );


            if (signatureBytes.length != 64) {

                throw new IllegalStateException(
                    "FINORA Wallet Recharge Request signature is not canonical IEEE-P1363."
                );
            }


            JSONObject signature =
                new JSONObject();

            signature.put(
                "algorithm",
                "ECDSA_P256_SHA256"
            );

            signature.put(
                "encoding",
                "IEEE_P1363"
            );

            signature.put(
                "canonicalization",
                "FINORA_CANONICAL_JSON_V1"
            );

            signature.put(
                "bindingKeyId",
                binding.bindingKeyId
            );

            signature.put(
                "value",
                signatureValue
            );


            FinoraBranchCertificationCryptoValidator.Material walletBranchCertificationMaterial =
                FinoraWalletBranchCertificationSessionAuthority.require(
                    session.ownerId,
                    session.businessId,
                    session.branchId
                );

            FinoraWalletBranchCertificationSigner.SignedValue branchCertificationSignedValue =
                FinoraWalletBranchCertificationSigner.sign(
                    canonicalPayload,
                    walletBranchCertificationMaterial
                );

            JSONObject branchCertificationSignature = new JSONObject();
            branchCertificationSignature.put(
                "algorithm",
                branchCertificationSignedValue.algorithm
            );
            branchCertificationSignature.put(
                "encoding",
                branchCertificationSignedValue.encoding
            );
            branchCertificationSignature.put(
                "canonicalization",
                branchCertificationSignedValue.canonicalization
            );
            branchCertificationSignature.put(
                "keyId",
                branchCertificationSignedValue.keyId
            );
            branchCertificationSignature.put(
                "value",
                branchCertificationSignedValue.value
            );

            JSONObject signedRequest =
                new JSONObject();

            signedRequest.put(
                "payload",
                payload
            );

            signedRequest.put(
                "signature",
                signature
            );

            signedRequest.put(
                "branchCertificationSignature",
                branchCertificationSignature
            );
            signedRequest.put(
                "schemaVersion",
                2
            );


            JSONObject file =
                new JSONObject();

            file.put(
                "format",
                "FINORA_WALLET_RECHARGE_REQUEST_V2"
            );

            file.put(
                "request",
                signedRequest
            );

            file.put(
                "schemaVersion",
                2
            );


            byte[] bytes =
                file.toString()
                    .getBytes(
                        java.nio.charset.StandardCharsets.UTF_8
                    );


            if (
                bytes.length >
                    OWNER_WALLET_REQUEST_MAX_FILE_BYTES
            ) {

                throw new IllegalStateException(
                    "FINORA Wallet Recharge Request exceeds the maximum file size."
                );
            }


            String fileName =
                createOwnerWalletRequestFileName(
                    businessCode,
                    branchCode,
                    paymentMethod,
                    amountMinor,
                    requestId
                );


            pendingOwnerWalletRequestExport =
                new OwnerWalletRequestExport(
                    bytes,
                    fileName,
                    requestId,
                    paymentReference
                );


            android.content.Intent intent =
                new android.content.Intent(
                    android.content.Intent.ACTION_CREATE_DOCUMENT
                );

            intent.addCategory(
                android.content.Intent.CATEGORY_OPENABLE
            );

            intent.setType(
                "application/octet-stream"
            );

            intent.putExtra(
                android.content.Intent.EXTRA_TITLE,
                fileName
            );

            intent.addFlags(
                android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
                android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
            );


            startActivityForResult(
                call,
                intent,
                "ownerWalletRequestExportSelected"
            );

        } catch (Exception error) {

            pendingOwnerWalletRequestExport =
                null;

            resolveOwnerWalletExportFailure(
                call,
                ownerWalletErrorMessage(
                    error,
                    "Unable to prepare the FINORA Wallet Recharge Request."
                )
            );
        }
    }


    @com.getcapacitor.annotation.ActivityCallback
    private void ownerWalletRequestExportSelected(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {

        OwnerWalletRequestExport pending =
            pendingOwnerWalletRequestExport;

        pendingOwnerWalletRequestExport =
            null;


        if (call == null) {
            return;
        }


        if (pending == null) {

            resolveOwnerWalletExportFailure(
                call,
                "FINORA Wallet Recharge Request export session is unavailable."
            );

            return;
        }


        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK
        ) {

            JSObject cancelled =
                new JSObject();

            cancelled.put(
                "success",
                true
            );

            cancelled.put(
                "cancelled",
                true
            );

            call.resolve(
                cancelled
            );

            return;
        }


        try {

            android.content.Intent data =
                result.getData();

            android.net.Uri uri =
                data == null
                    ? null
                    : data.getData();


            if (uri == null) {

                throw new IllegalStateException(
                    "Android did not return a Wallet Recharge Request destination."
                );
            }


            java.io.OutputStream output =
                getContext()
                    .getContentResolver()
                    .openOutputStream(
                        uri,
                        "wt"
                    );


            if (output == null) {

                throw new IllegalStateException(
                    "Wallet Recharge Request destination could not be opened."
                );
            }


            try {

                output.write(
                    pending.bytes
                );

                output.flush();

            } finally {

                output.close();
            }


            JSObject success =
                new JSObject();

            success.put(
                "success",
                true
            );

            success.put(
                "cancelled",
                false
            );

            success.put(
                "fileName",
                pending.fileName
            );

            success.put(
                "bytesWritten",
                pending.bytes.length
            );

            success.put(
                "requestId",
                pending.requestId
            );

            success.put(
                "paymentReference",
                pending.paymentReference
            );


            call.resolve(
                success
            );

        } catch (Exception error) {

            resolveOwnerWalletExportFailure(
                call,
                ownerWalletErrorMessage(
                    error,
                    "Unable to save the FINORA Wallet Recharge Request."
                )
            );
        }
    }


    private static void resolveOwnerWalletExportFailure(
        PluginCall call,
        String error
    ) {

        JSObject response =
            new JSObject();

        response.put(
            "success",
            false
        );

        response.put(
            "error",
            error
        );

        call.resolve(
            response
        );
    }


    private static String ownerWalletErrorMessage(
        Exception error,
        String fallback
    ) {

        if (
            error != null &&
            error.getMessage() != null &&
            !error.getMessage()
                .trim()
                .isEmpty()
        ) {

            return error
                .getMessage()
                .trim();
        }


        return fallback;
    }


    private static String requireOwnerWalletText(
        String value,
        String label
    ) {

        String normalized =
            value == null
                ? ""
                : value.trim();


        if (normalized.isEmpty()) {

            throw new IllegalArgumentException(
                label +
                " is required."
            );
        }


        return normalized;
    }


    private static String ownerWalletSha256(
        String value
    ) throws Exception {

        byte[] bytes =
            java.security.MessageDigest
                .getInstance(
                    "SHA-256"
                )
                .digest(
                    value.getBytes(
                        java.nio.charset.StandardCharsets.UTF_8
                    )
                );


        StringBuilder output =
            new StringBuilder(
                bytes.length * 2
            );


        for (byte item : bytes) {

            output.append(
                String.format(
                    java.util.Locale.ROOT,
                    "%02x",
                    item & 0xff
                )
            );
        }


        return output.toString();
    }


    private static boolean ownerWalletPaymentMethodAllowed(
        String value
    ) {

        return
            "UPI".equals(value) ||
            "PHONEPE".equals(value) ||
            "GOOGLE_PAY".equals(value) ||
            "PAYTM".equals(value) ||
            "RAZORPAY".equals(value) ||
            "BANK_TRANSFER".equals(value) ||
            "OTHER".equals(value);
    }


    private static boolean ownerWalletPaymentSourceAllowed(
        String value
    ) {

        return
            "PHONEPE".equals(value) ||
            "RAZORPAY".equals(value) ||
            "UPI".equals(value) ||
            "GOOGLE_PAY".equals(value) ||
            "PAYTM".equals(value) ||
            "BANK_TRANSFER".equals(value) ||
            "MANUAL".equals(value);
    }


    private static String createOwnerWalletRequestFileName(
        String businessCode,
        String branchCode,
        String paymentMethod,
        long amountMinor,
        String requestId
    ) {

        return (
            "FIN-WAL-REQ-" +
            ownerWalletBusinessToken(
                businessCode
            ) +
            "-" +
            ownerWalletBranchToken(
                branchCode
            ) +
            "-" +
            ownerWalletPaymentToken(
                paymentMethod
            ) +
            "-" +
            ownerWalletAmountToken(
                amountMinor
            ) +
            "-" +
            ownerWalletRequestToken(
                requestId
            ) +
            "_" +
            new java.text.SimpleDateFormat(
          "dd-MM-yyyy_HH-mm",
                java.util.Locale.US
            ).format(
                new java.util.Date()
            ) +
            ".finora"
        );
    }


    private static String ownerWalletBusinessToken(
        String value
    ) {

        String token =
            value
                .trim()
                .toUpperCase(
                    java.util.Locale.ROOT
                )
                .replaceAll(
                    "[^A-Z0-9]",
                    ""
                );


        if (token.length() > 16) {

            token =
                token.substring(
                    0,
                    16
                );
        }


        return token.isEmpty()
            ? "BUS"
            : token;
    }


    private static String ownerWalletBranchToken(
        String value
    ) {

        String normalized =
            value
                .trim()
                .toUpperCase(
                    java.util.Locale.ROOT
                );


        String digits =
            normalized.replaceAll(
                "[^0-9]",
                ""
            );


        if (!digits.isEmpty()) {

            while (digits.length() < 3) {

                digits =
                    "0" +
                    digits;
            }


            String token =
                "BR" +
                digits;


            return token.length() > 18
                ? token.substring(
                    0,
                    18
                )
                : token;
        }


        String fallback =
            normalized.replaceAll(
                "[^A-Z0-9]",
                ""
            );


        if (fallback.length() > 16) {

            fallback =
                fallback.substring(
                    0,
                    16
                );
        }


        return fallback.isEmpty()
            ? "BRANCH"
            : fallback;
    }


    private static String ownerWalletPaymentToken(
        String value
    ) {

        String token =
            value
                .trim()
                .toUpperCase(
                    java.util.Locale.ROOT
                )
                .replaceAll(
                    "[^A-Z0-9]",
                    ""
                );


        return token.length() > 20
            ? token.substring(
                0,
                20
            )
            : token;
    }


    private static String ownerWalletAmountToken(
        long amountMinor
    ) {

        long whole =
            amountMinor /
            100L;

        long paise =
            amountMinor %
            100L;


        if (paise == 0L) {

            return Long.toString(
                whole
            );
        }


        return (
            Long.toString(
                whole
            ) +
            "P" +
            String.format(
                java.util.Locale.ROOT,
                "%02d",
                paise
            )
        );
    }


    private static String ownerWalletRequestToken(
        String requestId
    ) {

        String prefix =
            "FINORA-WAL-REQ-";


        String digest =
            requestId.startsWith(
                prefix
            )
                ? requestId.substring(
                    prefix.length()
                )
                : requestId;


        digest =
            digest
                .toUpperCase(
                    java.util.Locale.ROOT
                )
                .replaceAll(
                    "[^A-F0-9]",
                    ""
                );


        if (digest.isEmpty()) {

            throw new IllegalArgumentException(
                "FINORA Wallet Recharge requestId token is invalid."
            );
        }


        return digest.substring(
            0,
            Math.min(
                6,
                digest.length()
            )
        );
    }

    /**
     * One-time recipient operational trust bootstrap.
     *
     * SECURITY:
     *
     * - The supplied public signing key is NOT trusted on its own.
     * - expectedPublicKeyFingerprint must be supplied through an
     *   independent operator-authenticated channel.
     * - Existing recipient trust cannot be replaced here.
     * - The production bootstrap service validates P-256 SPKI,
     *   canonical signingKeyId, ACTIVE status and fingerprint.
     * - No DONE / CONTROL_BUNDLE package is accepted as trust
     *   authority by this method.
     */
    
    // ========================================================
    // INSTALLATION ENROLLMENT RESPONSE IMPORT
    // ========================================================

    @PluginMethod
    public void importInstallationEnrollmentResponse(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        String expectedFingerprint =
            normalizeRequiredString(
                call.getString(
                    "expectedControlCenterPublicKeyFingerprint"
                )
            );

        if (expectedFingerprint == null) {

            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                "FINORA independently confirmed Control Center public-key fingerprint is required."
            );

            call.resolve(
                response
            );

            return;
        }

        try {

            android.content.Intent intent =
                new android.content.Intent(
                    android.content.Intent.ACTION_OPEN_DOCUMENT
                );

            intent.addCategory(
                android.content.Intent.CATEGORY_OPENABLE
            );

            intent.setType(
                "application/octet-stream"
            );

            intent.addFlags(
                android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
            );

            startActivityForResult(
                call,
                intent,
                "installationEnrollmentResponseSelected"
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to open the FINORA Installation Enrollment Response selector."
            );
        }
    }

    @com.getcapacitor.annotation.ActivityCallback
    private void installationEnrollmentResponseSelected(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {

        if (call == null) {
            return;
        }

        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {

            JSObject cancelled =
                new JSObject();

            cancelled.put(
                "success",
                true
            );

            cancelled.put(
                "cancelled",
                true
            );

            call.resolve(
                cancelled
            );

            return;
        }

        try {

            String expectedFingerprint =
                normalizeRequiredString(
                    call.getString(
                        "expectedControlCenterPublicKeyFingerprint"
                    )
                );

            if (expectedFingerprint == null) {
                throw new IllegalStateException(
                    "FINORA independently confirmed Control Center fingerprint is unavailable."
                );
            }

            android.net.Uri uri =
                result
                    .getData()
                    .getData();

            java.io.InputStream input =
                getContext()
                    .getContentResolver()
                    .openInputStream(
                        uri
                    );

            if (input == null) {
                throw new IllegalStateException(
                    "FINORA Installation Enrollment Response source could not be opened."
                );
            }

            java.io.ByteArrayOutputStream buffer =
                new java.io.ByteArrayOutputStream();

            byte[] chunk =
                new byte[4096];

            int total =
                0;

            try {

                while (true) {

                    int read =
                        input.read(
                            chunk
                        );

                    if (read < 0) {
                        break;
                    }

                    total +=
                        read;

                    if (total > 262144) {
                        throw new IllegalStateException(
                            "FINORA Installation Enrollment Response exceeds the maximum allowed size."
                        );
                    }

                    buffer.write(
                        chunk,
                        0,
                        read
                    );
                }

            } finally {

                input.close();
            }

            byte[] bytes =
                buffer.toByteArray();

            if (bytes.length == 0) {
                throw new IllegalStateException(
                    "FINORA Installation Enrollment Response is empty."
                );
            }

            org.json.JSONObject file =
                new org.json.JSONObject(
                    new String(
                        bytes,
                        java.nio.charset.StandardCharsets.UTF_8
                    )
                );

            FinoraInstallationEnrollmentImportService.Result imported =
                FinoraInstallationEnrollmentImportService.apply(
                    getContext(),
                    file,
                    bytes,
                    expectedFingerprint
                );

            JSObject data =
                new JSObject();

            data.put(
                "responseId",
                imported.responseId
            );

            data.put(
                "requestId",
                imported.requestId
            );

            data.put(
                "ownerId",
                imported.ownerId
            );

            data.put(
                "businessId",
                imported.businessId
            );

            data.put(
                "branchId",
                imported.branchId
            );

            data.put(
                "businessCode",
                imported.businessCode
            );

            data.put(
                "branchCode",
                imported.branchCode
            );

            data.put(
                "installationId",
                imported.installationId
            );

            data.put(
                "controlCenterPublicKeyFingerprint",
                imported.controlCenterFingerprint
            );

            JSObject response =
                new JSObject();

            response.put(
                "success",
                true
            );

            response.put(
                "cancelled",
                false
            );

            response.put(
                "data",
                data
            );

            /*
             * Preserve the full nested data object while also
             * matching the renderer bridge's top-level metadata
             * contract used by Electron.
             */
            response.put(
                "responseId",
                imported.responseId
            );

            response.put(
                "requestId",
                imported.requestId
            );

            response.put(
                "ownerId",
                imported.ownerId
            );

            response.put(
                "businessId",
                imported.businessId
            );

            response.put(
                "branchId",
                imported.branchId
            );

            response.put(
                "businessCode",
                imported.businessCode
            );

            response.put(
                "branchCode",
                imported.branchCode
            );

            response.put(
                "installationId",
                imported.installationId
            );

            response.put(
                "controlCenterPublicKeyFingerprint",
                imported.controlCenterFingerprint
            );

            call.resolve(
                response
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to import the FINORA Installation Enrollment Response."
            );
        }
    }

@PluginMethod
    public void bootstrapRecipientOperationalTrust(
        PluginCall call
    ) {
        if (call == null) {
            return;
        }

        try {
            String issuerId =
                normalizeRequiredString(
                    call.getString(
                        "issuerId"
                    )
                );

            String signingKeyId =
                normalizeRequiredString(
                    call.getString(
                        "signingKeyId"
                    )
                );

            String publicKey =
                normalizeRequiredString(
                    call.getString(
                        "publicKey"
                    )
                );

            String validFrom =
                normalizeRequiredString(
                    call.getString(
                        "validFrom"
                    )
                );

            String expectedPublicKeyFingerprint =
                normalizeRequiredString(
                    call.getString(
                        "expectedPublicKeyFingerprint"
                    )
                );

            if (
                issuerId == null ||
                signingKeyId == null ||
                publicKey == null ||
                validFrom == null ||
                expectedPublicKeyFingerprint == null
            ) {
                JSObject response =
                    new JSObject();

                response.put(
                    "success",
                    false
                );

                response.put(
                    "error",
                    "FINORA recipient trust bootstrap requires issuerId, signingKeyId, publicKey, validFrom and an independently confirmed public-key fingerprint."
                );

                call.resolve(
                    response
                );

                return;
            }

            FinoraRecipientTrustState.TrustedKeyRecord
                trustedKey =
                    new FinoraRecipientTrustState
                        .TrustedKeyRecord(
                            issuerId,
                            signingKeyId,
                            "ECDSA_P256_SHA256",
                            "SPKI_DER_BASE64",
                            publicKey,
                            FinoraRecipientTrustState
                                .STATUS_ACTIVE,
                            validFrom,
                            null
                        );

            FinoraRecipientTrustBootstrapService
                bootstrapService =
                    new FinoraRecipientTrustBootstrapService(
                        new FinoraRecipientTrustStore(
                            getContext()
                        )
                    );

            FinoraRecipientTrustBootstrapService.Result
                result =
                    bootstrapService.bootstrap(
                        new FinoraRecipientTrustBootstrapService
                            .Request(
                                trustedKey,
                                expectedPublicKeyFingerprint
                            )
                    );

            JSObject response =
                new JSObject();

            response.put(
                "success",
                result != null &&
                    result.success
            );

            if (
                result != null &&
                result.success &&
                result.data != null
            ) {
                JSObject data =
                    new JSObject();

                data.put(
                    "issuerId",
                    result.data.issuerId
                );

                data.put(
                    "signingKeyId",
                    result.data.signingKeyId
                );

                data.put(
                    "publicKeyFingerprint",
                    result.data.publicKeyFingerprint
                );

                response.put(
                    "data",
                    data
                );
            }
            else {
                response.put(
                    "error",
                    result != null &&
                        result.error != null
                            ? result.error
                            : "FINORA recipient operational trust bootstrap failed."
                );
            }

            call.resolve(
                response
            );
        }
        catch (Exception error) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                error.getMessage() != null
                    ? error.getMessage()
                    : "FINORA recipient operational trust bootstrap failed."
            );

            call.resolve(
                response
            );
        }
    }
    /*
     * RELEASE-PINNED RECIPIENT TRUST
     *
     * The signing public key and independently confirmed
     * fingerprint below are release trust anchors.
     *
     * The imported DONE package is NOT used to establish trust.
     * The production bootstrap service still validates:
     *
     * - P-256 SPKI public key
     * - SHA-256 fingerprint
     * - canonical signingKeyId
     * - ACTIVE initial key policy
     *
     * Existing recipient trust cannot be replaced here.
     */
    @PluginMethod
    public void bootstrapPinnedRecipientOperationalTrust(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        try {
            FinoraRecipientTrustState.TrustedKeyRecord
                trustedKey =
                    new FinoraRecipientTrustState
                        .TrustedKeyRecord(
                            "FINORA-CC-dc30c0f4-7803-4a7c-ba30-af9f01d9e89d",
                            "FINORA-KEY-6384C74DCF2F1A9232ECE849",
                            "ECDSA_P256_SHA256",
                            "SPKI_DER_BASE64",
                            "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEpN5+8+7gNeYB2RyUS2N4wORqsaKRJinBB9LjI2S4sDGlLRov61gHXMDzGxS1W7zf1lHmMfHJ4DBztG9dSQwvoA==",
                            FinoraRecipientTrustState.STATUS_ACTIVE,
                            "2026-09-06T14:32:24.118Z",
                            null
                        );

            FinoraRecipientTrustBootstrapService
                bootstrapService =
                    new FinoraRecipientTrustBootstrapService(
                        new FinoraRecipientTrustStore(
                            getContext()
                        )
                    );

            FinoraRecipientTrustBootstrapService.Result
                result =
                    bootstrapService.bootstrap(
                        new FinoraRecipientTrustBootstrapService
                            .Request(
                                trustedKey,
                                "6384c74dcf2f1a9232ece849bea73f10adf8ef5b2614837e5647de2f135b7e81"
                            )
                    );

            JSObject response =
                new JSObject();

            response.put(
                "success",
                result != null &&
                    result.success
            );

            if (
                result == null ||
                !result.success
            ) {
                response.put(
                    "error",
                    result != null &&
                        result.error != null
                            ? result.error
                            : "FINORA signed recharge trust initialization failed."
                );
            }

            call.resolve(
                response
            );
        }
        catch (Exception error) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                error.getMessage() != null
                    ? error.getMessage()
                    : "FINORA signed recharge trust initialization failed."
            );

            call.resolve(
                response
            );
        }
    }

    @PluginMethod
    public void importAndBootstrapRecipientOperationalTrust(
        PluginCall call
    ) {

        if (call == null) {
            return;
        }

        String expectedFingerprint =
            normalizeRequiredString(
                call.getString(
                    "expectedPublicKeyFingerprint"
                )
            );

        if (
            expectedFingerprint == null ||
            !expectedFingerprint.matches(
                "^[0-9a-f]{64}$"
            )
        ) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                "FINORA recipient trust pairing requires the independently confirmed 64-character lowercase SHA-256 fingerprint shown by the unlocked Control Center."
            );

            call.resolve(
                response
            );

            return;
        }

        try {
            android.content.Intent intent =
                new android.content.Intent(
                    android.content.Intent.ACTION_OPEN_DOCUMENT
                );

            intent.addCategory(
                android.content.Intent.CATEGORY_OPENABLE
            );

            intent.setType(
                "application/json"
            );

            intent.addFlags(
                android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
            );

            startActivityForResult(
                call,
                intent,
                "recipientTrustRecordSelected"
            );
        }
        catch (Exception error) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                error.getMessage() != null
                    ? error.getMessage()
                    : "Unable to open the FINORA recipient trust-record selector."
            );

            call.resolve(
                response
            );
        }
    }


    @com.getcapacitor.annotation.ActivityCallback
    private void recipientTrustRecordSelected(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {

        if (call == null) {
            return;
        }

        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK
        ) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                true
            );

            response.put(
                "cancelled",
                true
            );

            call.resolve(
                response
            );

            return;
        }

        String expectedFingerprint =
            normalizeRequiredString(
                call.getString(
                    "expectedPublicKeyFingerprint"
                )
            );

        if (
            expectedFingerprint == null ||
            !expectedFingerprint.matches(
                "^[0-9a-f]{64}$"
            )
        ) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "error",
                "FINORA recipient trust pairing fingerprint is invalid."
            );

            call.resolve(
                response
            );

            return;
        }

        try {
            android.content.Intent resultData =
                result.getData();

            android.net.Uri uri =
                resultData == null
                    ? null
                    : resultData.getData();

            if (uri == null) {
                throw new IllegalStateException(
                    "FINORA recipient trust-record import returned no source file."
                );
            }

            java.io.InputStream input =
                getContext()
                    .getContentResolver()
                    .openInputStream(
                        uri
                    );

            if (input == null) {
                throw new IllegalStateException(
                    "FINORA recipient trust-record source could not be opened."
                );
            }

            java.io.ByteArrayOutputStream buffer =
                new java.io.ByteArrayOutputStream();

            byte[] chunk =
                new byte[4096];

            int total =
                0;

            try {
                while (true) {
                    int read =
                        input.read(
                            chunk
                        );

                    if (read < 0) {
                        break;
                    }

                    total +=
                        read;

                    if (total > 65536) {
                        throw new IllegalStateException(
                            "FINORA recipient trust record exceeds the maximum allowed size."
                        );
                    }

                    buffer.write(
                        chunk,
                        0,
                        read
                    );
                }
            }
            finally {
                java.util.Arrays.fill(
                    chunk,
                    (byte) 0
                );

                input.close();
            }

            String serialized =
                new String(
                    buffer.toByteArray(),
                    java.nio.charset.StandardCharsets.UTF_8
                );

            JSONObject record =
                new JSONObject(
                    serialized
                );

            if (
                record.optInt(
                    "schemaVersion",
                    -1
                ) != 1 ||
                !"ECDSA_P256_SHA256".equals(
                    record.optString(
                        "algorithm",
                        ""
                    )
                ) ||
                !"SPKI_DER_BASE64".equals(
                    record.optString(
                        "format",
                        ""
                    )
                ) ||
                !"SHA-256".equals(
                    record.optString(
                        "fingerprintAlgorithm",
                        ""
                    )
                ) ||
                !"ACTIVE".equals(
                    record.optString(
                        "status",
                        ""
                    )
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Control Center trust record is invalid."
                );
            }

            String embeddedFingerprint =
                normalizeRequiredString(
                    record.optString(
                        "publicKeyFingerprint",
                        null
                    )
                );

            if (
                embeddedFingerprint == null ||
                !expectedFingerprint.equals(
                    embeddedFingerprint
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Control Center trust-record fingerprint does not match the independently confirmed fingerprint."
                );
            }

            String issuerId =
                normalizeRequiredString(
                    record.getString(
                        "issuerId"
                    )
                );

            String signingKeyId =
                normalizeRequiredString(
                    record.getString(
                        "signingKeyId"
                    )
                );

            String publicKey =
                normalizeRequiredString(
                    record.getString(
                        "publicKey"
                    )
                );

            String validFrom =
                normalizeRequiredString(
                    record.optString(
                        "validFrom",
                        record.optString(
                            "createdAt",
                            null
                        )
                    )
                );

            if (
                issuerId == null ||
                signingKeyId == null ||
                publicKey == null ||
                validFrom == null
            ) {
                throw new IllegalStateException(
                    "FINORA Control Center trust record is incomplete."
                );
            }

            FinoraRecipientTrustState.TrustedKeyRecord
                trustedKey =
                    new FinoraRecipientTrustState
                        .TrustedKeyRecord(
                            issuerId,
                            signingKeyId,
                            "ECDSA_P256_SHA256",
                            "SPKI_DER_BASE64",
                            publicKey,
                            FinoraRecipientTrustState
                                .STATUS_ACTIVE,
                            validFrom,
                            null
                        );

            FinoraRecipientTrustBootstrapService
                bootstrapService =
                    new FinoraRecipientTrustBootstrapService(
                        new FinoraRecipientTrustStore(
                            getContext()
                        )
                    );

            FinoraRecipientTrustBootstrapService.Result
                bootstrapResult =
                    bootstrapService.bootstrap(
                        new FinoraRecipientTrustBootstrapService
                            .Request(
                                trustedKey,
                                expectedFingerprint
                            )
                    );

            JSObject response =
                new JSObject();

            response.put(
                "success",
                bootstrapResult != null &&
                    bootstrapResult.success
            );

            response.put(
                "cancelled",
                false
            );

            if (
                bootstrapResult == null ||
                !bootstrapResult.success
            ) {
                response.put(
                    "error",
                    bootstrapResult != null &&
                        bootstrapResult.error != null
                            ? bootstrapResult.error
                            : "FINORA recipient operational trust bootstrap failed."
                );
            }

            call.resolve(
                response
            );
        }
        catch (Exception error) {
            JSObject response =
                new JSObject();

            response.put(
                "success",
                false
            );

            response.put(
                "cancelled",
                false
            );

            response.put(
                "error",
                error.getMessage() != null
                    ? error.getMessage()
                    : "FINORA recipient trust-record import failed."
            );

            call.resolve(
                response
            );
        }
    }

    @PluginMethod
    public void getInstallation(
        PluginCall call
    ) {
        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {
                resolveSuccess(
                    call
                );

                return;
            }

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (installation == null) {
                resolveSuccess(
                    call
                );

                return;
            }

            JSObject result =
                createSuccessResult();

            result.put(
                "data",
                installation
            );

            call.resolve(
                result
            );
        } catch (Exception error) {
            resolveFailure(
                call,
                error,
                "Unable to read FINORA installation identity."
            );
        }
    }

    // ========================================================
    // FIND BRANCH ACTIVATION
    // ========================================================

    /**
     * Find activation state for one Owner / Business / Branch.
     */
    @PluginMethod
    public void findBranchActivation(
        PluginCall call
    ) {
        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        if (
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {
            resolveFailure(
                call,
                "Owner ID, Business ID and Branch ID are required."
            );

            return;
        }

        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {
                resolveSuccess(
                    call
                );

                return;
            }

            JSONArray activations =
                controlPackage.getJSONArray(
                    "activations"
                );

            android.util.Log.i(
                "FINORA_ACTIVATION_DIAG",
                "REQUEST owner=" + ownerId +
                " business=" + businessId +
                " branch=" + branchId +
                " activationCount=" + activations.length()
            );

            JSONArray appliedPackages =
                controlPackage.optJSONArray(
                    "appliedControlPackages"
                );

            if (appliedPackages != null) {
                for (
                    int appliedIndex = 0;
                    appliedIndex < appliedPackages.length();
                    appliedIndex++
                ) {
                    JSONObject applied =
                        appliedPackages.optJSONObject(
                            appliedIndex
                        );

                    if (
                        applied != null &&
                        "BRANCH_ACTIVATION".equals(
                            applied.optString(
                                "purpose",
                                ""
                            )
                        )
                    ) {
                        android.util.Log.i(
                            "FINORA_ACTIVATION_DIAG",
                            "LEDGER package=" +
                                applied.optString("packageId", "") +
                            " owner=" +
                                applied.optString("ownerId", "") +
                            " business=" +
                                applied.optString("businessId", "") +
                            " branch=" +
                                applied.optString("branchId", "") +
                            " installation=" +
                                applied.optString("installationId", "") +
                            " sequence=" +
                                applied.optLong("sequence", -1L)
                        );
                    }
                }
            }

            for (
                int index = 0;
                index < activations.length();
                index++
            ) {
                JSONObject activation =
                    activations.getJSONObject(
                        index
                    );

                android.util.Log.i(
                    "FINORA_ACTIVATION_DIAG",
                    "ACTIVATION index=" + index +
                    " activationId=" +
                        activation.optString("activationId", "") +
                    " owner=" +
                        activation.optString("ownerId", "") +
                    " business=" +
                        activation.optString("businessId", "") +
                    " branch=" +
                        activation.optString("branchId", "") +
                    " status=" +
                        activation.optString("status", "")
                );

                if (
                    ownerId.equals(
                        activation.getString(
                            "ownerId"
                        )
                    ) &&
                    businessId.equals(
                        activation.getString(
                            "businessId"
                        )
                    ) &&
                    branchId.equals(
                        activation.getString(
                            "branchId"
                        )
                    )
                ) {
                    JSObject result =
                        createSuccessResult();

                    result.put(
                        "data",
                        activation
                    );

                    call.resolve(
                        result
                    );

                    return;
                }
            }

            resolveSuccess(
                call
            );
        } catch (Exception error) {
            resolveFailure(
                call,
                error,
                "Unable to read FINORA branch activation."
            );
        }
    }

        // ========================================================
    // FIND BRANCH ACCESS GRANT
    // ========================================================
    // FIND BUSINESS PROFILE
    // ========================================================

    /**
     * Read the signed FINORA Business / Branch Profile for one
     * exact Owner / Business / Branch scope.
     *
     * SECURITY:
     *
     * - READ ONLY.
     * - No profile creation.
     * - No profile mutation.
     * - No signed package apply authority.
     * - No signing authority.
     * - Scope must match the installed branch.
     * - Persisted native-binding metadata must match the current
     *   AndroidKeyStore-backed installation binding.
     * - Renderer receives only sanitized profile fields.
     */
    @PluginMethod
    public void findBusinessProfile(
        PluginCall call
    ) {

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        if (
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {

            resolveFailure(
                call,
                "Owner ID, Business ID and Branch ID are required."
            );

            return;
        }


        try {

            // ------------------------------------------------
            // AUTHORITATIVE ENCRYPTED CONTROL STATE
            // ------------------------------------------------

            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // INSTALLED BRANCH SCOPE
            // ------------------------------------------------

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation == null ||
                !isValidInstallation(
                    installation
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is required before reading the Business Profile."
                );

                return;
            }

            String installationId =
                normalizeRequiredString(
                    installation.optString(
                        "installationId",
                        null
                    )
                );

            String installedOwnerId =
                normalizeRequiredString(
                    installation.optString(
                        "ownerId",
                        null
                    )
                );

            String installedBusinessId =
                normalizeRequiredString(
                    installation.optString(
                        "businessId",
                        null
                    )
                );

            String installedBranchId =
                normalizeRequiredString(
                    installation.optString(
                        "branchId",
                        null
                    )
                );

            if (
                installationId == null ||
                installedOwnerId == null ||
                installedBusinessId == null ||
                installedBranchId == null
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is invalid."
                );

                return;
            }

            if (
                !ownerId.equals(
                    installedOwnerId
                ) ||
                !businessId.equals(
                    installedBusinessId
                ) ||
                !branchId.equals(
                    installedBranchId
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA Business Profile request does not match the installed branch."
                );

                return;
            }

            // ------------------------------------------------
            // SIMPLE PORTABILITY
            //
            // The signed installation record remains evidence
            // for the provisioned branch, but current Android
            // device identity is not an ordinary login or
            // Business Profile authorization gate.
            //
            // Exact Owner / Business / Branch scope remains
            // mandatory below.
            // ------------------------------------------------


            // ------------------------------------------------
            // LEGACY STORE WITHOUT BUSINESS PROFILE
            // ------------------------------------------------

            JSONArray businessProfiles =
                controlPackage.optJSONArray(
                    "businessProfiles"
                );

            if (businessProfiles == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // EXACT PROFILE LOOKUP
            // ------------------------------------------------

            for (
                int index = 0;
                index < businessProfiles.length();
                index++
            ) {

                JSONObject profile =
                    businessProfiles.getJSONObject(
                        index
                    );

                boolean scopeMatches =
                    ownerId.equals(
                        profile.getString(
                            "ownerId"
                        )
                    ) &&
                    businessId.equals(
                        profile.getString(
                            "businessId"
                        )
                    ) &&
                    branchId.equals(
                        profile.getString(
                            "branchId"
                        )
                    );

                if (!scopeMatches) {
                    continue;
                }

                // --------------------------------------------
                // HISTORICAL BINDING EVIDENCE
                //
                // installationId / bindingKeyId / fingerprint
                // fields remain signed historical evidence.
                //
                // They are deliberately not compared with the
                // current Android device for ordinary portable
                // authentication or Business Profile loading.
                // --------------------------------------------


                // --------------------------------------------
                // OPTIONAL INSTALLATION NUMBERING CODES
                // --------------------------------------------

                String installedBusinessCode =
                    normalizeRequiredString(
                        installation.optString(
                            "businessCode",
                            null
                        )
                    );

                String installedBranchCode =
                    normalizeRequiredString(
                        installation.optString(
                            "branchCode",
                            null
                        )
                    );

                String profileBusinessCode =
                    normalizeRequiredString(
                        profile.optString(
                            "businessCode",
                            null
                        )
                    );

                String profileBranchCode =
                    normalizeRequiredString(
                        profile.optString(
                            "branchCode",
                            null
                        )
                    );

                if (
                    (
                        installedBusinessCode == null
                    ) !=
                    (
                        installedBranchCode == null
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA installation numbering-code state is inconsistent."
                    );

                    return;
                }

                if (
                    installedBusinessCode != null &&
                    (
                        !installedBusinessCode.equals(
                            profileBusinessCode
                        ) ||
                        !installedBranchCode.equals(
                            profileBranchCode
                        )
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA Business Profile numbering codes do not match the installation identity."
                    );

                    return;
                }


                // --------------------------------------------
                // SANITIZED READ-ONLY RENDERER VIEW
                //
                // Deliberately excludes:
                //
                // installationId
                // bindingKeyId
                // fingerprintAlgorithm
                // publicKeyFingerprint
                // --------------------------------------------

                JSObject data =
                    new JSObject();

                data.put(
                    "profileId",
                    profile.getString(
                        "profileId"
                    )
                );

                data.put(
                    "ownerId",
                    profile.getString(
                        "ownerId"
                    )
                );

                data.put(
                    "businessId",
                    profile.getString(
                        "businessId"
                    )
                );

                data.put(
                    "branchId",
                    profile.getString(
                        "branchId"
                    )
                );

                data.put(
                    "businessCode",
                    profile.getString(
                        "businessCode"
                    )
                );

                data.put(
                    "branchCode",
                    profile.getString(
                        "branchCode"
                    )
                );

                data.put(
                    "businessName",
                    profile.getString(
                        "businessName"
                    )
                );

                data.put(
                    "branchName",
                    profile.getString(
                        "branchName"
                    )
                );

                data.put(
                    "createdAt",
                    profile.getString(
                        "createdAt"
                    )
                );

                data.put(
                    "updatedAt",
                    profile.getString(
                        "updatedAt"
                    )
                );

                data.put(
                    "schemaVersion",
                    profile.get(
                        "schemaVersion"
                    )
                );


                JSObject result =
                    createSuccessResult();

                result.put(
                    "data",
                    data
                );

                call.resolve(
                    result
                );

                return;
            }


            // ------------------------------------------------
            // NO PROFILE FOR EXACT INSTALLED SCOPE
            // ------------------------------------------------

            resolveSuccess(
                call
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to read FINORA Business Profile."
            );
        }
    }

    // ========================================================

    /**
     * Find the signed REGISTERED / DEMO access grant for one
     * authenticated FINORA login identity.
     *
     * READ ONLY:
     *
     * - No grant creation.
     * - No grant mutation.
     * - No signed control-package apply authority.
     * - Runtime expiry evaluation remains in the shared
     *   renderer Branch Access evaluator using system time.
     */
    // ========================================================
    // FIND PRICING POLICY
    // ========================================================
    // FIND PORTABLE BUSINESS PROFILE
    // ========================================================

    /**
     * Read the signed FINORA Business / Branch Profile through
     * one already-authenticated opaque login session.
     *
     * SECURITY:
     *
     * - Renderer supplies only sessionId.
     * - Native session authority resolves branch scope.
     * - Exact Owner / Business / Branch scope is mandatory.
     * - Historical installation-binding fields remain evidence.
     * - Current Android device binding is not an ordinary
     *   portable login / Business Profile authorization gate.
     * - Renderer receives only sanitized profile fields.
     *
     * READ ONLY.
     */
    @PluginMethod
    public void findPortableBusinessProfile(
        PluginCall call
    ) {

        if (loginSessionAuthority == null) {

            resolveFailure(
                call,
                "FINORA secure login session authority is unavailable."
            );

            return;
        }

        String sessionId =
            normalizeRequiredString(
                call.getString(
                    "sessionId"
                )
            );

        if (sessionId == null) {

            resolveFailure(
                call,
                "A valid FINORA portable Business Profile session is required."
            );

            return;
        }

        FinoraBranchLoginSessionAuthority.SessionResult sessionResult =
            loginSessionAuthority.validate(
                sessionId
            );

        if (
            !sessionResult.success ||
            sessionResult.data == null
        ) {

            resolveLoginSessionFailure(
                call,
                sessionResult.errorCode,
                sessionResult.error
            );

            return;
        }

        String ownerId =
            normalizeRequiredString(
                sessionResult.data.ownerId
            );

        String businessId =
            normalizeRequiredString(
                sessionResult.data.businessId
            );

        String branchId =
            normalizeRequiredString(
                sessionResult.data.branchId
            );

        if (
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {

            resolveFailure(
                call,
                "The authenticated FINORA session does not contain a valid branch scope."
            );

            return;
        }

        try {

            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {




                resolveSuccess(
                    call
                );

                return;
            }

            // ------------------------------------------------
            // LOGICAL INSTALLED BRANCH SCOPE
            // ------------------------------------------------

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation == null ||
                !isValidInstallation(
                    installation
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is required before reading the portable Business Profile."
                );

                return;
            }

            String installedOwnerId =
                normalizeRequiredString(
                    installation.optString(
                        "ownerId",
                        null
                    )
                );

            String installedBusinessId =
                normalizeRequiredString(
                    installation.optString(
                        "businessId",
                        null
                    )
                );

            String installedBranchId =
                normalizeRequiredString(
                    installation.optString(
                        "branchId",
                        null
                    )
                );

            if (
                installedOwnerId == null ||
                installedBusinessId == null ||
                installedBranchId == null
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is invalid."
                );

                return;
            }

            if (
                !ownerId.equals(
                    installedOwnerId
                ) ||
                !businessId.equals(
                    installedBusinessId
                ) ||
                !branchId.equals(
                    installedBranchId
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA portable Business Profile request does not match the authenticated branch scope."
                );

                return;
            }

            JSONArray businessProfiles =
                controlPackage.optJSONArray(
                    "businessProfiles"
                );


            if (businessProfiles == null) {




                resolveSuccess(
                    call
                );

                return;
            }


            for (
                int index = 0;
                index < businessProfiles.length();
                index++
            ) {

                JSONObject profile =
                    businessProfiles.getJSONObject(
                        index
                    );

                boolean scopeMatches =
                    ownerId.equals(
                        profile.getString(
                            "ownerId"
                        )
                    ) &&
                    businessId.equals(
                        profile.getString(
                            "businessId"
                        )
                    ) &&
                    branchId.equals(
                        profile.getString(
                            "branchId"
                        )
                    );


                if (!scopeMatches) {
                    continue;
                }


                // --------------------------------------------
                // HISTORICAL BINDING EVIDENCE
                //
                // installationId / bindingKeyId / fingerprint
                // remain signed historical evidence only.
                // They are not rebound to this Android device.
                // --------------------------------------------

                String installedBusinessCode =
                    normalizeRequiredString(
                        installation.optString(
                            "businessCode",
                            null
                        )
                    );

                String installedBranchCode =
                    normalizeRequiredString(
                        installation.optString(
                            "branchCode",
                            null
                        )
                    );

                String profileBusinessCode =
                    normalizeRequiredString(
                        profile.optString(
                            "businessCode",
                            null
                        )
                    );

                String profileBranchCode =
                    normalizeRequiredString(
                        profile.optString(
                            "branchCode",
                            null
                        )
                    );

                if (
                    (
                        installedBusinessCode == null
                    ) !=
                    (
                        installedBranchCode == null
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA installation numbering-code state is inconsistent."
                    );

                    return;
                }

                if (
                    installedBusinessCode != null &&
                    (
                        !installedBusinessCode.equals(
                            profileBusinessCode
                        ) ||
                        !installedBranchCode.equals(
                            profileBranchCode
                        )
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA portable Business Profile numbering codes do not match the installation identity."
                    );

                    return;
                }

                JSObject data =
                    new JSObject();

                data.put(
                    "profileId",
                    profile.getString(
                        "profileId"
                    )
                );

                data.put(
                    "ownerId",
                    profile.getString(
                        "ownerId"
                    )
                );

                data.put(
                    "businessId",
                    profile.getString(
                        "businessId"
                    )
                );

                data.put(
                    "branchId",
                    profile.getString(
                        "branchId"
                    )
                );

                data.put(
                    "businessCode",
                    profile.getString(
                        "businessCode"
                    )
                );

                data.put(
                    "branchCode",
                    profile.getString(
                        "branchCode"
                    )
                );

                data.put(
                    "businessName",
                    profile.getString(
                        "businessName"
                    )
                );

                data.put(
                    "branchName",
                    profile.getString(
                        "branchName"
                    )
                );

                data.put(
                    "createdAt",
                    profile.getString(
                        "createdAt"
                    )
                );

                data.put(
                    "updatedAt",
                    profile.getString(
                        "updatedAt"
                    )
                );

                data.put(
                    "schemaVersion",
                    profile.get(
                        "schemaVersion"
                    )
                );

                JSObject result =
                    createSuccessResult();

                result.put(
                    "data",
                    data
                );

                call.resolve(
                    result
                );

                return;
            }


            resolveSuccess(
                call
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to read authenticated FINORA portable Business Profile."
            );
        }
    }

    // ========================================================

    /**
     * Read the authoritative verified FINORA Pricing Override
     * schedule for one exact installed branch scope.
     *
     * SECURITY:
     *
     * - READ ONLY.
     * - No Pricing Policy creation.
     * - No Pricing Policy replacement.
     * - No signed package apply authority.
     * - No signing authority.
     * - Scope must match the installed branch.
     * - Persisted native-binding metadata must match the current
     *   AndroidKeyStore-backed installation binding.
     * - Renderer receives only override-set pricing data.
     */
    @PluginMethod
    public void findPricingPolicy(
        PluginCall call
    ) {

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        if (
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {

            resolveFailure(
                call,
                "Owner ID, Business ID and Branch ID are required."
            );

            return;
        }


        try {

            // ------------------------------------------------
            // AUTHORITATIVE ENCRYPTED CONTROL STATE
            // ------------------------------------------------

            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // INSTALLED BRANCH SCOPE
            // ------------------------------------------------

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation == null ||
                !isValidInstallation(
                    installation
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is required before reading the Pricing Policy."
                );

                return;
            }

            String installationId =
                normalizeRequiredString(
                    installation.optString(
                        "installationId",
                        null
                    )
                );

            String installedOwnerId =
                normalizeRequiredString(
                    installation.optString(
                        "ownerId",
                        null
                    )
                );

            String installedBusinessId =
                normalizeRequiredString(
                    installation.optString(
                        "businessId",
                        null
                    )
                );

            String installedBranchId =
                normalizeRequiredString(
                    installation.optString(
                        "branchId",
                        null
                    )
                );

            if (
                installationId == null ||
                installedOwnerId == null ||
                installedBusinessId == null ||
                installedBranchId == null
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is invalid."
                );

                return;
            }

            if (
                !ownerId.equals(
                    installedOwnerId
                ) ||
                !businessId.equals(
                    installedBusinessId
                ) ||
                !branchId.equals(
                    installedBranchId
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA Pricing Policy request does not match the installation identity."
                );

                return;
            }


            // ------------------------------------------------
            // CURRENT ANDROID NATIVE INSTALLATION BINDING
            // ------------------------------------------------

            if (installationBindingService == null) {

                resolveFailure(
                    call,
                    "FINORA installation binding service is unavailable."
                );

                return;
            }

            FinoraInstallationBindingCrypto.PublicBinding nativeBinding =
                installationBindingService.get();

            if (nativeBinding == null) {

                resolveFailure(
                    call,
                    "FINORA Android native installation binding is required before reading the Pricing Policy."
                );

                return;
            }

            if (
                !installationId.equals(
                    nativeBinding.installationId
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA native installation binding does not match the Control Store installation identity."
                );

                return;
            }


            // ------------------------------------------------
            // AUTHORITATIVE PRICING POLICY COLLECTION
            //
            // Legacy Control Stores may not contain this field.
            // ------------------------------------------------

            JSONArray pricingPolicies =
                controlPackage.optJSONArray(
                    "pricingPolicies"
                );

            if (pricingPolicies == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            JSONObject selectedPolicy =
                null;

            for (
                int index = 0;
                index < pricingPolicies.length();
                index++
            ) {

                JSONObject policy =
                    pricingPolicies.optJSONObject(
                        index
                    );

                if (
                    policy == null ||
                    !isValidPricingPolicy(
                        policy
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA Pricing Policy state is invalid."
                    );

                    return;
                }

                String policyOwnerId =
                    normalizeRequiredString(
                        policy.optString(
                            "ownerId",
                            null
                        )
                    );

                String policyBusinessId =
                    normalizeRequiredString(
                        policy.optString(
                            "businessId",
                            null
                        )
                    );

                String policyBranchId =
                    normalizeRequiredString(
                        policy.optString(
                            "branchId",
                            null
                        )
                    );

                String policyInstallationId =
                    normalizeRequiredString(
                        policy.optString(
                            "installationId",
                            null
                        )
                    );

                if (
                    ownerId.equals(
                        policyOwnerId
                    ) &&
                    businessId.equals(
                        policyBusinessId
                    ) &&
                    branchId.equals(
                        policyBranchId
                    ) &&
                    installationId.equals(
                        policyInstallationId
                    )
                ) {

                    selectedPolicy =
                        policy;

                    break;
                }
            }

            if (selectedPolicy == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // DEFENCE-IN-DEPTH NATIVE BINDING CONSISTENCY
            // ------------------------------------------------

            String policyBindingKeyId =
                normalizeRequiredString(
                    selectedPolicy.optString(
                        "bindingKeyId",
                        null
                    )
                );

            String policyFingerprintAlgorithm =
                normalizeRequiredString(
                    selectedPolicy.optString(
                        "fingerprintAlgorithm",
                        null
                    )
                );

            String policyPublicKeyFingerprint =
                normalizeRequiredString(
                    selectedPolicy.optString(
                        "publicKeyFingerprint",
                        null
                    )
                );

            if (
                policyBindingKeyId == null ||
                !"SHA-256".equals(
                    policyFingerprintAlgorithm
                ) ||
                policyPublicKeyFingerprint == null ||
                !nativeBinding.bindingKeyId.equals(
                    policyBindingKeyId
                ) ||
                !nativeBinding.publicKeyFingerprint.equals(
                    policyPublicKeyFingerprint
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA Pricing Policy native installation binding is inconsistent."
                );

                return;
            }


            // ------------------------------------------------
            // SANITIZED RENDERER RESPONSE
            //
            // Do NOT expose:
            //
            // - installationId
            // - bindingKeyId
            // - fingerprintAlgorithm
            // - publicKeyFingerprint
            // - issuedAt
            // ------------------------------------------------

            JSObject data =
                new JSObject();

            data.put(
                "overrideSetId",
                selectedPolicy.getString(
                    "overrideSetId"
                )
            );

            JSObject scope =
                new JSObject();

            scope.put(
                "ownerId",
                selectedPolicy.getString(
                    "ownerId"
                )
            );

            scope.put(
                "businessId",
                selectedPolicy.getString(
                    "businessId"
                )
            );

            scope.put(
                "branchId",
                selectedPolicy.getString(
                    "branchId"
                )
            );

            data.put(
                "scope",
                scope
            );


            JSONArray persistedOverrides =
                selectedPolicy.getJSONArray(
                    "overrides"
                );

            JSONArray rendererOverrides =
                new JSONArray();

            for (
                int index = 0;
                index < persistedOverrides.length();
                index++
            ) {

                JSONObject persistedRule =
                    persistedOverrides.getJSONObject(
                        index
                    );

                JSONObject rendererRule =
                    new JSONObject();

                rendererRule.put(
                    "overrideId",
                    persistedRule.getString(
                        "overrideId"
                    )
                );

                rendererRule.put(
                    "chargeCode",
                    persistedRule.getString(
                        "chargeCode"
                    )
                );

                rendererRule.put(
                    "model",
                    persistedRule.getString(
                        "model"
                    )
                );

                rendererRule.put(
                    "amount",
                    persistedRule.getDouble(
                        "amount"
                    )
                );

                rendererRule.put(
                    "currency",
                    persistedRule.getString(
                        "currency"
                    )
                );

                JSONObject validity =
                    new JSONObject();

                validity.put(
                    "validFrom",
                    persistedRule.getString(
                        "validFrom"
                    )
                );

                validity.put(
                    "validUntil",
                    persistedRule.getString(
                        "validUntil"
                    )
                );

                rendererRule.put(
                    "validity",
                    validity
                );

                rendererRule.put(
                    "schemaVersion",
                    1
                );

                rendererOverrides.put(
                    rendererRule
                );
            }

            data.put(
                "overrides",
                rendererOverrides
            );

            data.put(
                "schemaVersion",
                1
            );

            call.resolve(
                data
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to read FINORA Pricing Policy."
            );
        }
    }

    // ========================================================
    // FIND VERIFIED WALLET RECHARGE AUTHORIZATION
    // ========================================================

    /**
     * Read one previously verified signed Wallet Recharge
     * authorization for the exact installed branch scope and
     * paymentReference.
     *
     * SECURITY:
     *
     * - READ ONLY.
     * - No signed-package apply authority.
     * - No signing authority.
     * - No Wallet balance mutation.
     * - No raw signature exposure.
     * - No trusted-key exposure.
     * - No installation binding metadata exposure.
     * - Native binding consistency is checked before release.
     */
    @PluginMethod
    public void findWalletRechargeAuthorization(
        PluginCall call
    ) {

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        String paymentReference =
            normalizeRequiredString(
                call.getString(
                    "paymentReference"
                )
            );

        if (
            ownerId == null ||
            businessId == null ||
            branchId == null ||
            paymentReference == null
        ) {

            resolveFailure(
                call,
                "Owner ID, Business ID, Branch ID and Payment Reference are required."
            );

            return;
        }

        try {

            // ------------------------------------------------
            // AUTHORITATIVE ENCRYPTED CONTROL STATE
            // ------------------------------------------------

            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // INSTALLED BRANCH IDENTITY
            // ------------------------------------------------

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation == null ||
                !isValidInstallation(
                    installation
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is required before reading a Wallet Recharge authorization."
                );

                return;
            }

            String installationId =
                normalizeRequiredString(
                    installation.optString(
                        "installationId",
                        null
                    )
                );

            String installedOwnerId =
                normalizeRequiredString(
                    installation.optString(
                        "ownerId",
                        null
                    )
                );

            String installedBusinessId =
                normalizeRequiredString(
                    installation.optString(
                        "businessId",
                        null
                    )
                );

            String installedBranchId =
                normalizeRequiredString(
                    installation.optString(
                        "branchId",
                        null
                    )
                );

            if (
                installationId == null ||
                installedOwnerId == null ||
                installedBusinessId == null ||
                installedBranchId == null
            ) {

                resolveFailure(
                    call,
                    "FINORA installation identity is invalid."
                );

                return;
            }

            if (
                !ownerId.equals(
                    installedOwnerId
                ) ||
                !businessId.equals(
                    installedBusinessId
                ) ||
                !branchId.equals(
                    installedBranchId
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA Wallet Recharge authorization request does not match the installation identity."
                );

                return;
            }


            // ------------------------------------------------
            // CURRENT ANDROID NATIVE INSTALLATION BINDING
            // ------------------------------------------------

            if (installationBindingService == null) {

                resolveFailure(
                    call,
                    "FINORA installation binding service is unavailable."
                );

                return;
            }

            FinoraInstallationBindingCrypto.PublicBinding nativeBinding =
                installationBindingService.get();

            if (nativeBinding == null) {

                resolveFailure(
                    call,
                    "FINORA Android native installation binding is required before reading a Wallet Recharge authorization."
                );

                return;
            }

            /*
             * PORTABLE WALLET RECHARGE READ
             *
             * Current Android native binding is still required.
             *
             * The persisted Control Store installationId may belong
             * to a historical authorized device, so Wallet Recharge
             * authorization lookup does not require that historical
             * installationId to equal this current device.
             *
             * Exact business scope, payment reference, trusted DONE
             * verification and authorization binding integrity remain
             * mandatory.
             */


            // ------------------------------------------------
            // VERIFIED RECHARGE AUTHORIZATION COLLECTION
            //
            // Legacy Control Stores may not contain this field.
            // ------------------------------------------------

            JSONArray authorizations =
                controlPackage.optJSONArray(
                    "walletRechargeAuthorizations"
                );

            if (authorizations == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // EXACT SCOPE + PAYMENT REFERENCE LOOKUP
            // ------------------------------------------------

            JSONObject selectedAuthorization =
                null;

            for (
                int index = 0;
                index < authorizations.length();
                index++
            ) {

                JSONObject authorization =
                    authorizations.optJSONObject(
                        index
                    );

                if (
                    authorization == null ||
                    !isValidWalletRechargeAuthorization(
                        authorization
                    )
                ) {

                    resolveFailure(
                        call,
                        "FINORA Wallet Recharge authorization state is invalid."
                    );

                    return;
                }

                String authorizationOwnerId =
                    normalizeRequiredString(
                        authorization.optString(
                            "ownerId",
                            null
                        )
                    );

                String authorizationBusinessId =
                    normalizeRequiredString(
                        authorization.optString(
                            "businessId",
                            null
                        )
                    );

                String authorizationBranchId =
                    normalizeRequiredString(
                        authorization.optString(
                            "branchId",
                            null
                        )
                    );

                String authorizationInstallationId =
                    normalizeRequiredString(
                        authorization.optString(
                            "installationId",
                            null
                        )
                    );

                String authorizationPaymentReference =
                    normalizeRequiredString(
                        authorization.optString(
                            "paymentReference",
                            null
                        )
                    );

                if (
                    ownerId.equals(
                        authorizationOwnerId
                    ) &&
                    businessId.equals(
                        authorizationBusinessId
                    ) &&
                    branchId.equals(
                        authorizationBranchId
                    ) &&
                    paymentReference.equals(
                        authorizationPaymentReference
                    )
                ) {

                    selectedAuthorization =
                        authorization;

                    break;
                }
            }

            if (selectedAuthorization == null) {

                resolveSuccess(
                    call
                );

                return;
            }


            // ------------------------------------------------
            // DEFENCE-IN-DEPTH NATIVE BINDING CONSISTENCY
            // ------------------------------------------------

            String authorizationBindingKeyId =
                normalizeRequiredString(
                    selectedAuthorization.optString(
                        "bindingKeyId",
                        null
                    )
                );

            String authorizationFingerprintAlgorithm =
                normalizeRequiredString(
                    selectedAuthorization.optString(
                        "fingerprintAlgorithm",
                        null
                    )
                );

            String authorizationPublicKeyFingerprint =
                normalizeRequiredString(
                    selectedAuthorization.optString(
                        "publicKeyFingerprint",
                        null
                    )
                );

            /*
             * Portable verified Wallet authorization:
             *
             * The historical installation binding belongs to the
             * device that created the original Recharge request.
             *
             * It remains structurally/internally validated, but is
             * deliberately NOT compared with this current device.
             *
             * The signed DONE import already established package
             * authenticity and exact owner/business/branch scope.
             */
            if (
                authorizationBindingKeyId == null ||
                !"SHA-256".equals(
                    authorizationFingerprintAlgorithm
                ) ||
                authorizationPublicKeyFingerprint == null ||
                !bindingKeyMatchesProfileFingerprint(
                    authorizationBindingKeyId,
                    authorizationPublicKeyFingerprint
                )
            ) {

                resolveFailure(
                    call,
                    "FINORA Wallet Recharge authorization binding metadata is invalid."
                );

                return;
            }


            // ------------------------------------------------
            // SANITIZED RENDERER RESPONSE
            //
            // Deliberately NOT exposed:
            //
            // - installationId
            // - bindingKeyId
            // - fingerprintAlgorithm
            // - publicKeyFingerprint
            // - raw signed package
            // - payloadDigest
            // - signature
            // - trusted public keys
            // ------------------------------------------------

            JSObject data =
                new JSObject();

            data.put(
                "packageId",
                selectedAuthorization.getString(
                    "packageId"
                )
            );

            data.put(
                "issuerId",
                selectedAuthorization.getString(
                    "issuerId"
                )
            );

            data.put(
                "signingKeyId",
                selectedAuthorization.getString(
                    "signingKeyId"
                )
            );

            data.put(
                "purpose",
                "WALLET_RECHARGE"
            );

            data.put(
                "sequence",
                selectedAuthorization.getLong(
                    "sequence"
                )
            );

            JSObject scope =
                new JSObject();

            scope.put(
                "ownerId",
                selectedAuthorization.getString(
                    "ownerId"
                )
            );

            scope.put(
                "businessId",
                selectedAuthorization.getString(
                    "businessId"
                )
            );

            scope.put(
                "branchId",
                selectedAuthorization.getString(
                    "branchId"
                )
            );

            data.put(
                "scope",
                scope
            );

            data.put(
                "paymentReference",
                selectedAuthorization.getString(
                    "paymentReference"
                )
            );

            data.put(
                "amountMinor",
                selectedAuthorization.getLong(
                    "amountMinor"
                )
            );

            data.put(
                "currency",
                selectedAuthorization.getString(
                    "currency"
                )
            );

            data.put(
                "paymentMethod",
                selectedAuthorization.getString(
                    "paymentMethod"
                )
            );

            data.put(
                "paymentSource",
                selectedAuthorization.getString(
                    "paymentSource"
                )
            );

            if (
                selectedAuthorization.has(
                    "providerOrderId"
                )
            ) {

                data.put(
                    "providerOrderId",
                    selectedAuthorization.getString(
                        "providerOrderId"
                    )
                );
            }

            if (
                selectedAuthorization.has(
                    "providerTransactionId"
                )
            ) {

                data.put(
                    "providerTransactionId",
                    selectedAuthorization.getString(
                        "providerTransactionId"
                    )
                );
            }

            data.put(
                "issuedAt",
                selectedAuthorization.getString(
                    "issuedAt"
                )
            );

            data.put(
                "verifiedAt",
                selectedAuthorization.getString(
                    "verifiedAt"
                )
            );

            data.put(
                "schemaVersion",
                1
            );

            JSObject result =
                createSuccessResult();

            result.put(
                "data",
                data
            );

            call.resolve(
                result
            );

        } catch (Exception error) {

            resolveFailure(
                call,
                error,
                "Unable to read FINORA Wallet Recharge authorization."
            );
        }
    }

    // ========================================================
    // AUTHORITATIVE BRANCH ACCESS EVALUATION
    // ========================================================

    @PluginMethod
    public void evaluateBranchAccess(
        PluginCall call
    ) {
        String userId =
            normalizeRequiredString(
                call.getString("userId")
            );

        String ownerId =
            normalizeRequiredString(
                call.getString("ownerId")
            );

        String businessId =
            normalizeRequiredString(
                call.getString("businessId")
            );

        String branchId =
            normalizeRequiredString(
                call.getString("branchId")
            );

        if (
            userId == null ||
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {
            JSObject invalid = new JSObject();
            invalid.put("success", false);
            invalid.put("errorCode", "INVALID_REQUEST");
            invalid.put(
                "error",
                "User ID, Owner ID, Business ID and Branch ID are required."
            );
            call.resolve(invalid);
            return;
        }

        if (branchAccessRuntimeAuthority == null) {
            JSObject unavailable = new JSObject();
            unavailable.put("success", false);
            unavailable.put("errorCode", "CONTROL_STORE_FAILED");
            unavailable.put(
                "error",
                "FINORA authoritative Branch Access service is unavailable."
            );
            call.resolve(unavailable);
            return;
        }

        FinoraBranchAccessRuntimeAuthority.Result result =
            branchAccessRuntimeAuthority.evaluate(
                userId,
                ownerId,
                businessId,
                branchId
            );

        if (!result.success) {
            JSObject failure = new JSObject();
            failure.put("success", false);

            if (result.errorCode != null) {
                failure.put("errorCode", result.errorCode);
            }

            if (result.clockErrorCode != null) {
                failure.put("clockErrorCode", result.clockErrorCode);
            }

            failure.put(
                "error",
                result.error == null
                    ? "Unable to evaluate authoritative FINORA Branch Access."
                    : result.error
            );

            call.resolve(failure);
            return;
        }


        JSObject decision = new JSObject();
        decision.put("allowed", result.data.allowed);
        decision.put("state", result.data.state);
        decision.put("reason", result.data.reason);
        decision.put("observedAt", result.data.observedAt);

        boolean signedGrantAttached =
            false;

        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage != null) {
                JSONArray grants =
                    controlPackage.optJSONArray(
                        "branchAccessGrants"
                    );

                if (grants != null) {
                    for (
                        int index = 0;
                        index < grants.length();
                        index++
                    ) {
                        JSONObject grant =
                            grants.getJSONObject(
                                index
                            );

                        if (
                            userId.equals(
                                grant.getString(
                                    "userId"
                                )
                            ) &&
                            ownerId.equals(
                                grant.getString(
                                    "ownerId"
                                )
                            ) &&
                            businessId.equals(
                                grant.getString(
                                    "businessId"
                                )
                            ) &&
                            branchId.equals(
                                grant.getString(
                                    "branchId"
                                )
                            )
                        ) {
                            decision.put(
                                "grant",
                                grant
                            );

                            signedGrantAttached =
                                true;


                            break;
                        }
                    }
                }
            }
        } catch (Exception error) {

            JSObject failure =
                new JSObject();

            failure.put(
                "success",
                false
            );

            failure.put(
                "errorCode",
                "CONTROL_STORE_FAILED"
            );

            failure.put(
                "error",
                "Unable to resolve the signed FINORA Branch Access Grant."
            );

            call.resolve(
                failure
            );

            return;
        }

        if (!signedGrantAttached) {
        }

        JSObject response = createSuccessResult();
        response.put("data", decision);
        call.resolve(response);
    }

    @PluginMethod
    public void findBranchAccessGrant(
        PluginCall call
    ) {
        String userId =
            normalizeRequiredString(
                call.getString(
                    "userId"
                )
            );

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        if (
            userId == null ||
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {
            resolveFailure(
                call,
                "User ID, Owner ID, Business ID and Branch ID are required."
            );

            return;
        }

        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {
                resolveSuccess(
                    call
                );

                return;
            }

            JSONArray grants =
                controlPackage.optJSONArray(
                    "branchAccessGrants"
                );

            /*
             * Legacy Control Stores may not yet contain the
             * Branch Access collection.
             *
             * Returning success with undefined data causes the
             * shared runtime evaluator to fail closed as MISSING.
             */
            if (grants == null) {
                resolveSuccess(
                    call
                );

                return;
            }

            for (
                int index = 0;
                index < grants.length();
                index++
            ) {
                JSONObject grant =
                    grants.getJSONObject(
                        index
                    );

                if (
                    userId.equals(
                        grant.getString(
                            "userId"
                        )
                    ) &&
                    ownerId.equals(
                        grant.getString(
                            "ownerId"
                        )
                    ) &&
                    businessId.equals(
                        grant.getString(
                            "businessId"
                        )
                    ) &&
                    branchId.equals(
                        grant.getString(
                            "branchId"
                        )
                    )
                ) {
                    JSObject result =
                        createSuccessResult();

                    result.put(
                        "data",
                        grant
                    );

                    call.resolve(
                        result
                    );

                    return;
                }
            }

            resolveSuccess(
                call
            );

        } catch (Exception error) {
            resolveFailure(
                call,
                error,
                "Unable to read FINORA Branch Access Grant."
            );
        }
    }

    // ========================================================
    // BRANCH ACCESS RENEWAL HISTORY
    // ========================================================

    /**
     * Read append-only verified REGISTERED Branch Access renewals
     * for one exact user / owner / business / branch scope.
     *
     * READ ONLY.
     */
    @PluginMethod
    public void listBranchAccessRenewalHistory(
        PluginCall call
    ) {
        String userId =
            normalizeRequiredString(
                call.getString(
                    "userId"
                )
            );

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        if (
            userId == null ||
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {
            resolveFailure(
                call,
                "User ID, Owner ID, Business ID and Branch ID are required."
            );

            return;
        }

        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            JSONArray scopedHistory =
                new JSONArray();

            if (controlPackage != null) {
                JSONArray history =
                    controlPackage.optJSONArray(
                        "branchAccessRenewalHistory"
                    );

                if (history != null) {
                    for (
                        int index = 0;
                        index < history.length();
                        index++
                    ) {
                        JSONObject record =
                            history.getJSONObject(
                                index
                            );

                        JSONObject grant =
                            record.getJSONObject(
                                "accessGrant"
                            );

                        if (
                            userId.equals(
                                grant.getString(
                                    "userId"
                                )
                            ) &&
                            ownerId.equals(
                                record.getString(
                                    "ownerId"
                                )
                            ) &&
                            businessId.equals(
                                record.getString(
                                    "businessId"
                                )
                            ) &&
                            branchId.equals(
                                record.getString(
                                    "branchId"
                                )
                            )
                        ) {
                            scopedHistory.put(
                                record
                            );
                        }
                    }
                }
            }

            JSObject result =
                createSuccessResult();

            result.put(
                "data",
                scopedHistory
            );

            call.resolve(
                result
            );

        } catch (Exception error) {
            resolveFailure(
                call,
                error,
                "Unable to read FINORA Branch Access renewal history."
            );
        }
    }


// ========================================================
    // ACTIVE STORAGE ENTITLEMENT CHECK
    // ========================================================

    /**
     * Check whether one FINORA user/login currently owns an
     * ACTIVE entitlement for LOCAL or USB.
     */

    @PluginMethod
    public void hasActiveStorageEntitlement(
        PluginCall call
    ) {
        String userId =
            normalizeRequiredString(
                call.getString(
                    "userId"
                )
            );

        String ownerId =
            normalizeRequiredString(
                call.getString(
                    "ownerId"
                )
            );

        String businessId =
            normalizeRequiredString(
                call.getString(
                    "businessId"
                )
            );

        String branchId =
            normalizeRequiredString(
                call.getString(
                    "branchId"
                )
            );

        String storageMode =
            normalizeStorageMode(
                call.getString(
                    "storageMode"
                )
            );


        if (
            userId == null ||
            ownerId == null ||
            businessId == null ||
            branchId == null
        ) {
            resolveFailure(
                call,
                "User ID, Owner ID, Business ID and Branch ID are required."
            );

            return;
        }

        if (storageMode == null) {
            resolveFailure(
                call,
                "FINORA storage mode must be LOCAL or USB."
            );

            return;
        }

        try {
            JSONObject controlPackage =
                readValidatedControlPackage();

            if (controlPackage == null) {

                resolveBooleanSuccess(
                    call,
                    false
                );

                return;
            }

            // ------------------------------------------------
            // SIMPLE PORTABILITY
            //
            // Storage entitlement is logical branch authority.
            // Current device identity is not an ordinary
            // login/session authorization gate.
            //
            // Historical installation/binding fields remain
            // signed evidence in the Control Store but are not
            // compared with this Android device.
            // ------------------------------------------------


            // ------------------------------------------------
            // INSTALLED BRANCH IDENTITY
            // ------------------------------------------------

            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (installation == null) {

                resolveBooleanSuccess(
                    call,
                    false
                );

                return;
            }

            boolean installationMatches =
                ownerId.equals(
                    installation.optString(
                        "ownerId",
                        ""
                    )
                ) &&
                businessId.equals(
                    installation.optString(
                        "businessId",
                        ""
                    )
                ) &&
                branchId.equals(
                    installation.optString(
                        "branchId",
                        ""
                    )
                );

            if (!installationMatches) {

                resolveBooleanSuccess(
                    call,
                    false
                );

                return;
            }


            // ------------------------------------------------
            // EXACT LOCAL / USB ENTITLEMENT
            // ------------------------------------------------

            JSONArray entitlements =
                controlPackage.getJSONArray(
                    "storageEntitlements"
                );

            for (
                int index = 0;
                index < entitlements.length();
                index++
            ) {
                JSONObject entitlement =
                    entitlements.getJSONObject(
                        index
                    );

                boolean identityMatches =
                    matchesLogicalStorageEntitlementIdentity(
                        entitlement,
                        userId,
                        ownerId,
                        businessId,
                        branchId,
                        storageMode
                    );

                if (!identityMatches) {
                    continue;
                }


                // --------------------------------------------
                // ACTIVE LOGICAL STORAGE ENTITLEMENT
                //
                // identityMatches above already proves:
                // - user
                // - owner
                // - business
                // - branch
                // - exact LOCAL / USB mode
                //
                // Historical native-binding fields remain
                // signed evidence only and are not a current
                // device authorization gate.
                // --------------------------------------------

                boolean activeLogicalEntitlement =
                    isActiveLogicalStorageEntitlement(
                        entitlement
                    );


                resolveBooleanSuccess(
                    call,
                    activeLogicalEntitlement
                );

                return;
            }


            resolveBooleanSuccess(
                call,
                false
            );

        } catch (Exception error) {
            resolveFailure(
                call,
                error,
                "Unable to verify FINORA storage entitlement."
            );
        }
    }

    // ========================================================
    // SIMPLE-PORTABILITY LOGICAL STORAGE ENTITLEMENT
    // ========================================================
    //
    // Package-private pure helpers intentionally evaluate only
    // logical signed entitlement state:
    //
    // - user
    // - owner
    // - business
    // - branch
    // - exact LOCAL / USB mode
    // - ACTIVE status
    //
    // Historical installation/binding fields remain evidence
    // and are deliberately not inputs to these decisions.
    // ========================================================

    static boolean matchesLogicalStorageEntitlementIdentity(
        JSONObject entitlement,
        String userId,
        String ownerId,
        String businessId,
        String branchId,
        String storageMode
    ) throws Exception {
        if (
            entitlement == null ||
            userId == null ||
            ownerId == null ||
            businessId == null ||
            branchId == null ||
            storageMode == null
        ) {
            return false;
        }

        return
            userId.equals(
                entitlement.getString(
                    "userId"
                )
            ) &&
            ownerId.equals(
                entitlement.getString(
                    "ownerId"
                )
            ) &&
            businessId.equals(
                entitlement.getString(
                    "businessId"
                )
            ) &&
            branchId.equals(
                entitlement.getString(
                    "branchId"
                )
            ) &&
            storageMode.equals(
                entitlement.getString(
                    "storageMode"
                )
            );
    }

    static boolean isActiveLogicalStorageEntitlement(
        JSONObject entitlement
    ) throws Exception {
        return
            entitlement != null &&
            "ACTIVE".equals(
                entitlement.getString(
                    "status"
                )
            );
    }
    // ========================================================
    // CONTROL PACKAGE READ
    // ========================================================

    /**
     * Read and validate the decrypted FINORA Control Store.
     *
     * Returns null only when the native encrypted control file
     * does not exist yet.
     */
    private JSONObject readValidatedControlPackage()
        throws Exception {

        if (controlStore == null) {
            throw new IllegalStateException(
                "FINORA Control Store is not initialized."
            );
        }

        String raw =
            controlStore.read();

        if (raw == null) {
            return null;
        }

        JSONObject controlPackage =
            new JSONObject(
                raw
            );

        try {
            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation != null &&
                !installation.has(
                    "schemaVersion"
                )
            ) {
                if (installationBindingService == null) {
                    throw new IllegalStateException(
                        "FINORA installation binding service is unavailable for legacy schema migration."
                    );
                }

                FinoraInstallationBindingCrypto.PublicBinding nativeBinding =
                    installationBindingService.get();

                if (nativeBinding == null) {
                    throw new IllegalStateException(
                        "FINORA native installation binding is unavailable for legacy schema migration."
                    );
                }

                String installationId =
                    normalizeRequiredString(
                        installation.optString(
                            "installationId",
                            null
                        )
                    );

                String bindingKeyId =
                    normalizeRequiredString(
                        installation.optString(
                            "bindingKeyId",
                            null
                        )
                    );

                String fingerprintAlgorithm =
                    normalizeRequiredString(
                        installation.optString(
                            "fingerprintAlgorithm",
                            null
                        )
                    );

                String publicKeyFingerprint =
                    normalizeRequiredString(
                        installation.optString(
                            "publicKeyFingerprint",
                            null
                        )
                    );

                if (
                    installationId == null ||
                    bindingKeyId == null ||
                    fingerprintAlgorithm == null ||
                    publicKeyFingerprint == null ||
                    !installationId.equals(
                        nativeBinding.installationId
                    ) ||
                    !bindingKeyId.equals(
                        nativeBinding.bindingKeyId
                    ) ||
                    !"SHA-256".equals(
                        fingerprintAlgorithm
                    ) ||
                    !publicKeyFingerprint.equalsIgnoreCase(
                        nativeBinding.publicKeyFingerprint
                    )
                ) {
                    throw new IllegalStateException(
                        "FINORA legacy installation schema migration rejected due to native binding mismatch."
                    );
                }

                installation.put(
                    "schemaVersion",
                    1
                );

                controlPackage.put(
                    "installation",
                    installation
                );

                controlStore.write(
                    controlPackage.toString()
                );

                android.util.Log.i(
                    "FINORA_INSTALLATION_MIGRATION",
                    "Legacy installation schemaVersion migrated to 1."
                );
            }
        } catch (Exception migrationError) {
            throw migrationError;
        }

        validateControlPackage(
            controlPackage
        );

        return controlPackage;
    }

    // ========================================================
    // CONTROL PACKAGE VALIDATION
    // ========================================================
    // BUSINESS PROFILE VALIDATION
    // ========================================================

    private boolean isValidBusinessProfile(
        JSONObject value
    ) {

        if (value == null) {
            return false;
        }

        String businessCode =
            normalizeRequiredString(
                value.optString(
                    "businessCode",
                    null
                )
            );

        String branchCode =
            normalizeRequiredString(
                value.optString(
                    "branchCode",
                    null
                )
            );

        String bindingKeyId =
            normalizeRequiredString(
                value.optString(
                    "bindingKeyId",
                    null
                )
            );

        String fingerprintAlgorithm =
            normalizeRequiredString(
                value.optString(
                    "fingerprintAlgorithm",
                    null
                )
            );

        String publicKeyFingerprint =
            normalizeRequiredString(
                value.optString(
                    "publicKeyFingerprint",
                    null
                )
            );

        String createdAt =
            normalizeRequiredString(
                value.optString(
                    "createdAt",
                    null
                )
            );

        String updatedAt =
            normalizeRequiredString(
                value.optString(
                    "updatedAt",
                    null
                )
            );

        Object schemaVersion =
            value.opt(
                "schemaVersion"
            );

        if (
            !hasRequiredString(
                value,
                "profileId"
            ) ||
            !hasRequiredString(
                value,
                "ownerId"
            ) ||
            !hasRequiredString(
                value,
                "businessId"
            ) ||
            !hasRequiredString(
                value,
                "branchId"
            ) ||
            !hasRequiredString(
                value,
                "businessName"
            ) ||
            !hasRequiredString(
                value,
                "branchName"
            ) ||
            !hasRequiredString(
                value,
                "installationId"
            ) ||
            businessCode == null ||
            branchCode == null ||
            bindingKeyId == null ||
            !"SHA-256".equals(
                fingerprintAlgorithm
            ) ||
            publicKeyFingerprint == null ||
            !publicKeyFingerprint.matches(
                "[0-9a-f]{64}"
            ) ||
            !bindingKeyMatchesProfileFingerprint(
                bindingKeyId,
                publicKeyFingerprint
            ) ||
            !isCanonicalProfileInstant(
                createdAt
            ) ||
            !isCanonicalProfileInstant(
                updatedAt
            ) ||
            !isProfileSchemaVersionOne(
                schemaVersion
            )
        ) {
            return false;
        }

        try {

            java.time.Instant created =
                java.time.Instant.parse(
                    createdAt
                );

            java.time.Instant updated =
                java.time.Instant.parse(
                    updatedAt
                );

            return !updated.isBefore(
                created
            );

        } catch (
            java.time.format.DateTimeParseException error
        ) {

            return false;
        }
    }


    private void ensureUniqueBusinessProfiles(
        JSONArray businessProfiles
    ) {

        java.util.HashSet<String> scopes =
            new java.util.HashSet<>();

        java.util.HashSet<String> profileIds =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < businessProfiles.length();
            index++
        ) {

            JSONObject profile =
                businessProfiles.optJSONObject(
                    index
                );

            if (
                !isValidBusinessProfile(
                    profile
                )
            ) {

                throw new IllegalStateException(
                    "Invalid FINORA Business Profile."
                );
            }

            String ownerId =
                profile.optString(
                    "ownerId",
                    ""
                );

            String businessId =
                profile.optString(
                    "businessId",
                    ""
                );

            String branchId =
                profile.optString(
                    "branchId",
                    ""
                );

            String profileId =
                profile.optString(
                    "profileId",
                    ""
                );

            String scope =
                ownerId +
                "::" +
                businessId +
                "::" +
                branchId;

            if (
                !scopes.add(
                    scope
                )
            ) {

                throw new IllegalStateException(
                    "Duplicate FINORA Business Profile branch scope detected."
                );
            }

            if (
                !profileIds.add(
                    profileId
                )
            ) {

                throw new IllegalStateException(
                    "Duplicate FINORA Business Profile ID detected."
                );
            }
        }
    }


    private boolean bindingKeyMatchesProfileFingerprint(
        String bindingKeyId,
        String publicKeyFingerprint
    ) {

        if (
            bindingKeyId == null ||
            publicKeyFingerprint == null ||
            !publicKeyFingerprint.matches(
                "[0-9a-f]{64}"
            )
        ) {
            return false;
        }

        String expectedBindingKeyId =
            "FINORA-BINDING-" +
            publicKeyFingerprint
                .substring(
                    0,
                    32
                )
                .toUpperCase(
                    java.util.Locale.ROOT
                );

        return expectedBindingKeyId.equals(
            bindingKeyId
        );
    }


    private boolean isCanonicalProfileInstant(
        String value
    ) {

        if (value == null) {
            return false;
        }

        try {

            java.time.Instant.parse(
                value
            );

            return true;

        } catch (
            java.time.format.DateTimeParseException error
        ) {

            return false;
        }
    }


    private boolean isProfileSchemaVersionOne(
        Object value
    ) {

        if (!(value instanceof Number)) {
            return false;
        }

        double number =
            ((Number) value)
                .doubleValue();

        return (
            Double.isFinite(
                number
            ) &&
            number ==
                1.0d
        );
    }


    // ========================================================

    // ========================================================
    // ========================================================
    // WALLET RECHARGE AUTHORIZATION VALIDATION
    // ========================================================

    private boolean isValidWalletRechargeAuthorization(
        JSONObject value
    ) {

        if (value == null) {
            return false;
        }

        String purpose =
            normalizeRequiredString(
                value.optString(
                    "purpose",
                    null
                )
            );

        String bindingKeyId =
            normalizeRequiredString(
                value.optString(
                    "bindingKeyId",
                    null
                )
            );

        String fingerprintAlgorithm =
            normalizeRequiredString(
                value.optString(
                    "fingerprintAlgorithm",
                    null
                )
            );

        String publicKeyFingerprint =
            normalizeRequiredString(
                value.optString(
                    "publicKeyFingerprint",
                    null
                )
            );

        String currency =
            normalizeRequiredString(
                value.optString(
                    "currency",
                    null
                )
            );

        String paymentMethod =
            normalizeRequiredString(
                value.optString(
                    "paymentMethod",
                    null
                )
            );

        String paymentSource =
            normalizeRequiredString(
                value.optString(
                    "paymentSource",
                    null
                )
            );

        String issuedAt =
            normalizeRequiredString(
                value.optString(
                    "issuedAt",
                    null
                )
            );

        String verifiedAt =
            normalizeRequiredString(
                value.optString(
                    "verifiedAt",
                    null
                )
            );

        Object amountMinor =
            value.opt(
                "amountMinor"
            );

        Object sequence =
            value.opt(
                "sequence"
            );

        if (
            !hasRequiredString(
                value,
                "packageId"
            ) ||
            !hasRequiredString(
                value,
                "issuerId"
            ) ||
            !hasRequiredString(
                value,
                "signingKeyId"
            ) ||
            !"WALLET_RECHARGE".equals(
                purpose
            ) ||
            !isPositiveSafeControlInteger(
                sequence
            ) ||
            !hasRequiredString(
                value,
                "ownerId"
            ) ||
            !hasRequiredString(
                value,
                "businessId"
            ) ||
            !hasRequiredString(
                value,
                "branchId"
            ) ||
            !hasRequiredString(
                value,
                "installationId"
            ) ||
            bindingKeyId == null ||
            !"SHA-256".equals(
                fingerprintAlgorithm
            ) ||
            publicKeyFingerprint == null ||
            !publicKeyFingerprint.matches(
                "[0-9a-f]{64}"
            ) ||
            !bindingKeyMatchesProfileFingerprint(
                bindingKeyId,
                publicKeyFingerprint
            ) ||
            !hasRequiredString(
                value,
                "paymentReference"
            ) ||
            !isPositiveSafeControlInteger(
                amountMinor
            ) ||
            !"INR".equals(
                currency
            ) ||
            !isWalletRechargePaymentMethod(
                paymentMethod
            ) ||
            !isWalletRechargePaymentSource(
                paymentSource
            ) ||
            !isOptionalWalletRechargeString(
                value,
                "providerOrderId"
            ) ||
            !isOptionalWalletRechargeString(
                value,
                "providerTransactionId"
            ) ||
            !isCanonicalControlTimestamp(
                issuedAt
            ) ||
            !isCanonicalControlTimestamp(
                verifiedAt
            ) ||
            value.optInt(
                "schemaVersion",
                -1
            ) != 1
        ) {
            return false;
        }

        try {

            java.time.Instant issuedAtInstant =
                java.time.Instant.parse(
                    issuedAt
                );

            java.time.Instant verifiedAtInstant =
                java.time.Instant.parse(
                    verifiedAt
                );

            return !verifiedAtInstant.isBefore(
                issuedAtInstant
            );

        } catch (Exception error) {

            return false;
        }
    }


    private boolean isWalletRechargePaymentMethod(
        String value
    ) {

        return (
            "UPI".equals(
                value
            ) ||
            "PHONEPE".equals(
                value
            ) ||
            "GOOGLE_PAY".equals(
                value
            ) ||
            "PAYTM".equals(
                value
            ) ||
            "RAZORPAY".equals(
                value
            ) ||
            "BANK_TRANSFER".equals(
                value
            ) ||
            "OTHER".equals(
                value
            )
        );
    }


    private boolean isWalletRechargePaymentSource(
        String value
    ) {

        return (
            "PHONEPE".equals(
                value
            ) ||
            "RAZORPAY".equals(
                value
            ) ||
            "UPI".equals(
                value
            ) ||
            "GOOGLE_PAY".equals(
                value
            ) ||
            "PAYTM".equals(
                value
            ) ||
            "BANK_TRANSFER".equals(
                value
            ) ||
            "MANUAL".equals(
                value
            )
        );
    }


    private boolean isOptionalWalletRechargeString(
        JSONObject value,
        String key
    ) {

        if (!value.has(key)) {
            return true;
        }

        if (value.isNull(key)) {
            return false;
        }

        return normalizeRequiredString(
            value.optString(
                key,
                null
            )
        ) != null;
    }


    private boolean isPositiveSafeControlInteger(
        Object value
    ) {

        if (!(value instanceof Number)) {
            return false;
        }

        double number =
            ((Number) value)
                .doubleValue();

        return (
            Double.isFinite(
                number
            ) &&
            number >
                0.0d &&
            number <=
                9007199254740991.0d &&
            Math.rint(
                number
            ) ==
                number
        );
    }


    private void ensureUniqueWalletRechargeAuthorizations(
        JSONArray authorizations
    ) {

        java.util.HashSet<String> packageIds =
            new java.util.HashSet<>();

        java.util.HashSet<String> paymentReferences =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < authorizations.length();
            index++
        ) {

            JSONObject authorization =
                authorizations.optJSONObject(
                    index
                );

            if (
                authorization == null ||
                !isValidWalletRechargeAuthorization(
                    authorization
                )
            ) {

                throw new IllegalStateException(
                    "FINORA Wallet Recharge authorization validation failed."
                );
            }

            String packageId =
                authorization.optString(
                    "packageId",
                    ""
                );

            String paymentReference =
                authorization.optString(
                    "paymentReference",
                    ""
                );

            if (
                !packageIds.add(
                    packageId
                ) ||
                !paymentReferences.add(
                    paymentReference
                )
            ) {

                throw new IllegalStateException(
                    "FINORA Wallet Recharge authorization collection contains duplicate identities."
                );
            }
        }
    }

    // PRICING POLICY VALIDATION
    // ========================================================

    private boolean isValidPricingPolicy(
        JSONObject value
    ) {

        if (value == null) {
            return false;
        }

        String bindingKeyId =
            normalizeRequiredString(
                value.optString(
                    "bindingKeyId",
                    null
                )
            );

        String fingerprintAlgorithm =
            normalizeRequiredString(
                value.optString(
                    "fingerprintAlgorithm",
                    null
                )
            );

        String publicKeyFingerprint =
            normalizeRequiredString(
                value.optString(
                    "publicKeyFingerprint",
                    null
                )
            );

        String issuedAt =
            normalizeRequiredString(
                value.optString(
                    "issuedAt",
                    null
                )
            );

        JSONArray overrides =
            value.optJSONArray(
                "overrides"
            );

        if (
            !hasRequiredString(
                value,
                "overrideSetId"
            ) ||
            !hasRequiredString(
                value,
                "ownerId"
            ) ||
            !hasRequiredString(
                value,
                "businessId"
            ) ||
            !hasRequiredString(
                value,
                "branchId"
            ) ||
            !hasRequiredString(
                value,
                "installationId"
            ) ||
            bindingKeyId == null ||
            !"SHA-256".equals(
                fingerprintAlgorithm
            ) ||
            publicKeyFingerprint == null ||
            !publicKeyFingerprint.matches(
                "[0-9a-f]{64}"
            ) ||
            !bindingKeyMatchesProfileFingerprint(
                bindingKeyId,
                publicKeyFingerprint
            ) ||
            issuedAt == null ||
            !isCanonicalControlTimestamp(
                issuedAt
            ) ||
            overrides == null ||
            value.optInt(
                "schemaVersion",
                -1
            ) != 1
        ) {
            return false;
        }

        java.util.HashSet<String> overrideIds =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < overrides.length();
            index++
        ) {

            JSONObject rule =
                overrides.optJSONObject(
                    index
                );

            if (
                rule == null ||
                !isValidPricingOverrideRule(
                    rule
                )
            ) {
                return false;
            }

            String overrideId =
                normalizeRequiredString(
                    rule.optString(
                        "overrideId",
                        null
                    )
                );

            if (
                overrideId == null ||
                !overrideIds.add(
                    overrideId
                )
            ) {
                return false;
            }
        }

        return !hasOverlappingPricingOverrideWindows(
            overrides
        );
    }


    private boolean isValidPricingOverrideRule(
        JSONObject rule
    ) {

        if (rule == null) {
            return false;
        }

        String overrideId =
            normalizeRequiredString(
                rule.optString(
                    "overrideId",
                    null
                )
            );

        String chargeCode =
            normalizeRequiredString(
                rule.optString(
                    "chargeCode",
                    null
                )
            );

        String model =
            normalizeRequiredString(
                rule.optString(
                    "model",
                    null
                )
            );

        String currency =
            normalizeRequiredString(
                rule.optString(
                    "currency",
                    null
                )
            );

        String validFrom =
            normalizeRequiredString(
                rule.optString(
                    "validFrom",
                    null
                )
            );

        String validUntil =
            normalizeRequiredString(
                rule.optString(
                    "validUntil",
                    null
                )
            );

        Object amountValue =
            rule.opt(
                "amount"
            );

        if (
            overrideId == null ||
            !"LOAN_DISBURSEMENT".equals(
                chargeCode
            ) ||
            !"FIXED_PRICE_OVERRIDE".equals(
                model
            ) ||
            !"INR".equals(
                currency
            ) ||
            validFrom == null ||
            validUntil == null ||
            !isCanonicalControlTimestamp(
                validFrom
            ) ||
            !isCanonicalControlTimestamp(
                validUntil
            ) ||
            !(amountValue instanceof Number) ||
            rule.optInt(
                "schemaVersion",
                -1
            ) != 1
        ) {
            return false;
        }

        double amount =
            ((Number) amountValue)
                .doubleValue();

        if (
            !Double.isFinite(
                amount
            ) ||
            amount <=
                0.0d
        ) {
            return false;
        }

        try {

            java.time.Instant from =
                java.time.Instant.parse(
                    validFrom
                );

            java.time.Instant until =
                java.time.Instant.parse(
                    validUntil
                );

            return until.isAfter(
                from
            );

        } catch (Exception error) {

            return false;
        }
    }


    private boolean hasOverlappingPricingOverrideWindows(
        JSONArray overrides
    ) {

        for (
            int leftIndex = 0;
            leftIndex < overrides.length();
            leftIndex++
        ) {

            JSONObject left =
                overrides.optJSONObject(
                    leftIndex
                );

            if (left == null) {
                return true;
            }

            String leftCharge =
                normalizeRequiredString(
                    left.optString(
                        "chargeCode",
                        null
                    )
                );

            String leftFromText =
                normalizeRequiredString(
                    left.optString(
                        "validFrom",
                        null
                    )
                );

            String leftUntilText =
                normalizeRequiredString(
                    left.optString(
                        "validUntil",
                        null
                    )
                );

            if (
                leftCharge == null ||
                leftFromText == null ||
                leftUntilText == null
            ) {
                return true;
            }

            java.time.Instant leftFrom;
            java.time.Instant leftUntil;

            try {

                leftFrom =
                    java.time.Instant.parse(
                        leftFromText
                    );

                leftUntil =
                    java.time.Instant.parse(
                        leftUntilText
                    );

            } catch (Exception error) {

                return true;
            }

            for (
                int rightIndex =
                    leftIndex + 1;
                rightIndex < overrides.length();
                rightIndex++
            ) {

                JSONObject right =
                    overrides.optJSONObject(
                        rightIndex
                    );

                if (right == null) {
                    return true;
                }

                String rightCharge =
                    normalizeRequiredString(
                        right.optString(
                            "chargeCode",
                            null
                        )
                    );

                if (
                    !leftCharge.equals(
                        rightCharge
                    )
                ) {
                    continue;
                }

                String rightFromText =
                    normalizeRequiredString(
                        right.optString(
                            "validFrom",
                            null
                        )
                    );

                String rightUntilText =
                    normalizeRequiredString(
                        right.optString(
                            "validUntil",
                            null
                        )
                    );

                if (
                    rightFromText == null ||
                    rightUntilText == null
                ) {
                    return true;
                }

                try {

                    java.time.Instant rightFrom =
                        java.time.Instant.parse(
                            rightFromText
                        );

                    java.time.Instant rightUntil =
                        java.time.Instant.parse(
                            rightUntilText
                        );

                    if (
                        leftFrom.isBefore(
                            rightUntil
                        ) &&
                        rightFrom.isBefore(
                            leftUntil
                        )
                    ) {
                        return true;
                    }

                } catch (Exception error) {

                    return true;
                }
            }
        }

        return false;
    }


    private void ensureUniquePricingPolicies(
        JSONArray pricingPolicies
    ) {

        java.util.HashSet<String> scopes =
            new java.util.HashSet<>();

        java.util.HashSet<String> overrideSetIds =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < pricingPolicies.length();
            index++
        ) {

            JSONObject policy =
                pricingPolicies.optJSONObject(
                    index
                );

            if (
                policy == null ||
                !isValidPricingPolicy(
                    policy
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Pricing Policy validation failed."
                );
            }

            String overrideSetId =
                policy.optString(
                    "overrideSetId",
                    ""
                );

            String scope =
                policy.optString(
                    "ownerId",
                    ""
                ) +
                "\u0000" +
                policy.optString(
                    "businessId",
                    ""
                ) +
                "\u0000" +
                policy.optString(
                    "branchId",
                    ""
                ) +
                "\u0000" +
                policy.optString(
                    "installationId",
                    ""
                );

            if (
                !scopes.add(
                    scope
                ) ||
                !overrideSetIds.add(
                    overrideSetId
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Pricing Policy collection contains duplicate identities."
                );
            }
        }
    }

    private void validateControlPackage(
        JSONObject controlPackage
    ) {
        if (
            !CONTROL_VERSION.equals(
                controlPackage.optString(
                    "version",
                    ""
                )
            )
        ) {
            throw new IllegalStateException(
                "Unsupported FINORA Control Store package version."
            );
        }

        JSONArray activations =
            controlPackage.optJSONArray(
                "activations"
            );

        JSONArray entitlements =
            controlPackage.optJSONArray(
                "storageEntitlements"
            );

        JSONArray branchAccessGrants =
            controlPackage.optJSONArray(
                "branchAccessGrants"
            );

        JSONArray branchAccessRenewalHistory =
            controlPackage.optJSONArray(
                "branchAccessRenewalHistory"
            );

        JSONArray businessProfiles =
            controlPackage.optJSONArray(
                "businessProfiles"
            );

        JSONArray pricingPolicies =
            controlPackage.optJSONArray(
                "pricingPolicies"
            );

        JSONArray walletRechargeAuthorizations =
            controlPackage.optJSONArray(
                "walletRechargeAuthorizations"
            );

        String updatedAt =
            normalizeRequiredString(
                controlPackage.optString(
                    "updatedAt",
                    null
                )
            );

        if (
            activations == null ||
            entitlements == null ||
            updatedAt == null
        ) {
            throw new IllegalStateException(
                "FINORA Control Store package validation failed."
            );
        }

        /*
         * branchAccessGrants is optional only for compatibility
         * with encrypted Control Stores written before the
         * Branch Access Engine existed.
         *
         * If the property exists, it MUST be a JSON array.
         */
        if (
            controlPackage.has(
                "branchAccessGrants"
            ) &&
            !controlPackage.isNull(
                "branchAccessGrants"
            ) &&
            branchAccessGrants == null
        ) {
            throw new IllegalStateException(
                "FINORA Branch Access Grant collection validation failed."
            );
        }

        /*
         * branchAccessRenewalHistory is optional only for
         * compatibility with encrypted Control Stores written
         * before Subscription Renewal History support existed.
         */
        if (
            controlPackage.has(
                "branchAccessRenewalHistory"
            ) &&
            !controlPackage.isNull(
                "branchAccessRenewalHistory"
            ) &&
            branchAccessRenewalHistory == null
        ) {
            throw new IllegalStateException(
                "FINORA Branch Access Renewal History collection validation failed."
            );
        }
        if (
            controlPackage.has(
                "installation"
            ) &&
            !controlPackage.isNull(
                "installation"
            )
        ) {
            JSONObject installation =
                controlPackage.optJSONObject(
                    "installation"
                );

            if (
                installation == null ||
                !isValidInstallation(
                    installation
                )
            ) {

                throw new IllegalStateException(
                    "FINORA installation identity validation failed."
                );
            }
        }

        for (
            int index = 0;
            index < activations.length();
            index++
        ) {
            JSONObject activation =
                activations.optJSONObject(
                    index
                );

            if (
                activation == null ||
                !isValidActivation(
                    activation
                )
            ) {
                throw new IllegalStateException(
                    "FINORA branch activation validation failed."
                );
            }
        }

        for (
            int index = 0;
            index < entitlements.length();
            index++
        ) {
            JSONObject entitlement =
                entitlements.optJSONObject(
                    index
                );

            if (
                entitlement == null ||
                !isValidEntitlement(
                    entitlement
                )
            ) {
                throw new IllegalStateException(
                    "FINORA storage entitlement validation failed."
                );
            }
        }

        if (branchAccessGrants != null) {
            for (
                int index = 0;
                index < branchAccessGrants.length();
                index++
            ) {
                JSONObject grant =
                    branchAccessGrants.optJSONObject(
                        index
                    );

                if (
                    grant == null ||
                    !isValidBranchAccessGrant(
                        grant
                    )
                ) {
                    throw new IllegalStateException(
                        "FINORA Branch Access Grant validation failed."
                    );
                }
            }
        }

        if (branchAccessRenewalHistory != null) {
            for (
                int index = 0;
                index < branchAccessRenewalHistory.length();
                index++
            ) {
                JSONObject record =
                    branchAccessRenewalHistory.optJSONObject(
                        index
                    );

                if (
                    record == null ||
                    !isValidBranchAccessRenewalHistoryRecord(
                        record
                    )
                ) {
                    throw new IllegalStateException(
                        "FINORA Branch Access Renewal History record validation failed."
                    );
                }
            }
        }
        ensureUniqueActivations(
            activations
        );

        ensureUniqueEntitlements(
            entitlements
        );

        if (branchAccessGrants != null) {
            ensureUniqueBranchAccessGrants(
                branchAccessGrants
            );
        }

        if (branchAccessRenewalHistory != null) {
            ensureUniqueBranchAccessRenewalHistory(
                branchAccessRenewalHistory
            );
        }
        /*
         * businessProfiles is optional only for encrypted
         * Control Stores written before Phase-4 Business Profile
         * provisioning existed.
         *
         * Once present it must be a valid JSON array containing
         * unique, fully validated signed profile records.
         */
        if (businessProfiles == null) {

            if (
                controlPackage.has(
                    "businessProfiles"
                ) &&
                !controlPackage.isNull(
                    "businessProfiles"
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Business Profile collection is invalid."
                );
            }

        } else {

            ensureUniqueBusinessProfiles(
                businessProfiles
            );
        }
        /*
         * pricingPolicies is optional for encrypted Control
         * Stores written before Phase-7 Pricing Policy support.
         *
         * Once present it must contain fully validated,
         * unique authoritative Pricing Policy records.
         */
        if (pricingPolicies == null) {

            if (
                controlPackage.has(
                    "pricingPolicies"
                ) &&
                !controlPackage.isNull(
                    "pricingPolicies"
                )
            ) {
                throw new IllegalStateException(
                    "FINORA Pricing Policy collection is invalid."
                );
            }

        } else {

            ensureUniquePricingPolicies(
                pricingPolicies
            );
        }

        /*
         * walletRechargeAuthorizations is optional for
         * encrypted Control Stores written before Phase-9
         * Signed Wallet Recharge authorization support.
         *
         * Once present it must contain fully validated,
         * unique verified Recharge authorization records.
         */
        if (walletRechargeAuthorizations == null) {

            if (
                controlPackage.has(
                    "walletRechargeAuthorizations"
                ) &&
                !controlPackage.isNull(
                    "walletRechargeAuthorizations"
                )
            ) {

                throw new IllegalStateException(
                    "FINORA Wallet Recharge authorization collection is invalid."
                );
            }

        } else {

            ensureUniqueWalletRechargeAuthorizations(
                walletRechargeAuthorizations
            );
        }
    }
// ========================================================
    // INSTALLATION VALIDATION
    // ========================================================

    private boolean isValidInstallation(
        JSONObject value
    ) {
        boolean hasBusinessCode =
            value.has(
                "businessCode"
            );

        boolean hasBranchCode =
            value.has(
                "branchCode"
            );

        if (
            hasBusinessCode !=
            hasBranchCode
        ) {
            return false;
        }

        if (
            hasBusinessCode &&
            (
                !hasRequiredString(
                    value,
                    "businessCode"
                ) ||
                !hasRequiredString(
                    value,
                    "branchCode"
                )
            )
        ) {
            return false;
        }

        return (
            hasRequiredString(
                value,
                "installationId"
            ) &&
            hasRequiredString(
                value,
                "ownerId"
            ) &&
            hasRequiredString(
                value,
                "businessId"
            ) &&
            hasRequiredString(
                value,
                "branchId"
            ) &&
            hasRequiredString(
                value,
                "createdAt"
            ) &&
            hasRequiredString(
                value,
                "updatedAt"
            ) &&
            value.optInt(
                "schemaVersion",
                -1
            ) == 1
        );
    }

    // ========================================================
    // ACTIVATION VALIDATION
    // ========================================================

    private boolean isValidActivation(
        JSONObject value
    ) {
        String status =
            value.optString(
                "status",
                ""
            );

        boolean validStatus =
            "PENDING".equals(
                status
            ) ||
            "ACTIVE".equals(
                status
            ) ||
            "SUSPENDED".equals(
                status
            ) ||
            "DEACTIVATED".equals(
                status
            );

        boolean activatedAtValid =
            !value.has(
                "activatedAt"
            ) ||
            value.isNull(
                "activatedAt"
            ) ||
            hasRequiredString(
                value,
                "activatedAt"
            );

        return (
            hasRequiredString(
                value,
                "activationId"
            ) &&
            hasRequiredString(
                value,
                "ownerId"
            ) &&
            hasRequiredString(
                value,
                "businessId"
            ) &&
            hasRequiredString(
                value,
                "branchId"
            ) &&
            validStatus &&
            activatedAtValid &&
            hasRequiredString(
                value,
                "createdAt"
            ) &&
            hasRequiredString(
                value,
                "updatedAt"
            ) &&
            value.optInt(
                "schemaVersion",
                -1
            ) == 1
        );
    }

        // ========================================================
    // BRANCH ACCESS GRANT VALIDATION
    // ========================================================

    private boolean isCanonicalControlTimestamp(
        String value
    ) {
        String normalized =
            normalizeRequiredString(
                value
            );

        if (normalized == null) {
            return false;
        }

        try {
            java.time.Instant.parse(
                normalized
            );

            return true;

        } catch (Exception error) {
            return false;
        }
    }

    private boolean isOptionalGrantString(
        JSONObject value,
        String key
    ) {
        return (
            !value.has(
                key
            ) ||
            value.isNull(
                key
            ) ||
            value.optString(
                key,
                null
            ) != null
        );
    }

    private boolean isValidRegistrationPayment(
        JSONObject value
    ) {
        if (value == null) {
            return false;
        }

        double amount =
            value.optDouble(
                "amount",
                Double.NaN
            );

        String paymentMode =
            value.optString(
                "paymentMode",
                ""
            );

        boolean validPaymentMode =
            "CASH".equals(
                paymentMode
            ) ||
            "UPI".equals(
                paymentMode
            ) ||
            "BANK_TRANSFER".equals(
                paymentMode
            ) ||
            "OTHER".equals(
                paymentMode
            );

        return (
            !Double.isNaN(
                amount
            ) &&
            !Double.isInfinite(
                amount
            ) &&
            amount > 0.0d &&
            hasRequiredString(
                value,
                "currency"
            ) &&
            validPaymentMode &&
            isCanonicalControlTimestamp(
                value.optString(
                    "paidAt",
                    null
                )
            ) &&
            value.has(
                "refundable"
            ) &&
            !value.optBoolean(
                "refundable",
                true
            ) &&
            isOptionalGrantString(
                value,
                "reference"
            ) &&
            isOptionalGrantString(
                value,
                "remarks"
            )
        );
    }

    private boolean isValidBranchAccessGrant(
        JSONObject value
    ) {
        String accessType =
            value.optString(
                "accessType",
                ""
            );

                String storageMode =
            value.optString(
                "storageMode",
                ""
            );

        if (
            !"LOCAL".equals(
                storageMode
            ) &&
            !"USB".equals(
                storageMode
            )
        ) {
            return false;
        }

String administrativeStatus =
            value.optString(
                "administrativeStatus",
                ""
            );

        boolean validAdministrativeStatus =
            "ACTIVE".equals(
                administrativeStatus
            ) ||
            "SUSPENDED".equals(
                administrativeStatus
            ) ||
            "REVOKED".equals(
                administrativeStatus
            );

        JSONObject validity =
            value.optJSONObject(
                "validity"
            );

        if (
            !hasRequiredString(
                value,
                "grantId"
            ) ||
            !hasRequiredString(
                value,
                "userId"
            ) ||
            !hasRequiredString(
                value,
                "ownerId"
            ) ||
            !hasRequiredString(
                value,
                "businessId"
            ) ||
            !hasRequiredString(
                value,
                "branchId"
            ) ||
            !validAdministrativeStatus ||
            validity == null ||
            !isCanonicalControlTimestamp(
                validity.optString(
                    "validFrom",
                    null
                )
            ) ||
            !isCanonicalControlTimestamp(
                validity.optString(
                    "validUntil",
                    null
                )
            ) ||
            !isCanonicalControlTimestamp(
                value.optString(
                    "createdAt",
                    null
                )
            ) ||
            !isCanonicalControlTimestamp(
                value.optString(
                    "updatedAt",
                    null
                )
            ) ||
            value.optInt(
                "schemaVersion",
                -1
            ) != 1
        ) {
            return false;
        }

        java.time.Instant validFrom;
        java.time.Instant validUntil;
        java.time.Instant createdAt;
        java.time.Instant updatedAt;

        try {
            validFrom =
                java.time.Instant.parse(
                    validity.getString(
                        "validFrom"
                    )
                );

            validUntil =
                java.time.Instant.parse(
                    validity.getString(
                        "validUntil"
                    )
                );

            createdAt =
                java.time.Instant.parse(
                    value.getString(
                        "createdAt"
                    )
                );

            updatedAt =
                java.time.Instant.parse(
                    value.getString(
                        "updatedAt"
                    )
                );

        } catch (Exception error) {
            return false;
        }

        if (
            !validUntil.isAfter(
                validFrom
            ) ||
            updatedAt.isBefore(
                createdAt
            )
        ) {
            return false;
        }

        if (
            "REGISTERED".equals(
                accessType
            )
        ) {
            // FINORA_P184_REGISTERED_NULL_PAIR
            // Server-First V2 REGISTERED grants may carry both
            // registration fields as null. Partial metadata is invalid.
            boolean hasPayment =
                value.has("registrationPayment") &&
                !value.isNull("registrationPayment");

            boolean hasCycle =
                value.has("registrationCycle") &&
                !value.isNull("registrationCycle");

            if (hasPayment != hasCycle) {
                return false;
            }

            if (hasPayment) {
                JSONObject registrationPayment =
                    value.optJSONObject("registrationPayment");

                Object cycleValue =
                    value.opt("registrationCycle");

                if (
                    !isValidRegistrationPayment(
                        registrationPayment
                    ) ||
                    !(cycleValue instanceof Number) ||
                    ((Number) cycleValue).doubleValue() < 1 ||
                    ((Number) cycleValue).doubleValue() !=
                        ((Number) cycleValue).intValue()
                ) {
                    return false;
                }
            }

            /*
             * REGISTERED and DEMO are mutually exclusive
             * discriminated grant variants.
             */
            if (
                value.has(
                    "demoId"
                ) &&
                !value.isNull(
                    "demoId"
                )
            ) {
                return false;
            }

            return true;
        }

        if (
            "DEMO".equals(
                accessType
            )
        ) {
            if (
                !hasRequiredString(
                    value,
                    "demoId"
                ) ||
                !isOptionalGrantString(
                    value,
                    "demoRemarks"
                )
            ) {
                return false;
            }

            if (
                (
                    value.has(
                        "registrationPayment"
                    ) &&
                    !value.isNull(
                        "registrationPayment"
                    )
                ) ||
                (
                    value.has(
                        "registrationCycle"
                    ) &&
                    !value.isNull(
                        "registrationCycle"
                    )
                )
            ) {
                return false;
            }

            return true;
        }

        return false;
    }

    private boolean isValidBranchAccessRenewalHistoryRecord(
        JSONObject value
    ) {
        if (
            value == null ||
            value.optInt(
                "schemaVersion",
                -1
            ) != 1 ||
            !hasRequiredString(
                value,
                "packageId"
            ) ||
            !hasRequiredString(
                value,
                "issuerId"
            ) ||
            value.optLong(
                "sequence",
                -1L
            ) <= 0L ||
            !"RENEW".equals(
                value.optString(
                    "action",
                    ""
                )
            ) ||
            !hasRequiredString(
                value,
                "ownerId"
            ) ||
            !hasRequiredString(
                value,
                "businessId"
            ) ||
            !hasRequiredString(
                value,
                "branchId"
            ) ||
            !hasRequiredString(
                value,
                "installationId"
            ) ||
            !isCanonicalControlTimestamp(
                value.optString(
                    "appliedAt",
                    null
                )
            )
        ) {
            return false;
        }

        JSONObject accessGrant =
            value.optJSONObject(
                "accessGrant"
            );

        if (
            accessGrant == null ||
            !isValidBranchAccessGrant(
                accessGrant
            ) ||
            !"REGISTERED".equals(
                accessGrant.optString(
                    "accessType",
                    ""
                )
            )
        ) {
            return false;
        }

        return (
            value.optString(
                "ownerId",
                ""
            ).equals(
                accessGrant.optString(
                    "ownerId",
                    ""
                )
            ) &&
            value.optString(
                "businessId",
                ""
            ).equals(
                accessGrant.optString(
                    "businessId",
                    ""
                )
            ) &&
            value.optString(
                "branchId",
                ""
            ).equals(
                accessGrant.optString(
                    "branchId",
                    ""
                )
            )
        );
    }
// ========================================================
    // ENTITLEMENT VALIDATION
    // ========================================================

        private boolean isCanonicalStorageFingerprint(
        String value
    ) {

        return (
            value != null &&
            value.matches(
                "[0-9a-f]{64}"
            )
        );
    }

    private boolean isValidStorageNativeBinding(
        JSONObject value
    ) {

        String installationId =
            normalizeRequiredString(
                value.optString(
                    "installationId",
                    null
                )
            );

        String bindingKeyId =
            normalizeRequiredString(
                value.optString(
                    "bindingKeyId",
                    null
                )
            );

        String fingerprintAlgorithm =
            normalizeRequiredString(
                value.optString(
                    "fingerprintAlgorithm",
                    null
                )
            );

        String publicKeyFingerprint =
            normalizeRequiredString(
                value.optString(
                    "publicKeyFingerprint",
                    null
                )
            );

        if (
            installationId == null ||
            bindingKeyId == null ||
            !"SHA-256".equals(
                fingerprintAlgorithm
            ) ||
            !isCanonicalStorageFingerprint(
                publicKeyFingerprint
            )
        ) {
            return false;
        }

        String expectedBindingKeyId =
            "FINORA-BINDING-" +
            publicKeyFingerprint
                .substring(
                    0,
                    32
                )
                .toUpperCase(
                    java.util.Locale.ROOT
                );

        return expectedBindingKeyId.equals(
            bindingKeyId
        );
    }

    private boolean isValidRuntimeNativeBinding(
        FinoraInstallationBindingCrypto.PublicBinding binding
    ) {
        if (
            binding == null ||
            normalizeRequiredString(
                binding.installationId
            ) == null ||
            normalizeRequiredString(
                binding.bindingKeyId
            ) == null ||
            !isCanonicalStorageFingerprint(
                binding.publicKeyFingerprint
            )
        ) {
            return false;
        }

        String expectedBindingKeyId =
            "FINORA-BINDING-" +
            binding.publicKeyFingerprint
                .substring(
                    0,
                    32
                )
                .toUpperCase(
                    java.util.Locale.ROOT
                );

        return expectedBindingKeyId.equals(
            binding.bindingKeyId
        );
    }
private boolean isValidEntitlement(
        JSONObject value
    ) {
        String storageMode =
            value.optString(
                "storageMode",
                ""
            );

        String status =
            value.optString(
                "status",
                ""
            );

        boolean validStorageMode =
            "LOCAL".equals(
                storageMode
            ) ||
            "USB".equals(
                storageMode
            );

        boolean validStatus =
            "ACTIVE".equals(
                status
            ) ||
            "SUSPENDED".equals(
                status
            ) ||
            "REVOKED".equals(
                status
            );

        return (
            hasRequiredString(
                value,
                "entitlementId"
            ) &&
            hasRequiredString(
                value,
                "userId"
            ) &&
            hasRequiredString(
                value,
                "ownerId"
            ) &&
            hasRequiredString(
                value,
                "businessId"
            ) &&
            hasRequiredString(
                value,
                "branchId"
            ) &&
            isValidStorageNativeBinding(
                value
            ) &&
            validStorageMode &&
            validStatus &&
            hasRequiredString(
                value,
                "activatedAt"
            ) &&
            hasRequiredString(
                value,
                "createdAt"
            ) &&
            hasRequiredString(
                value,
                "updatedAt"
            ) &&
            value.optInt(
                "schemaVersion",
                -1
            ) == 1
        );
    }

    // ========================================================
    // DUPLICATE ACTIVATION VALIDATION
    // ========================================================

    private void ensureUniqueActivations(
        JSONArray activations
    ) {
        java.util.HashSet<String> keys =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < activations.length();
            index++
        ) {
            JSONObject activation =
                activations.optJSONObject(
                    index
                );

            if (activation == null) {
                throw new IllegalStateException(
                    "Invalid FINORA branch activation."
                );
            }

            String key =
                activation.optString(
                    "ownerId",
                    ""
                ) +
                "::" +
                activation.optString(
                    "businessId",
                    ""
                ) +
                "::" +
                activation.optString(
                    "branchId",
                    ""
                );

            if (!keys.add(key)) {
                throw new IllegalStateException(
                    "Duplicate FINORA branch activation detected."
                );
            }
        }
    }

    // ========================================================
    // DUPLICATE ENTITLEMENT VALIDATION
    // ========================================================

    private void ensureUniqueEntitlements(
        JSONArray entitlements
    ) {
        java.util.HashSet<String> keys =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < entitlements.length();
            index++
        ) {
            JSONObject entitlement =
                entitlements.optJSONObject(
                    index
                );

            if (entitlement == null) {
                throw new IllegalStateException(
                    "Invalid FINORA storage entitlement."
                );
            }

            String key =
                entitlement.optString(
                    "userId",
                    ""
                ) +
                "::" +
                entitlement.optString(
                    "ownerId",
                    ""
                ) +
                "::" +
                entitlement.optString(
                    "businessId",
                    ""
                ) +
                "::" +
                entitlement.optString(
                    "branchId",
                    ""
                ) +
                "::" +
                entitlement.optString(
                    "storageMode",
                    ""
                );

            if (!keys.add(key)) {
                throw new IllegalStateException(
                    "Duplicate FINORA storage entitlement detected."
                );
            }
        }
    }

        // ========================================================
    // DUPLICATE BRANCH ACCESS VALIDATION
    // ========================================================

    private void ensureUniqueBranchAccessGrants(
        JSONArray grants
    ) {
        java.util.HashSet<String> keys =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < grants.length();
            index++
        ) {
            JSONObject grant =
                grants.optJSONObject(
                    index
                );

            if (grant == null) {
                throw new IllegalStateException(
                    "Invalid FINORA Branch Access Grant."
                );
            }

            String key =
                grant.optString(
                    "userId",
                    ""
                ) +
                "::" +
                grant.optString(
                    "ownerId",
                    ""
                ) +
                "::" +
                grant.optString(
                    "businessId",
                    ""
                ) +
                "::" +
                grant.optString(
                    "branchId",
                    ""
                );

            if (!keys.add(key)) {
                throw new IllegalStateException(
                    "Duplicate FINORA Branch Access Grant detected."
                );
            }
        }
    }

    private void ensureUniqueBranchAccessRenewalHistory(
        JSONArray history
    ) {
        java.util.HashSet<String> packageIds =
            new java.util.HashSet<>();

        for (
            int index = 0;
            index < history.length();
            index++
        ) {
            JSONObject record =
                history.optJSONObject(
                    index
                );

            if (record == null) {
                throw new IllegalStateException(
                    "Invalid FINORA Branch Access Renewal History record."
                );
            }

            String packageId =
                record.optString(
                    "packageId",
                    ""
                );

            if (!packageIds.add(packageId)) {
                throw new IllegalStateException(
                    "Duplicate FINORA Branch Access Renewal History package detected."
                );
            }
        }
    }
// ========================================================
    // STRING VALIDATION
    // ========================================================

    private boolean hasRequiredString(
        JSONObject value,
        String key
    ) {
        return normalizeRequiredString(
            value.optString(
                key,
                null
            )
        ) != null;
    }

    private String normalizeRequiredString(
        String value
    ) {
        if (value == null) {
            return null;
        }

        String normalized =
            value.trim();

        if (normalized.isEmpty()) {
            return null;
        }

        return normalized;
    }

    private String normalizeStorageMode(
        String value
    ) {
        String normalized =
            normalizeRequiredString(
                value
            );

        if (normalized == null) {
            return null;
        }

        if (
            "LOCAL".equals(
                normalized
            ) ||
            "USB".equals(
                normalized
            )
        ) {
            return normalized;
        }

        return null;
    }

    private void resolveLoginSessionResult(
        PluginCall call,
        FinoraBranchLoginSessionAuthority.SessionResult result
    ) {
        if (
            result == null ||
            !result.success ||
            result.data == null
        ) {
            resolveLoginSessionFailure(
                call,
                result == null
                    ? FinoraBranchLoginSessionAuthority
                        .ERROR_CONTROL_STATE_FAILED
                    : result.errorCode,
                result == null
                    ? "FINORA secure login session operation failed."
                    : result.error
            );
            return;
        }

        FinoraBranchLoginSessionAuthority.SessionView source =
            result.data;

        JSObject data =
            new JSObject();

        data.put(
            "sessionId",
            source.sessionId
        );

        data.put(
            "userId",
            source.userId
        );

        data.put(
            "username",
            source.username
        );

        data.put(
            "fullName",
            source.fullName
        );

        data.put(
            "role",
            source.role
        );

        data.put(
            "ownerId",
            source.ownerId
        );

        data.put(
            "businessId",
            source.businessId
        );

        data.put(
            "branchId",
            source.branchId
        );

        data.put(
            "storageMode",
            source.storageMode
        );

        data.put(
            "dataContext",
            source.dataContext
        );

        if (source.demoId != null) {
            data.put(
                "demoId",
                source.demoId
            );
        }

        data.put(
            "accessMode",
            source.accessMode
        );

        data.put(
            "loginTime",
            source.loginTime
        );

        data.put(
            "lastActivity",
            source.lastActivity
        );

        data.put(
            "validatedAt",
            source.validatedAt
        );

        JSObject response =
            createSuccessResult();

        response.put(
            "data",
            data
        );

        call.resolve(
            response
        );
    }

    private void resolveLoginSessionFailure(
        PluginCall call,
        String errorCode,
        String error
    ) {
        JSObject response =
            new JSObject();

        response.put(
            "success",
            false
        );

        if (
            errorCode != null &&
            !errorCode.trim().isEmpty()
        ) {
            response.put(
                "errorCode",
                errorCode
            );
        }

        response.put(
            "error",
            error == null ||
                error.trim().isEmpty()
                ? "FINORA secure login session operation failed."
                : error
        );

        call.resolve(
            response
        );
    }

    // ========================================================
    // RESULT HELPERS
    // ========================================================

    private JSObject createSuccessResult() {
        JSObject result =
            new JSObject();

        result.put(
            "success",
            true
        );

        return result;
    }

    private void resolveSuccess(
        PluginCall call
    ) {
        call.resolve(
            createSuccessResult()
        );
    }

    private void resolveBooleanSuccess(
        PluginCall call,
        boolean value
    ) {
        JSObject result =
            createSuccessResult();

        result.put(
            "data",
            value
        );

        call.resolve(
            result
        );
    }

    private void resolveFailure(
        PluginCall call,
        String message
    ) {
        JSObject result =
            new JSObject();

        result.put(
            "success",
            false
        );

        result.put(
            "error",
            message
        );

        call.resolve(
            result
        );
    }

    private void resolveFailure(
        PluginCall call,
        Exception error,
        String fallbackMessage
    ) {
        String message =
            error.getMessage();

        if (
            message == null ||
            message.trim().isEmpty()
        ) {
            message =
                fallbackMessage;
        }

        resolveFailure(
            call,
            message
        );
    }

    // ========================================================
    // END
    // ========================================================

    // ========================================================
    // RECIPIENT TRUST PRESENCE
    // ========================================================

    @PluginMethod
    public void hasRecipientTrust(
        PluginCall call
    ) {
        if (call == null) {
            return;
        }

        JSObject response =
            new JSObject();

        try {
            FinoraRecipientTrustStore trustStore =
                new FinoraRecipientTrustStore(
                    getContext()
                );

            boolean hasTrust =
                false;

            if (trustStore.exists()) {
                String storedTrust =
                    trustStore.read();

                hasTrust =
                    storedTrust != null &&
                    !storedTrust.trim().isEmpty();
            }

            response.put(
                "success",
                true
            );

            response.put(
                "data",
                hasTrust
            );
        }
        catch (Exception error) {
            response.put(
                "success",
                false
            );

            response.put(
                "data",
                false
            );

            response.put(
                "error",
                error.getMessage() != null
                    ? error.getMessage()
                    : "Unable to read FINORA recipient trust state."
            );
        }

        call.resolve(
            response
        );
    }

    // ========================================================
    // FINORA_C80_AUTH_R143_SAVED_OWNER_BRIDGE
    // Device-local encrypted credentials; never USB storage.
    // Save is intentionally NOT exposed until independent
    // authenticated Owner/Branch session checks are wired.
    // ========================================================

    @PluginMethod
    public void listSavedOwnerLogins(PluginCall call) {
        getBridge().execute(() -> {
            try {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", true);
                response.put("accounts", savedOwnerLoginVault.list());
                call.resolve(response);
            } catch (Exception ignored) {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", false);
                response.put("errorCode", "SAVED_LOGIN_VAULT_UNAVAILABLE");
                call.resolve(response);
            }
        });
    }

    @PluginMethod
    public void selectSavedOwnerLogin(PluginCall call) {
        final String id = call.getString("id");

        if (id == null || id.trim().isEmpty()) {
            call.reject("SAVED_ACCOUNT_ID_REQUIRED");
            return;
        }

        getBridge().execute(() -> {
            try {
                org.json.JSONObject record =
                    savedOwnerLoginVault.select(id);

                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", true);
                response.put("username", record.getString("username"));
                response.put("password", record.getString("password"));
                response.put("branchId", record.getString("branchId"));
                response.put("ownerId", record.getString("ownerId"));
                call.resolve(response);
            } catch (Exception ignored) {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", false);
                response.put("errorCode", "SAVED_ACCOUNT_SELECT_FAILED");
                call.resolve(response);
            }
        });
    }

    @PluginMethod
    public void removeSavedOwnerLogin(PluginCall call) {
        final String id = call.getString("id");

        if (id == null || id.trim().isEmpty()) {
            call.reject("SAVED_ACCOUNT_ID_REQUIRED");
            return;
        }

        getBridge().execute(() -> {
            try {
                boolean removed = savedOwnerLoginVault.remove(id);
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", true);
                response.put("removed", removed);
                call.resolve(response);
            } catch (Exception ignored) {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", false);
                response.put("errorCode", "SAVED_ACCOUNT_REMOVE_FAILED");
                call.resolve(response);
            }
        });
    }
    // ========================================================
    // FINORA_C80_AUTH_R145_VERIFIED_SAVE
    // Save is allowed only with explicit consent and a
    // currently server-validated native Reception session.
    // Branch/Owner identity is NEVER accepted from WebView.
    // ========================================================

    @PluginMethod
    public void saveSavedOwnerLogin(PluginCall call) {
        if (call == null) {
            return;
        }

        final Boolean consent = call.getBoolean("consent", false);
        final String handle = call.getString("sessionId");
        final String requestedUsername = call.getString("username");
        final String requestedPassword = call.getString("password");

        if (!Boolean.TRUE.equals(consent)) {
            com.getcapacitor.JSObject response =
                new com.getcapacitor.JSObject();
            response.put("success", false);
            response.put("errorCode", "EXPLICIT_CONSENT_REQUIRED");
            call.resolve(response);
            return;
        }

        if (handle == null ||
            !handle.matches("^[a-f0-9]{64}$") ||
            requestedUsername == null ||
            requestedUsername.trim().isEmpty() ||
            requestedPassword == null ||
            requestedPassword.isEmpty()) {

            com.getcapacitor.JSObject response =
                new com.getcapacitor.JSObject();
            response.put("success", false);
            response.put("errorCode", "INVALID_SAVE_LOGIN_REQUEST");
            call.resolve(response);
            return;
        }

        getBridge().execute(() -> {
            try {
                org.json.JSONObject validation =
                    FinoraNativeWalletSession
                        .validateAndroidReception(handle);

                if (!validation.optBoolean("success", false) ||
                    !validation.optBoolean(
                        "businessDataAccess", false) ||
                    !"BUSINESS_RECEPTION".equals(
                        validation.optString("sessionType", ""))) {
                    throw new IllegalStateException(
                        "RECEPTION_AUTHORIZATION_REQUIRED");
                }

                org.json.JSONObject principal =
                    validation.optJSONObject("principal");

                if (principal == null) {
                    throw new IllegalStateException(
                        "VERIFIED_PRINCIPAL_REQUIRED");
                }

                // Owner and Branch come only from server authority.
                // Username is bound to successful native login.
                final String branchId =
                    principal.optString("branchId", "").trim();
                final String ownerId =
                    principal.optString("ownerId", "").trim();
                final String username =
                    requestedUsername.trim();

                if (branchId.isEmpty() ||
                    ownerId.isEmpty() ||
                    !"OWNER".equals(
                        principal.optString("role", "")) ||
                    !FinoraNativeWalletSession
                        .matchesAuthenticatedLoginUsername(username)) {
                    throw new IllegalStateException(
                        "VERIFIED_OWNER_SCOPE_MISMATCH");
                }

                // Stable identity for one Owner within one branch.
                // Do not use a device-bound billing identifier.
                final String identity =
                    branchId + "\u0000" +
                    ownerId + "\u0000" +
                    username.toLowerCase(
                        java.util.Locale.ROOT);

                final byte[] digest =
                    java.security.MessageDigest.getInstance(
                        "SHA-256"
                    ).digest(
                        identity.getBytes(
                            java.nio.charset.StandardCharsets.UTF_8
                        )
                    );

                final StringBuilder accountId =
                    new StringBuilder(64);

                for (byte value : digest) {
                    accountId.append(String.format(
                        java.util.Locale.ROOT,
                        "%02x",
                        value & 255
                    ));
                }

                // FINORA_C81_A12_R1_BUSINESS_NAME
                // Authenticated PostgreSQL identity only.
                // Stable Owner/Branch account ID and password are unchanged.
                final org.json.JSONObject businessIdentityResult =
                    FinoraNativeWalletSession.verifiedBusinessIdentity();

                if (!businessIdentityResult.optBoolean("success", false)) {
                    throw new IllegalStateException(
                        "BUSINESS_NAME_SERVER_UNAVAILABLE");
                }

                final org.json.JSONObject businessIdentityResponse =
                    businessIdentityResult.optJSONObject("data");

                if (businessIdentityResponse == null ||
                    !businessIdentityResponse.optBoolean("ok", false) ||
                    !"FINORA_POSTGRESQL_BUSINESS_IDENTITY".equals(
                        businessIdentityResponse.optString("source", ""))) {
                    throw new IllegalStateException(
                        "BUSINESS_NAME_INVALID_RESPONSE");
                }

                final org.json.JSONObject verifiedBusinessIdentityRow =
                    businessIdentityResponse.optJSONObject("identity");

                if (verifiedBusinessIdentityRow == null ||
                    !ownerId.equals(
                        verifiedBusinessIdentityRow.optString("ownerId", "")) ||
                    !branchId.equals(
                        verifiedBusinessIdentityRow.optString("branchId", "")) ||
                    !principal.optString("businessId", "").equals(
                        verifiedBusinessIdentityRow.optString("businessId", "")) ||
                    !"USB".equals(
                        verifiedBusinessIdentityRow.optString("storageMode", ""))) {
                    throw new IllegalStateException(
                        "BUSINESS_NAME_SCOPE_MISMATCH");
                }

                final String branchLabel =
                    verifiedBusinessIdentityRow
                        .optString("businessName", "").trim();

                if (branchLabel.isEmpty() ||
                    branchLabel.length() > 256) {
                    throw new IllegalStateException(
                        "BUSINESS_NAME_INVALID");
                }

                org.json.JSONObject saved =
                    savedOwnerLoginVault.save(
                        accountId.toString(),
                        branchId,
                        ownerId,
                        username,
                        requestedPassword,
                        branchLabel
                    );

                // Password is intentionally excluded.
                com.getcapacitor.JSObject account =
                    new com.getcapacitor.JSObject();

                account.put("id", saved.getString("id"));
                account.put(
                    "branchId", saved.getString("branchId"));
                account.put(
                    "ownerId", saved.getString("ownerId"));
                account.put(
                    "username", saved.getString("username"));
                account.put(
                    "branchLabel", saved.getString("branchLabel"));
                account.put(
                    "savedAt", saved.getString("savedAt"));

                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();
                response.put("success", true);
                response.put("account", account);

                call.resolve(response);
            } catch (Exception error) {
                // FINORA_C80_AUTH_R160_SAFE_FAILURE_CLASSIFICATION
                // Only fixed codes may cross the native bridge.
                // Never expose raw exceptions, credentials,
                // principal content or Keystore internals.
                String code = "SAVED_LOGIN_STORAGE_FAILED";

                if (error instanceof IllegalStateException) {
                    String reason = error.getMessage();

                    if ("RECEPTION_AUTHORIZATION_REQUIRED".equals(reason) ||
                        "VERIFIED_PRINCIPAL_REQUIRED".equals(reason) ||
                        "VERIFIED_OWNER_SCOPE_MISMATCH".equals(reason)) {
                        code = reason;
                    } else {
                        code = "SAVED_LOGIN_STATE_FAILED";
                    }
                } else if (
                    error instanceof
                        java.security.GeneralSecurityException
                ) {
                    code = "SAVED_LOGIN_KEYSTORE_FAILED";
                } else if (
                    error instanceof java.io.IOException
                ) {
                    code = "SAVED_LOGIN_FILE_IO_FAILED";
                }

                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();

                response.put("success", false);
                response.put("errorCode", code);
                call.resolve(response);
            }
        });
    }
    // P1-684X: Account/Wallet authentication only.
    // Business and Reception authorization remain separate.
    @PluginMethod
    public void accountPasswordLogin(PluginCall call) {
        final String username = call.getString("username");
        final String password = call.getString("password");

        getBridge().execute(() -> {
            // FINORA_P1_695D_NATIVE_WALLET_SSO
            // Never expose server bearer credentials to WebView.
            org.json.JSONObject result =
                FinoraNativeWalletSession.login(username, password);

            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(result)
                );
            } catch (Exception ignored) {
                call.reject("NATIVE_WALLET_RESPONSE_INVALID");
            }
        });
    }


    // FINORA_P1_695G_SESSION_LIFECYCLE
    // FINORA_P1_720X2_NATIVE_AUTHORITY_BRIDGE
    @PluginMethod
    public void verifyAndroidBusinessAuthority(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        FinoraNativeWalletSession
                            .verifiedBusinessAuthority()
                    )
                );
            } catch (Exception ignored) {
                call.reject("BUSINESS_AUTHORITY_UNAVAILABLE");
            }
        });
    }
    // FINORA_P1_720Z2_CAPACITOR_BRIDGE
    @PluginMethod
    public void issueAndroidReception(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.issueAndroidReception()
                ));
            } catch (Exception ignored) {
                call.reject("RECEPTION_ISSUANCE_UNAVAILABLE");
            }
        });
    }

    @PluginMethod
    public void validateAndroidReception(PluginCall call) {
        final String handle = call.getString("sessionId");

        getBridge().execute(() -> {
            try {
                final org.json.JSONObject verifiedReception =
                    FinoraNativeWalletSession.validateAndroidReception(handle);

                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        verifiedReception
                    )
                );

                // PAISARULE C117-R189
                // Native verified principal only; best effort.
                if (
                    verifiedReception.optBoolean("success", false) &&
                    verifiedReception.optBoolean("businessDataAccess", false) &&
                    "BUSINESS_RECEPTION".equals(
                        verifiedReception.optString("sessionType", "")
                    )
                ) {
                    try {
                        com.finora.enterprise.usb.FinoraUsbStorage
                            .rememberVerifiedOwnerUsbFolder(
                                getContext(),
                                verifiedReception
                            );
                    } catch (Exception ignored) {
                        // Preference must never block Reception.
                    }
                }

                // FINORA_C81_A17_SAVED_LABEL_REFRESH
                // Run only after native successful Reception verification.
                // The caller cannot provide a business label or account scope.
                // This best-effort metadata refresh must never block Login.
                if (verifiedReception.optBoolean("success", false) &&
                    verifiedReception.optBoolean("businessDataAccess", false) &&
                    "BUSINESS_RECEPTION".equals(
                        verifiedReception.optString("sessionType", ""))) {
                    try {
                        final org.json.JSONObject authenticatedPrincipal =
                            verifiedReception.optJSONObject("principal");

                        if (authenticatedPrincipal != null &&
                            "OWNER".equals(
                                authenticatedPrincipal.optString("role", "")) &&
                            "USB".equals(
                                authenticatedPrincipal.optString("storageMode", ""))) {

                            final org.json.JSONObject verifiedIdentityResult =
                                FinoraNativeWalletSession.verifiedBusinessIdentity();

                            final org.json.JSONObject identityPayload =
                                verifiedIdentityResult.optJSONObject("data");

                            final org.json.JSONObject identityRow =
                                identityPayload == null
                                    ? null
                                    : identityPayload.optJSONObject("identity");

                            if (verifiedIdentityResult.optBoolean("success", false) &&
                                identityPayload != null &&
                                identityPayload.optBoolean("ok", false) &&
                                "FINORA_POSTGRESQL_BUSINESS_IDENTITY".equals(
                                    identityPayload.optString("source", "")) &&
                                identityRow != null &&
                                authenticatedPrincipal.optString("ownerId", "")
                                    .equals(identityRow.optString("ownerId", "")) &&
                                authenticatedPrincipal.optString("businessId", "")
                                    .equals(identityRow.optString("businessId", "")) &&
                                authenticatedPrincipal.optString("branchId", "")
                                    .equals(identityRow.optString("branchId", "")) &&
                                "USB".equals(identityRow.optString("storageMode", ""))) {

                                final String verifiedBusinessName =
                                    identityRow.optString("businessName", "").trim();

                                if (!verifiedBusinessName.isEmpty() &&
                                    verifiedBusinessName.length() <= 256) {

                                    final org.json.JSONArray savedAccounts =
                                        savedOwnerLoginVault.list();

                                    for (int index = 0;
                                         index < savedAccounts.length();
                                         index++) {

                                        final org.json.JSONObject saved =
                                            savedAccounts.getJSONObject(index);

                                        final String savedUsername =
                                            saved.optString("username", "");

                                        // FINORA_C81_A41_ANDROID_SCOPE_LABEL_REFRESH
                                        // The verified business identity is scoped
                                        // to this authenticated Owner and Branch.
                                        // Do not require a wallet username match.
                                        if (saved.optString("ownerId", "")
                                                .equals(authenticatedPrincipal.optString("ownerId", "")) &&
                                            saved.optString("branchId", "")
                                                .equals(authenticatedPrincipal.optString("branchId", "")) &&
                                            !savedUsername.trim().isEmpty()) {

                                            savedOwnerLoginVault.updateBusinessLabel(
                                                saved.getString("id"),
                                                saved.getString("branchId"),
                                                saved.getString("ownerId"),
                                                savedUsername,
                                                verifiedBusinessName
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    } catch (Exception ignored) {
                        // Never log account identities or credentials.
                        // Label refresh failure cannot alter Login outcome.
                    }
                }
            } catch (Exception ignored) {
                call.reject("RECEPTION_VALIDATION_UNAVAILABLE");
            }
        });
    }
    // FINORA_C80_AUTH_R59_NATIVE_TOUCH_BRIDGE
    // The renderer supplies only its opaque Reception handle.
    // Server bearer credentials remain exclusively in native memory.
    @PluginMethod
    public void touchAndroidReception(PluginCall call) {
        if (call == null) {
            return;
        }

        final String handle = call.getString("sessionId");

        getBridge().execute(() -> {
            try {
                // PAISARULE_R161_OWNER_TOUCH_ROTATION
                // Never trigger rotation from background timers.
                // Native touch finishes before native rotation starts.
                org.json.JSONObject touchResult =
                    FinoraNativeWalletSession.touchAndroidReception(handle);

                // Release gate remains closed until backend deployment,
                // response-contract tests and session-race tests PASS.
                final boolean ownerWalletRotationEnabled = true;

                if (ownerWalletRotationEnabled &&
                    touchResult.optBoolean("success", false)) {
                    try {
                        // No credentials or rotation response reach JS.
                        FinoraNativeWalletSession
                            .rotateAndroidOwnerWalletIfDue(handle);
                    } catch (Exception ignoredRotation) {
                        // Preserve original Business Touch result.
                    }
                }

                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        touchResult
                    )
                );
            } catch (Exception ignored) {
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();

                response.put("success", false);
                response.put(
                    "errorCode",
                    "BUSINESS_RENEWAL_FAILED"
                );

                call.resolve(response);
            }
        });
    }
    // FINORA_W9_J8_OWNER_CAPACITOR_RECHARGE
    // Server account token stays in FinoraNativeWalletSession.
    // This bridge cannot select a wallet or grant wallet credit.
    @PluginMethod
    public void submitServerWalletRecharge(PluginCall call) {
        if (call == null) {
            return;
        }

        final String walletId = call.getString("walletId");
        final Integer amountInr = call.getInt("amountInr");
        final String paymentMethod = call.getString("paymentMethod");
        final String idempotencyKey = call.getString("idempotencyKey");

        if (walletId == null ||
            !walletId.matches("[0-9]{8,12}") ||
            amountInr == null ||
            amountInr < 50 ||
            amountInr > 2000 ||
            (!"PHONEPE".equals(paymentMethod) &&
             !"GOOGLE_PAY".equals(paymentMethod)) ||
            idempotencyKey == null ||
            !idempotencyKey.matches(
                "(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
            )) {
            com.getcapacitor.JSObject response =
                new com.getcapacitor.JSObject();

            response.put("success", false);
            response.put("errorCode", "INVALID_REQUEST");
            call.resolve(response);
            return;
        }

        getBridge().execute(() -> {
            try {
                org.json.JSONObject result =
                    FinoraNativeWalletSession.submitOwnerRecharge(
                        getContext(),
                        walletId,
                        amountInr.intValue(),
                        paymentMethod,
                        idempotencyKey
                    );

                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(result)
                );
            } catch (Exception ignored) {
                // Do not clear the native session or pending intent.
                // A network outcome may be unknown.
                com.getcapacitor.JSObject response =
                    new com.getcapacitor.JSObject();

                response.put("success", false);
                response.put(
                    "errorCode",
                    "RECHARGE_OUTCOME_UNCONFIRMED"
                );

                call.resolve(response);
            }
        });
    }
    @PluginMethod
    public void getServerWalletBalance(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        FinoraNativeWalletSession.verifiedBalance()
                    )
                );
            } catch (Exception ignored) {
                FinoraNativeWalletSession.clear();
                call.reject("WALLET_BALANCE_RESPONSE_INVALID");
            }
        });
    }

    // Local token clearing only.
    // Server-side token revocation remains a separate requirement.
    // FINORA_P1_723H_NATIVE_PLUGIN_READS
    // FINORA_P1_725M_PLUGIN
    @PluginMethod
    public void getServerBusinessIdentity(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.verifiedBusinessIdentity()
                ));
            } catch (Exception ignored) {
                call.reject("BUSINESS_IDENTITY_READ_FAILED");
            }
        });
    }
    // FINORA_P1_729Z_NUMBERING_PLUGIN
    @PluginMethod
    public void getServerCustomerNumbering(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.verifiedCustomerNumbering()
                ));
            } catch (Exception ignored) {
                call.reject("NUMBERING_READ_FAILED");
            }
        });
    }

    // FINORA_P1_730M_RESERVATION_PLUGIN
    @PluginMethod
    public void reserveServerCustomerNumber(PluginCall call) {
        final String requestKey = call.getString("requestKey");
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.reserveCustomerNumber(requestKey)
                ));
            } catch (Exception ignored) {
                call.reject("NUMBERING_RESERVATION_FAILED");
            }
        });
    }

            @PluginMethod
    public void getServerWalletPricing(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.verifiedPricing()
                ));
            } catch (Exception ignored) {
                call.reject("PRICING_READ_FAILED");
            }
        });
    }

    @PluginMethod
    public void getServerWalletTransactions(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.verifiedTransactions()
                ));
            } catch (Exception ignored) {
                call.reject("TRANSACTIONS_READ_FAILED");
            }
        });
    }

    // FINORA_W9_J9_PLUGIN_RECOVERY
    // No UUID, bearer, or credential is returned to JavaScript.
    @PluginMethod
    public void getPendingServerWalletRecharge(PluginCall call) {
        if (call == null) return;

        getBridge().execute(() -> {
            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        FinoraNativeWalletSession.pendingOwnerRecharge(
                            getContext()
                        )
                    )
                );
            } catch (Exception ignored) {
                com.getcapacitor.JSObject result =
                    new com.getcapacitor.JSObject();

                result.put("success", false);
                result.put(
                    "errorCode",
                    "RECHARGE_INTENT_STORAGE_UNAVAILABLE"
                );
                call.resolve(result);
            }
        });
    }

    // Explicit user-triggered retry only.
    // The native encrypted store owns the original UUID.
    @PluginMethod
    public void resumeServerWalletRecharge(PluginCall call) {
        if (call == null) return;

        getBridge().execute(() -> {
            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        FinoraNativeWalletSession.resumeOwnerRecharge(
                            getContext()
                        )
                    )
                );
            } catch (Exception ignored) {
                com.getcapacitor.JSObject result =
                    new com.getcapacitor.JSObject();

                result.put("success", false);
                result.put(
                    "errorCode",
                    "RECHARGE_OUTCOME_UNCONFIRMED"
                );
                call.resolve(result);
            }
        });
    }
    @PluginMethod
    public void getServerWalletRecharges(PluginCall call) {
        getBridge().execute(() -> {
            try {
                call.resolve(com.getcapacitor.JSObject.fromJSONObject(
                    FinoraNativeWalletSession.verifiedRecharges()
                ));
            } catch (Exception ignored) {
                call.reject("RECHARGES_READ_FAILED");
            }
        });
    }

    @PluginMethod    public void clearServerWalletSession(PluginCall call) {
        // P1-695H: Run server revocation off the UI thread.
        getBridge().execute(() -> {
            try {
                call.resolve(
                    com.getcapacitor.JSObject.fromJSONObject(
                        FinoraNativeWalletSession.logout()
                    )
                );
            } catch (Exception ignored) {
                FinoraNativeWalletSession.clear();
                call.reject("WALLET_LOGOUT_RESPONSE_FAILED");
            }
        });
    }
    // FINORA_P1_693T_NATIVE_HEALTH
    // Health reachability only. Never authorizes Login or Reception.
    @PluginMethod
    public void checkServerHealth(PluginCall call) {
        getBridge().execute(() -> {
            boolean live = true;

            final String[] endpoints = {
                "https://api.finoraenterprise.com/health",
                "https://api.finoraenterprise.com/db-health"
            };

            for (String endpoint : endpoints) {
                java.net.HttpURLConnection connection = null;

                try {
                    java.net.URL url = new java.net.URL(endpoint);
                    connection = (java.net.HttpURLConnection)
                        url.openConnection();

                    connection.setRequestMethod("GET");
                    connection.setConnectTimeout(6000);
                    connection.setReadTimeout(6000);
                    connection.setUseCaches(false);
                    connection.setInstanceFollowRedirects(false);
                    connection.setRequestProperty(
                        "Accept", "application/json"
                    );

                    if (connection.getResponseCode() != 200) {
                        live = false;
                        break;
                    }
                } catch (Exception ignored) {
                    live = false;
                    break;
                } finally {
                    if (connection != null) {
                        connection.disconnect();
                    }
                }
            }

            com.getcapacitor.JSObject result =
                new com.getcapacitor.JSObject();

            result.put("live", live);
            call.resolve(result);
        });
    }

    // FINORA_AP04_R027_RECEIPT_PNG_SAVE_AS
    // Android system document picker for customer-facing PNG receipts.
    // This does not modify USB, wallet, branch, or business records.
    private byte[] pendingReceiptPngExportBytes;

    @PluginMethod
    public void saveReceiptPngAsDocument(PluginCall call) {
        if (call == null) {
            return;
        }

        if (pendingReceiptPngExportBytes != null) {
            call.reject("RECEIPT_EXPORT_ALREADY_IN_PROGRESS");
            return;
        }

        try {
            String filename = call.getString("filename");
            String encoded = call.getString("pngBase64");

            if (
                filename == null ||
                !filename.matches("[A-Za-z0-9_.-]{1,120}[.]png")
            ) {
                call.reject("INVALID_RECEIPT_PNG_FILENAME");
                return;
            }

            // Bound encoded input before decoding.
            if (
                encoded == null ||
                encoded.length() < 16 ||
                encoded.length() > 33554432
            ) {
                call.reject("INVALID_RECEIPT_PNG_SIZE");
                return;
            }

            byte[] decoded = android.util.Base64.decode(
                encoded,
                android.util.Base64.DEFAULT
            );

            if (
                decoded.length < 24 ||
                decoded.length > 25165824
            ) {
                call.reject("INVALID_RECEIPT_PNG_SIZE");
                return;
            }

            // Verify standard PNG signature.
            final int[] signature = {
                137, 80, 78, 71, 13, 10, 26, 10
            };

            for (int i = 0; i < signature.length; i++) {
                if ((decoded[i] & 255) != signature[i]) {
                    call.reject("INVALID_RECEIPT_PNG_SIGNATURE");
                    return;
                }
            }

            pendingReceiptPngExportBytes = decoded;

            android.content.Intent intent =
                new android.content.Intent(
                    android.content.Intent.ACTION_CREATE_DOCUMENT
                );

            intent.addCategory(
                android.content.Intent.CATEGORY_OPENABLE
            );

            intent.setType("image/png");

            intent.putExtra(
                android.content.Intent.EXTRA_TITLE,
                filename
            );

            intent.addFlags(
                android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );

            startActivityForResult(
                call,
                intent,
                "completeReceiptPngSaveAs"
            );
        } catch (Exception error) {
            pendingReceiptPngExportBytes = null;
            call.reject(
                "Unable to open Android receipt PNG Save As.",
                error
            );
        }
    }

    @com.getcapacitor.annotation.ActivityCallback
    private void completeReceiptPngSaveAs(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {
        byte[] pending = pendingReceiptPngExportBytes;
        pendingReceiptPngExportBytes = null;

        if (call == null) {
            return;
        }

        if (pending == null) {
            call.reject("RECEIPT_EXPORT_SESSION_UNAVAILABLE");
            return;
        }

        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {
            JSObject cancelled = new JSObject();
            cancelled.put("success", true);
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        try {
            android.net.Uri destination =
                result.getData().getData();

            try (
                java.io.OutputStream output =
                    getContext()
                        .getContentResolver()
                        .openOutputStream(destination, "wt")
            ) {
                if (output == null) {
                    throw new java.io.IOException(
                        "Cannot open selected receipt destination."
                    );
                }

                output.write(pending);
                output.flush();
            }

            JSObject completed = new JSObject();
            completed.put("success", true);
            completed.put("cancelled", false);
            completed.put("saved", true);
            call.resolve(completed);
        } catch (Exception error) {
            call.reject(
                "Unable to save receipt PNG to selected location.",
                error
            );
        }
    }

    // PAISARULE R172-B13
    // Only one native Backup Save As operation at a time.
    // Encrypted contents remain in Android process memory.
    private boolean paisaruleBackupExportBusy = false;

    private PaisaruleAndroidStorageBackupExport.Result
        pendingPaisaruleBackupExport = null;

    /**
     * Export the authenticated USB Business Backup V1.
     *
     * No renderer-supplied encryption key, USB path,
     * Owner identity, or Backup contents are accepted.
     */
    @PluginMethod
    public void exportPaisaruleBusinessBackup(
        PluginCall call
    ) {
        if (call == null) {
            return;
        }

        synchronized (this) {
            if (paisaruleBackupExportBusy) {
                call.reject("BACKUP_EXPORT_BUSY");
                return;
            }

            paisaruleBackupExportBusy = true;
            pendingPaisaruleBackupExport = null;
        }

        getBridge().execute(() -> {
            try {
                com.finora.enterprise.usb.FinoraUsbStorage storage =
                    new com.finora.enterprise.usb.FinoraUsbStorage(
                        getContext()
                    );

                // Revalidates the live Business Session,
                // Owner scope, generation and native key.
                PaisaruleAndroidStorageBackupExport.Result prepared =
                    FinoraNativeWalletSession
                        .preparePaisaruleAndroidBusinessBackup(
                            storage
                        );

                synchronized (this) {
                    if (!paisaruleBackupExportBusy) {
                        throw new IllegalStateException(
                            "BACKUP_EXPORT_CANCELLED"
                        );
                    }

                    pendingPaisaruleBackupExport = prepared;
                }

                String filename =
                    "Backup_PAISARULE_" +
                    new java.text.SimpleDateFormat(
                        "dd-MM-yyyy_hh.mma",
                        java.util.Locale.US
                    ).format(new java.util.Date()) +
                    ".paisarule";

                android.content.Intent intent =
                    new android.content.Intent(
                        android.content.Intent.ACTION_CREATE_DOCUMENT
                    );

                intent.addCategory(
                    android.content.Intent.CATEGORY_OPENABLE
                );

                intent.setType("application/octet-stream");

                intent.putExtra(
                    android.content.Intent.EXTRA_TITLE,
                    filename
                );

                intent.addFlags(
                    android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                );

                getActivity().runOnUiThread(() -> {
                    try {
                        startActivityForResult(
                            call,
                            intent,
                            "completePaisaruleBusinessBackupSaveAs"
                        );
                    } catch (Exception error) {
                        synchronized (this) {
                            pendingPaisaruleBackupExport = null;
                            paisaruleBackupExportBusy = false;
                        }

                        call.reject("BACKUP_SAVE_PICKER_FAILED");
                    }
                });
            } catch (Exception error) {
                synchronized (this) {
                    pendingPaisaruleBackupExport = null;
                    paisaruleBackupExportBusy = false;
                }

                call.reject("BACKUP_EXPORT_PREPARATION_FAILED");
            }
        });
    }

    @com.getcapacitor.annotation.ActivityCallback
    private void completePaisaruleBusinessBackupSaveAs(
        PluginCall call,
        androidx.activity.result.ActivityResult result
    ) {
        final PaisaruleAndroidStorageBackupExport.Result prepared;

        synchronized (this) {
            prepared = pendingPaisaruleBackupExport;
            pendingPaisaruleBackupExport = null;
        }

        if (call == null) {
            synchronized (this) {
                paisaruleBackupExportBusy = false;
            }
            return;
        }

        if (
            result == null ||
            result.getResultCode() !=
                android.app.Activity.RESULT_OK ||
            result.getData() == null ||
            result.getData().getData() == null
        ) {
            synchronized (this) {
                paisaruleBackupExportBusy = false;
            }

            JSObject cancelled = new JSObject();
            cancelled.put("success", true);
            cancelled.put("cancelled", true);
            cancelled.put("data", JSONObject.NULL);
            call.resolve(cancelled);
            return;
        }

        if (prepared == null) {
            synchronized (this) {
                paisaruleBackupExportBusy = false;
            }

            call.reject("BACKUP_PREPARED_DATA_UNAVAILABLE");
            return;
        }

        final android.net.Uri destination =
            result.getData().getData();

        getBridge().execute(() -> {
            try {
                if (!"content".equals(destination.getScheme())) {
                    throw new IllegalStateException(
                        "BACKUP_DESTINATION_INVALID"
                    );
                }

                // Confirm the actual provider-selected extension.
                String savedName = null;

                try (
                    android.database.Cursor cursor =
                        getContext()
                            .getContentResolver()
                            .query(
                                destination,
                                new String[] {
                                    android.provider.OpenableColumns
                                        .DISPLAY_NAME
                                },
                                null,
                                null,
                                null
                            )
                ) {
                    if (cursor != null && cursor.moveToFirst()) {
                        savedName = cursor.getString(0);
                    }
                }

                if (
                    savedName == null ||
                    !savedName.toLowerCase(
                        java.util.Locale.ROOT
                    ).endsWith(".paisarule")
                ) {
                    throw new IllegalStateException(
                        "BACKUP_EXTENSION_INVALID"
                    );
                }

                // Writer revalidates the server AFTER picker.
                // Login generation and branch key must match.
                JSONObject response =
                    FinoraNativeWalletSession
                        .savePaisaruleAndroidBusinessBackup(
                            getContext(),
                            destination,
                            prepared
                        );

                JSONObject data = response.optJSONObject("data");

                if (data == null ||
                    !response.optBoolean("success", false)) {
                    throw new IllegalStateException(
                        "BACKUP_SAVE_NOT_CONFIRMED"
                    );
                }

                data.put("fileName", savedName);

                call.resolve(
                    JSObject.fromJSONObject(response)
                );
            } catch (Exception error) {
                call.reject("BACKUP_SAVE_FAILED");
            } finally {
                synchronized (this) {
                    pendingPaisaruleBackupExport = null;
                    paisaruleBackupExportBusy = false;
                }
            }
        });
    }
    // FINORA_AP04_R028_RECEIPT_GALLERY_SAVE
    // Save customer-facing PNG images to an Android Gallery album.
    // Never writes branch storage, wallet, or server records.
    @PluginMethod
    public void saveReceiptPngToGallery(PluginCall call) {
        if (call == null) {
            return;
        }

        android.net.Uri createdUri = null;

        try {
            // MediaStore scoped storage requires Android 10+.
            // Do not silently fall back to unrestricted storage.
            if (
                android.os.Build.VERSION.SDK_INT <
                android.os.Build.VERSION_CODES.Q
            ) {
                call.reject("GALLERY_SAVE_REQUIRES_ANDROID_10");
                return;
            }

            String kind = call.getString("receiptType");
            String name = call.getString("filename");
            String encoded = call.getString("pngBase64");

            if (
                !("loan".equals(kind) || "collection".equals(kind))
            ) {
                call.reject("INVALID_RECEIPT_TYPE");
                return;
            }

            if (
                name == null ||
                !name.matches("[A-Za-z0-9_.-]{1,120}[.]png")
            ) {
                call.reject("INVALID_RECEIPT_FILENAME");
                return;
            }

            if (
                encoded == null ||
                encoded.length() < 32 ||
                encoded.length() > 33554432
            ) {
                call.reject("INVALID_RECEIPT_PNG_SIZE");
                return;
            }

            byte[] bytes = android.util.Base64.decode(
                encoded,
                android.util.Base64.DEFAULT
            );

            if (
                bytes.length < 24 ||
                bytes.length > 25165824
            ) {
                call.reject("INVALID_RECEIPT_PNG_SIZE");
                return;
            }

            final int[] signature = {
                137, 80, 78, 71, 13, 10, 26, 10
            };

            for (int i = 0; i < signature.length; i++) {
                if ((bytes[i] & 255) != signature[i]) {
                    call.reject("INVALID_PNG_SIGNATURE");
                    return;
                }
            }

            String album = "loan".equals(kind)
                ? "PAISARULE Loan Receipts"
                : "PAISARULE Collection Receipts";

            android.content.ContentValues values =
                new android.content.ContentValues();

            values.put(
                android.provider.MediaStore.Images.Media.DISPLAY_NAME,
                name
            );

            values.put(
                android.provider.MediaStore.Images.Media.MIME_TYPE,
                "image/png"
            );

            values.put(
                android.provider.MediaStore.Images.Media.RELATIVE_PATH,
                android.os.Environment.DIRECTORY_PICTURES +
                    "/" + album
            );

            values.put(
                android.provider.MediaStore.Images.Media.IS_PENDING,
                1
            );

            android.content.ContentResolver resolver =
                getContext().getContentResolver();

            createdUri = resolver.insert(
                android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                values
            );

            if (createdUri == null) {
                throw new java.io.IOException(
                    "Gallery did not allocate a receipt image."
                );
            }

            try (
                java.io.OutputStream output =
                    resolver.openOutputStream(createdUri, "w")
            ) {
                if (output == null) {
                    throw new java.io.IOException(
                        "Gallery receipt output unavailable."
                    );
                }

                output.write(bytes);
                output.flush();
            }

            android.content.ContentValues completed =
                new android.content.ContentValues();

            completed.put(
                android.provider.MediaStore.Images.Media.IS_PENDING,
                0
            );

            if (resolver.update(
                createdUri,
                completed,
                null,
                null
            ) != 1) {
                throw new java.io.IOException(
                    "Gallery receipt publication failed."
                );
            }

            JSObject success = new JSObject();
            success.put("success", true);
            success.put("saved", true);
            success.put("album", album);
            success.put("filename", name);
            call.resolve(success);

        } catch (Exception error) {
            if (createdUri != null) {
                try {
                    getContext()
                        .getContentResolver()
                        .delete(createdUri, null, null);
                } catch (Exception ignored) {
                    // Never hide the original save failure.
                }
            }

            call.reject(
                "Unable to save receipt PNG to Android Gallery.",
                error
            );
        }
    }
}
