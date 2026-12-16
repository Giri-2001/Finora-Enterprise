package com.finora.enterprise;

import android.os.Bundle;

import com.finora.enterprise.control.FinoraControlPlugin;
import com.finora.enterprise.control.PaisarulePdfPlugin;
import com.finora.enterprise.control.FinoraDeveloperControlCenterPlugin;
import com.finora.enterprise.control.FinoraControlBundleImportPlugin;
import com.finora.enterprise.control.FinoraRecipientTrustTransitionImportPlugin;
import com.finora.enterprise.control.FinoraRecipientTrustRecoveryImportPlugin;
import com.finora.enterprise.control.FinoraDevProvisioning;
import com.finora.enterprise.control.FinoraInstallationBindingCrypto;
import com.finora.enterprise.control.FinoraInstallationBindingService;
import com.finora.enterprise.usb.FinoraUsbPlugin;
import com.finora.enterprise.ui.FinoraFullscreenPlugin;
import com.finora.enterprise.ui.PaisaruleSystemBarsPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity
    extends BridgeActivity {

    @Override
    protected void onCreate(
        Bundle savedInstanceState
    ) {
        /*
         * IMPORTANT:
         *
         * Register FINORA native plugins BEFORE
         * BridgeActivity creates the Capacitor bridge.
         */
        // FINORA_P1_757C_VARIANT_NATIVE_REGISTRATION
        if (BuildConfig.FINORA_DEVELOPER_VARIANT) {
            registerPlugin(
                FinoraDeveloperControlCenterPlugin.class
            );
        } else {
            registerPlugin(
                FinoraControlPlugin.class
            );
        }

        registerPlugin(
            FinoraControlBundleImportPlugin.class
        );

        registerPlugin(
            FinoraRecipientTrustTransitionImportPlugin.class
        );

        registerPlugin(
            FinoraRecipientTrustRecoveryImportPlugin.class
        );

        registerPlugin(
            FinoraUsbPlugin.class
        );

        // PAISARULE_R173_P1_B1_R1
        registerPlugin(
            PaisarulePdfPlugin.class
        );
        registerPlugin(
            FinoraFullscreenPlugin.class
        );
        registerPlugin(PaisaruleSystemBarsPlugin.class);

        /*
         * Trusted Android development provisioning.
         *
         * - Native only.
         * - Requires explicit Activity intent extras.
         * - FinoraDevProvisioning itself rejects use when the
         *   installed application is not debuggable.
         * - Must run before the renderer starts so the global
         *   activation gate reads the newly provisioned state.
         */
        try {
            FinoraInstallationBindingService bindingService =
                new FinoraInstallationBindingService(
                    this
                );

            FinoraInstallationBindingCrypto.PublicBinding nativeBinding =
                bindingService
                    .ensure();

            FinoraDevProvisioning.run(
                this,
                getIntent(),
                nativeBinding
            );
        } catch (Exception error) {
            throw new IllegalStateException(
                "FINORA Android development provisioning failed.",
                error
            );
        }

        super.onCreate(
            savedInstanceState
        );
    }
}
