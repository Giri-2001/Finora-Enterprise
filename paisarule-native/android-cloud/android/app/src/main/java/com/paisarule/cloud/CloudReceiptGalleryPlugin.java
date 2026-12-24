package com.paisarule.cloud;

import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "FinoraControl")
public final class CloudReceiptGalleryPlugin extends Plugin {

    @PluginMethod
    public void saveReceiptPngToGallery(PluginCall call) {

        if (!(getActivity() instanceof MainActivity) ||
            !((MainActivity)getActivity()).authorizeReceiptOutput(
                call.getString("binding")
            )) {
            call.reject("RECEIPT_SESSION_DENIED");
            return;
        }


        String kind = call.getString("receiptType");
        String name = call.getString("filename");
        String data = call.getString("pngBase64");

        try {
            Uri saved = CloudReceiptGallery.save(
                getContext(), kind, name, data
            );

            if (saved == null) {
                call.reject("GALLERY_SAVE_FAILED");
                return;
            }

            JSObject result = new JSObject();

            result.put("success", true);
            result.put("saved", true);
            result.put("filename", name);

            result.put(
                "album",
                "loan".equals(kind)
                    ? "PAISARULE Loan Receipts"
                    : "PAISARULE Collection Receipts"
            );

            call.resolve(result);

        } catch (Exception error) {
            call.reject("PAISARULE_GALLERY_SAVE_FAILED");
        }
    }
}