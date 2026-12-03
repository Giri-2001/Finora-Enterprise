import { useState } from "react";
import SettingsFullScreenPhoto from "./SettingsFullScreenPhoto.D521";

// ============================================================
// FINORA ENTERPRISE OS™
//
// ENTERPRISE SETTINGS
// SETTINGS PHOTO PREVIEW
//
// RESPONSIBILITY:
//
// - Render one Settings photo preview
// - Display the photo position
// - Provide photo removal action
// - Keep preview presentation separate from upload logic
//
// IMPORTANT:
//
// - No inline styles.
// - No FileReader logic.
// - No theme values.
// - No responsive values.
// - No persistence.
// - No business logic.
//
// VERSION : 1.0
// STATUS  : Production Foundation
// ============================================================

import {
  Trash2,
} from "lucide-react";

import type {
  SettingsPhotoPreviewProps,
} from "./SettingsPhotoField.types";

// ============================================================
// COMPONENT
// ============================================================

export default function SettingsPhotoPreview({
  photo,
  alt,
  index,
  disabled = false,
  onRemove,
}: SettingsPhotoPreviewProps) {

  const [fullScreenOpen, setFullScreenOpen] =
    useState(false);


  return (
    <article className="finora-settings-photo-preview">
      <div className="finora-settings-photo-preview__image-frame">
        <>
              <style>{`
                img[aria-haspopup="dialog"] {
                  cursor: zoom-in;
                }
              `}</style>

              <img
              role="button"
              tabIndex={0}
              aria-label={`Open ${alt} full screen`}
              aria-haspopup="dialog"
              onClick={() => setFullScreenOpen(true)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" ||
                  event.key === " "
                ) {
                  event.preventDefault();
                  setFullScreenOpen(true);
                }
              }}
          className="finora-settings-photo-preview__image"
          src={photo}
          alt={alt}
        />

              {fullScreenOpen && (
                <SettingsFullScreenPhoto
                  photo={photo}
                  alt={alt}
                  onClose={() =>
                    setFullScreenOpen(false)
                  }
                />
              )}
            </>

        <span className="finora-settings-photo-preview__number">
          {index + 1}
        </span>
      </div>

      <button
        type="button"
        className="finora-settings-photo-preview__remove"
        disabled={disabled}
        aria-label={`Remove ${alt}`}
        onClick={() =>
          onRemove(
            index,
          )
        }
      >
        <Trash2
          className="finora-settings-photo-preview__remove-icon"
          aria-hidden="true"
        />

        <span className="finora-settings-photo-preview__remove-label">
          Remove
        </span>
      </button>
    </article>
  );
}

// ============================================================
// END
// ============================================================
