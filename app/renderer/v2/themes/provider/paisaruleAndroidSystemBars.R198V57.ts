import { Capacitor, registerPlugin } from "@capacitor/core";

interface PaisaruleSystemBarsBridge {
  applyAppearance(options: {
    backgroundColor: string;
  }): Promise<{
    success: boolean;
    backgroundColor: string;
    sdk: number;
  }>;
}

const nativeBars =
  registerPlugin<PaisaruleSystemBarsBridge>(
    "PaisaruleSystemBars"
  );

let pendingAppearance: Promise<void> = Promise.resolve();

export function syncPaisaruleAndroidSystemBars(
  backgroundColor: string
): void {
  if (
    !Capacitor.isNativePlatform() ||
    Capacitor.getPlatform() !== "android"
  ) {
    return;
  }

  const color = backgroundColor.trim();

  if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
    return;
  }

  if (!Capacitor.isPluginAvailable("PaisaruleSystemBars")) {
    return;
  }

  pendingAppearance = pendingAppearance
    .catch(() => undefined)
    .then(async () => {
      try {
        const result = await nativeBars.applyAppearance({
          backgroundColor: color,
        });

        if (!result.success) {
          console.warn("[PAISARULE] System bar update not confirmed");
        }
      } catch (error) {
        console.warn(
          "[PAISARULE] Android system bar update failed",
          error
        );
      }
    });
}