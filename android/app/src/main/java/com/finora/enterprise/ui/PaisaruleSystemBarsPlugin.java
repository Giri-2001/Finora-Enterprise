package com.finora.enterprise.ui;

import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;

import androidx.core.graphics.ColorUtils;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PaisaruleSystemBars")
public final class PaisaruleSystemBarsPlugin extends Plugin {

    private Integer activeColor = null;

    @PluginMethod
    public void applyAppearance(PluginCall call) {
        String background = call.getString("backgroundColor");

        if (background == null ||
            !background.matches("^#[0-9a-fA-F]{6}$")) {
            call.reject("INVALID_SYSTEM_BAR_COLOR");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                int color = Color.parseColor(background);

                applyColor(color);
                activeColor = color;

                JSObject result = new JSObject();
                result.put("success", true);
                result.put("backgroundColor", background);
                result.put("sdk", Build.VERSION.SDK_INT);

                call.resolve(result);
            } catch (Exception error) {
                call.reject(
                    "SYSTEM_BAR_APPEARANCE_FAILED",
                    error
                );
            }
        });
    }

    private void applyColor(int color) {
        Window window = getActivity().getWindow();
        View decor = window.getDecorView();

        double whiteContrast =
            ColorUtils.calculateContrast(Color.WHITE, color);

        double blackContrast =
            ColorUtils.calculateContrast(Color.BLACK, color);

        boolean darkIcons = blackContrast >= whiteContrast;

        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decor);

        decor.setBackgroundColor(color);

        if (getBridge().getWebView().getParent() instanceof View) {
            View webContainer =
                (View) getBridge().getWebView().getParent();

            webContainer.setBackgroundColor(color);
        }

        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(color);

            if (Build.VERSION.SDK_INT >= 26) {
                window.setNavigationBarColor(color);
            } else {
                window.setNavigationBarColor(Color.BLACK);
            }
        }

        controller.setAppearanceLightStatusBars(darkIcons);

        controller.setAppearanceLightNavigationBars(
            Build.VERSION.SDK_INT >= 26 && darkIcons
        );
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();

        if (activeColor != null) {
            getActivity().getWindow().getDecorView().post(() -> {
                if (activeColor != null) {
                    applyColor(activeColor);
                }
            });
        }
    }
}