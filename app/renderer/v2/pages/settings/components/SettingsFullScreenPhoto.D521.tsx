import {
  useEffect,
  useRef,
} from "react";

import {
  createPortal,
} from "react-dom";

import {
  X,
} from "lucide-react";

type Props = {
  photo: string;
  alt: string;
  onClose: () => void;
};

export default function SettingsFullScreenPhoto({
  photo,
  alt,
  onClose,
}: Props) {

  const dialogRef =
    useRef<HTMLDialogElement>(null);

  useEffect(() => {

    const dialog = dialogRef.current;

    if (!dialog) return;

    const previousFocus =
      document.activeElement;

    dialog.showModal();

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

  return createPortal(

    <dialog
      ref={dialogRef}
      className="paisarule-settings-fullscreen-photo"
      aria-label="Full screen photo preview"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (
          event.target === event.currentTarget
        ) {
          onClose();
        }
      }}
    >

      <style>{`
        .paisarule-settings-fullscreen-photo {
          position: fixed;
          inset: 0;
          width: 100%;
          height: 100%;
          height: 100dvh;
          max-width: none;
          max-height: none;
          margin: 0;
          padding: 0;
          border: 0;
          box-sizing: border-box;
          background: #111318;
          color: #ffffff;
          overflow: hidden;
        }

        .paisarule-settings-fullscreen-photo[open] {
          display: flex;
          flex-direction: column;
        }

        .paisarule-settings-fullscreen-photo::backdrop {
          background: rgba(0,0,0,.94);
        }

        .paisarule-settings-fullscreen-photo__header {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          padding: 12px 16px;
          padding-top: max(
            12px,
            env(safe-area-inset-top)
          );
          background: #202329;
        }

        .paisarule-settings-fullscreen-photo__title {
          font-size: 13px;
          font-weight: 700;
          overflow-wrap: anywhere;
          color: #ffffff;
        }

        .paisarule-settings-fullscreen-photo__close {
          flex-shrink: 0;
          width: 44px;
          height: 44px;
          display: grid;
          place-items: center;
          border: 1px solid #62666d;
          border-radius: 10px;
          background: #34383e;
          color: #ffffff;
          cursor: pointer;
        }

        .paisarule-settings-fullscreen-photo__body {
          flex: 1 1 auto;
          min-height: 0;
          min-width: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
          overflow: hidden;
        }

        .paisarule-settings-fullscreen-photo__image {
          display: block;
          width: 100%;
          height: 100%;
          max-width: 100%;
          max-height: 100%;
          object-fit: contain;
          border-radius: 0;
        }

        .paisarule-settings-fullscreen-photo__footer {
          flex: 0 0 auto;
          padding: 10px;
          padding-bottom: max(
            10px,
            env(safe-area-inset-bottom)
          );
          text-align: center;
          font-size: 12px;
          color: #d1d5db;
        }
      `}</style>

      <header
        className="paisarule-settings-fullscreen-photo__header"
      >
        <span
          className="paisarule-settings-fullscreen-photo__title"
        >
          PAISARULE - {alt}
        </span>

        <button
          type="button"
          className="paisarule-settings-fullscreen-photo__close"
          aria-label="Close photo preview"
          onClick={onClose}
          autoFocus
        >
          <X
            size={24}
            aria-hidden="true"
          />
        </button>
      </header>

      <div
        className="paisarule-settings-fullscreen-photo__body"
        onClick={(event) => {
          if (
            event.target === event.currentTarget
          ) {
            onClose();
          }
        }}
      >
        <img
          className="paisarule-settings-fullscreen-photo__image"
          src={photo}
          alt={alt}
          draggable={false}
        />
      </div>

      <footer
        className="paisarule-settings-fullscreen-photo__footer"
      >
        Press ESC or close to return
      </footer>

    </dialog>,

    document.body,

  );

}