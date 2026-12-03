import {
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { createPortal } from "react-dom";
import { AlertTriangle } from "lucide-react";

type Props = {
  onCancel: () => void;
  onConfirm: () => void;
};

export default function SettingsPhotoRemoveConfirm({
  onCancel,
  onConfirm,
}: Props) {

  const [reason, setReason] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const inputId = useId();
  const helperId = useId();

  const characterCount =
    Array.from(reason.replace(/\s/gu, "")).length;

  const valid = characterCount >= 10;

  useEffect(() => {

    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;

    if (!dialog) return;

    dialog.showModal();
    inputRef.current?.focus();

    return () => {

      if (dialog.open) {
        dialog.close();
      }

      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected
      ) {
        previousFocus.focus();
      }

    };

  }, []);

  function confirmRemoval() {

    if (!valid) {
      return;
    }

    onConfirm();
  }

  return createPortal(

    <dialog
      ref={dialogRef}
      className="paisarule-photo-remove-confirm"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >

      <style>{`
        .paisarule-photo-remove-confirm {
          position: fixed;
          inset: 0;
          margin: auto;
          width: min(440px, calc(100% - 32px));
          max-width: calc(100% - 32px);
          max-height: calc(100dvh - 32px);
          box-sizing: border-box;
          padding: 26px;
          border: 1px solid #e2e5e9;
          border-radius: 20px;
          background: #ffffff;
          color: #17202c;
          box-shadow: 0 20px 80px rgba(0,0,0,.28);
          font-family: Arial, sans-serif;
          overflow: auto;
        }

        .paisarule-photo-remove-confirm::backdrop {
          background: rgba(17,24,39,.58);
          backdrop-filter: blur(4px);
        }

        .paisarule-photo-remove-confirm__brand {
          text-align: center;
          font-size: 15px;
          font-weight: 800;
          letter-spacing: 3px;
          margin-bottom: 10px;
        }

        .paisarule-photo-remove-confirm__accent {
          width: 42px;
          height: 3px;
          border-radius: 4px;
          background: #b88b12;
          margin: 0 auto 18px;
        }

        .paisarule-photo-remove-confirm__warning {
          width: 66px;
          height: 66px;
          display: grid;
          place-items: center;
          margin: 0 auto 16px;
          border: 2px solid #d97706;
          border-radius: 50%;
          color: #b45309;
          background: #fff7ed;
        }

        .paisarule-photo-remove-confirm__title {
          margin: 0 0 10px;
          font-size: 21px;
          font-weight: 800;
          text-align: center;
        }

        .paisarule-photo-remove-confirm__message {
          font-size: 14px;
          line-height: 1.5;
          color: #475569;
          text-align: center;
          margin-bottom: 20px;
        }

        .paisarule-photo-remove-confirm__label {
          display: block;
          margin-bottom: 8px;
          font-size: 12px;
          font-weight: 700;
        }

        .paisarule-photo-remove-confirm__input {
          display: block;
          width: 100%;
          min-height: 46px;
          box-sizing: border-box;
          padding: 10px 12px;
          border: 1px solid #cbd5e1;
          border-radius: 10px;
          font-size: 16px;
          color: #17202c;
          background: #ffffff;
          text-transform: none !important;
        }

        .paisarule-photo-remove-confirm__input:focus {
          outline: 2px solid #b88b12;
          outline-offset: 2px;
        }

        .paisarule-photo-remove-confirm__helper {
          font-size: 12px;
          color: #64748b;
          margin: 8px 0 20px;
          line-height: 1.5;
        }

        .paisarule-photo-remove-confirm__helper--valid {
          color: #15803d;
        }

        .paisarule-photo-remove-confirm__actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }

        .paisarule-photo-remove-confirm__actions button {
          flex: 1 1 125px;
          min-height: 44px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .paisarule-photo-remove-confirm__cancel {
          border: 1px solid #cbd5e1;
          color: #334155;
          background: #f8fafc;
        }

        .paisarule-photo-remove-confirm__confirm {
          border: 1px solid #dc2626;
          background: #dc2626;
          color: #ffffff;
        }

        .paisarule-photo-remove-confirm__confirm:disabled {
          border-color: #e2e8f0;
          background: #e2e8f0;
          color: #94a3b8;
          cursor: not-allowed;
        }
      `}</style>

      <div className="paisarule-photo-remove-confirm__brand">
        PAISARULE
      </div>

      <div
        className="paisarule-photo-remove-confirm__accent"
        aria-hidden="true"
      />

      <div className="paisarule-photo-remove-confirm__warning">
        <AlertTriangle size={30} aria-hidden="true" />
      </div>

      <h2
        id={titleId}
        className="paisarule-photo-remove-confirm__title"
      >
        Confirm Photo Removal
      </h2>

      <p className="paisarule-photo-remove-confirm__message">
        Are you sure you want to remove this photo?
      </p>

      <label
        htmlFor={inputId}
        className="paisarule-photo-remove-confirm__label"
      >
        Enter confirmation reason
      </label>

      <input
        ref={inputRef}
        id={inputId}
        className="paisarule-photo-remove-confirm__input"
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-describedby={helperId}
        value={reason}
        onChange={(event) => {
          setReason(event.currentTarget.value);
        }}
        placeholder="Enter reason (minimum 10 characters)"
      />

      <p
        id={helperId}
        aria-live="polite"
        className={
          "paisarule-photo-remove-confirm__helper" +
          (valid
            ? " paisarule-photo-remove-confirm__helper--valid"
            : "")
        }
      >
        {characterCount} / 10 characters (excluding spaces)
        {" - "}
        {valid
          ? "Valid confirmation"
          : "Minimum 10 characters, excluding spaces"}
      </p>

      <div className="paisarule-photo-remove-confirm__actions">

        <button
          type="button"
          className="paisarule-photo-remove-confirm__cancel"
          onClick={onCancel}
        >
          Cancel
        </button>

        <button
          type="button"
          className="paisarule-photo-remove-confirm__confirm"
          disabled={!valid}
          onClick={confirmRemoval}
        >
          Confirm Remove
        </button>

      </div>

    </dialog>,

    document.body,

  );
}