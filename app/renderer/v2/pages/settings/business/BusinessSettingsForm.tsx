import { formatPaisaruleSettingsDisplayId } from "../utils/formatPaisaruleSettingsDisplayId.D521";
// ============================================================
// FINORA ENTERPRISE OS™
//
// ENTERPRISE SETTINGS
// BUSINESS SETTINGS FORM
//
// RESPONSIBILITY:
//
// - Render Business identity information
// - Render editable Business Settings fields
// - Expose typed field changes to parent orchestration
// - Expose save intent to parent orchestration
// - Reuse authoritative supported Business currencies
//
// IMPORTANT:
//
// - No inline styles.
// - No persistence.
// - No repository access.
// - No service calls.
// - No local form state.
// - No theme values.
// - No responsive values.
// - Business identity fields are read-only.
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================

import type {
  FormEvent,
} from "react";

import {
  Save,
} from "lucide-react";

import {
  SUPPORTED_BUSINESS_CURRENCIES,
} from "../../../constants/business/businessCurrency.constants";

import {
  BUSINESS_TIME_ZONE_OPTIONS,
} from "../../../constants/business/businessTimeZone.constants";

import type {
  BusinessSettingsFormProps,
} from "./BusinessSettingsForm.types";

// ============================================================
// BUSINESS TIME ZONES
// ============================================================

const BUSINESS_TIME_ZONES =
  BUSINESS_TIME_ZONE_OPTIONS;

// ============================================================
// COMPONENT
// ============================================================

export default function BusinessSettingsForm({
  identity,
  settings,
  disabled = false,
  saving = false,
  onFieldChange,
  onSubmit,
}: BusinessSettingsFormProps) {

  const controlsDisabled =
    disabled ||
    saving;

  // ==========================================================
  // SUBMIT
  // ==========================================================

  function handleSubmit(
    event:
      FormEvent<HTMLFormElement>,
  ): void {

    event.preventDefault();

    if (controlsDisabled) {
      return;
    }

    onSubmit();
  }

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <form data-paisarule-business-display="compact" autoComplete="off"
      className="finora-settings-form finora-settings-business-form"
      onSubmit={handleSubmit}
    >
<style>{`
[data-paisarule-business-display="compact"],
[data-paisarule-business-display="compact"] input,
[data-paisarule-business-display="compact"] textarea,
[data-paisarule-business-display="compact"] label,
[data-paisarule-business-display="compact"] button,
[data-paisarule-business-display="compact"] h2,
[data-paisarule-business-display="compact"] h3 {
  text-transform: uppercase;
}
`}</style>

      <section className="finora-settings-form__section">
        <div className="finora-settings-form__section-header">
          <div className="finora-settings-form__section-heading">
            <h2 className="finora-settings-form__section-title">
              Business Identity
            </h2>

            <p className="finora-settings-form__section-subtitle">
              Registered PAISARULE ownership, business and active branch identity.
            </p>
          </div>
        </div>

        <div className="finora-settings-form__grid">
          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Owner ID
            </span>

            <input
              className="finora-settings-form__input finora-settings-form__input--readonly"
              type="text"
              value={formatPaisaruleSettingsDisplayId(identity.ownerId)}
              readOnly
              aria-readonly="true"
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Business ID
            </span>

            <input
              className="finora-settings-form__input finora-settings-form__input--readonly"
              type="text"
              value={formatPaisaruleSettingsDisplayId(identity.businessId)}
              readOnly
              aria-readonly="true"
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Business Name
            </span>

            <input
              className="finora-settings-form__input finora-settings-form__input--readonly"
              type="text"
              value={identity.businessName}
              readOnly
              aria-readonly="true"
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Active Branch ID
            </span>

            <input
              className="finora-settings-form__input finora-settings-form__input--readonly"
              type="text"
              value={formatPaisaruleSettingsDisplayId(identity.branchId)}
              readOnly
              aria-readonly="true"
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Active Branch Name
            </span>

            <input
              className="finora-settings-form__input finora-settings-form__input--readonly"
              type="text"
              value={identity.branchName}
              readOnly
              aria-readonly="true"
            />
          </label>
        </div>
      </section>

      <section className="finora-settings-form__section">
        <div className="finora-settings-form__section-header">
          <div className="finora-settings-form__section-heading">
            <h2 className="finora-settings-form__section-title">
              Business Contact & Operations
            </h2>

            <p className="finora-settings-form__section-subtitle">
              Configure the registered business contact, tax and currency settings.
            </p>
          </div>
        </div>

        <div className="finora-settings-form__grid">
          <label className="finora-settings-form__field finora-settings-form__field--full">
            <span className="finora-settings-form__label">
              Business Address
            </span>

            <textarea
              className="finora-settings-form__textarea"
              value={settings.address}
              disabled={controlsDisabled}
              required
              autoComplete="off"
              onChange={(event) =>
                onFieldChange(
                  "address",
                  event.currentTarget.value,
                )
              }
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Business Phone
            </span>

            <input
              className="finora-settings-form__input"
              type="tel"
              value={settings.phone}
              disabled={controlsDisabled}
              required
              autoComplete="off"
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                onChange={(event) => {
                  const value = event.currentTarget.value
                    .replace(/\D/g, "")
                    .slice(0, 10);

                  onFieldChange(
                    "phone",
                    value,
                  );
                }}
            />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Business Email
            </span>

            <input style={{ textTransform: "none" }}
              className="finora-settings-form__input"
              type="email"
              value={settings.email}
              disabled={controlsDisabled}
              required
              autoComplete="off"
              onChange={(event) =>
                onFieldChange(
                  "email",
                  event.currentTarget.value,
                )
              }
            />
          </label>

            <label className="finora-settings-form__field finora-settings-business-form__gst-field">
            <span className="finora-settings-form__label">
              GST / Tax ID (Optional)
            </span>

            <input style={{ textTransform: "none" }}
              className="finora-settings-form__input"
              type="text"
              value={settings.gst ?? ""}
              disabled={controlsDisabled}
              autoComplete="off"
              onChange={(event) =>
                onFieldChange(
                  "gst",
                  event.currentTarget.value,
                )
              }
            />

          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Currency
            </span>

            <input type="text" className="finora-settings-form__input finora-settings-form__input--readonly" value="INR" readOnly aria-readonly="true" autoComplete="off" />
          </label>

          <label className="finora-settings-form__field">
            <span className="finora-settings-form__label">
              Business Time Zone
            </span>

            <input type="text" className="finora-settings-form__input finora-settings-form__input--readonly" value="India - Asia/Kolkata" readOnly aria-readonly="true" autoComplete="off" />

            <span className="finora-settings-form__helper">
              Used for scheduled notifications and business-local calendar time.
            </span>
          </label>
        </div>
      </section>

      <div className="finora-settings-form__actions">
        <button
          className="finora-settings-form__submit"
          type="submit"
          disabled={controlsDisabled}
        >
          <Save
            className="finora-settings-form__submit-icon"
            aria-hidden="true"
          />

          <span className="finora-settings-form__submit-label">
            {saving
              ? "Saving..."
              : "Save Business Settings"}
          </span>
        </button>
      </div>
    </form>
  );
}

// ============================================================
// END
// ============================================================



