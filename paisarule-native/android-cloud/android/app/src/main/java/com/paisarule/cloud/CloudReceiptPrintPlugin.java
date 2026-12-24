package com.paisarule.cloud;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PaisaruleReceiptPrint")
public final class CloudReceiptPrintPlugin extends Plugin {

    @PluginMethod
    public void prepare(PluginCall call) {
        if (!(getActivity() instanceof MainActivity)) {
            call.reject("RECEIPT_CONTEXT_DENIED");
            return;
        }

        final MainActivity activity =
            (MainActivity)getActivity();
        final String binding = call.getString("binding");

        if (binding == null ||
            !binding.matches("[a-f0-9]{64}")) {
            call.reject("RECEIPT_BINDING_DENIED");
            return;
        }

        if (!activity.authorizeReceiptOutput(binding)) {
            call.reject("RECEIPT_SESSION_DENIED");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                if (activity.isFinishing() ||
                    activity.isDestroyed() ||
                    activity.getSystemService(
                        android.content.Context.PRINT_SERVICE
                    ) == null) {
                    call.reject("RECEIPT_PRINT_UNAVAILABLE");
                    return;
                }

                JSObject result = new JSObject();
                result.put("success", true);
                result.put("prepared", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("RECEIPT_PREPARE_FAILED");
            }
        });
    }

    @PluginMethod
    public void preview(PluginCall call) {

        if (!(getActivity() instanceof MainActivity)) {
            call.reject("RECEIPT_CONTEXT_DENIED");
            return;
        }

        final MainActivity activity =
            (MainActivity)getActivity();

        final String html = call.getString("html");
        final String binding = call.getString("binding");

        if (!CloudReceiptPrint.validHtml(html)) {
            call.reject("RECEIPT_HTML_DENIED");
            return;
        }

        if (!activity.authorizeReceiptOutput(binding)) {
            call.reject("RECEIPT_SESSION_DENIED");
            return;
        }

        activity.runOnUiThread(() -> {
            try {
                if (activity.isFinishing() ||
                    activity.isDestroyed()) {
                    call.reject("RECEIPT_CONTEXT_DENIED");
                    return;
                }

                CloudReceiptPrint.show(activity, html, binding);

                JSObject result = new JSObject();
                result.put("success", true);
                result.put("previewOpened", true);
                call.resolve(result);

            } catch (Exception error) {
                call.reject("RECEIPT_PREVIEW_FAILED");
            }
        });
    }
}
