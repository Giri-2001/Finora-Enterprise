// ============================================================
// FINORA ENTERPRISE OS™
//
// ENTERPRISE SETTINGS
// BRANCH SETTINGS FORM
//
// RESPONSIBILITY:
//
// - Render active Branch identity information
// - Render editable Branch operational settings
// - Reuse Branch Photo Manager for office/shop photos
// - Expose typed field and photo changes to parent orchestration
// - Expose save intent to parent orchestration
//
// IMPORTANT:
//
// - No inline styles.
// - No persistence.
// - No repository access.
// - No service calls.
// - No local form state.
// - No duplicated photo-count constants.
// - No theme values.
// - No responsive values.
// - Branch identity fields are read-only.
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

import BranchPhotoManager from "./BranchPhotoManager";

import type {
  BranchSettingsFormProps,
} from "./BranchSettingsForm.types";

// ============================================================
// COMPONENT
// ============================================================

export default function BranchSettingsForm({
  identity,
  settings,
  disabled = false,
  saving = false,
  onFieldChange,
  onPhotosChange,
  onPhotoError,
  onSubmit,
}: BranchSettingsFormProps) {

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
    <form
      className="finora-settings-form finora-settings-branch-form"
      onSubmit={handleSubmit}
    >
<style>{`
.finora-settings-page__main--branch
.finora-settings-page__content {
  text-transform: uppercase;
}
`}</style>





      <BranchPhotoManager
          photos={settings.officePhotos}
          disabled={controlsDisabled}
          onChange={onPhotosChange}
          onError={onPhotoError}
        />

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
              : "Save Branch Settings"}
          </span>
        </button>
      </div>
    </form>
  );
}

// ============================================================
// END
// ============================================================
