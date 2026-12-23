import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

import {
  actionRowStyle,
  backdropStyle,
  brandTitleStyle,
  cardStyle,
  createIconStyle,
  dialogAnimationCss,
  headingStyle,
  messageStyle,
  titleDividerStyle,
} from "../common/dialog/FinoraDialog.styles";

import "./GoldLoanRecoveryDialog.T4R19F2.css";

type Props = {
  message: string;
  warning?: boolean;
  busy?: boolean;
  children: ReactNode;
  footer?: ReactNode;
};

export default function GoldLoanRecoveryDialog({
  message,
  warning = false,
  busy = false,
  children,
  footer,
}: Props) {
  return createPortal(
    <>
      <style>{dialogAnimationCss}</style>

      <div
        className="finora-dialog-backdrop"
        style={backdropStyle}
      >
        <section
          className="finora-dialog-card paisarule-gold-recovery-card"
          style={cardStyle}
          role="dialog"
          aria-modal="true"
          aria-labelledby="paisarule-gold-recovery-heading"
          aria-describedby="paisarule-gold-recovery-message"
          aria-busy={busy}
        >
          <div style={brandTitleStyle}>
            PAISARULE
          </div>

          <div style={titleDividerStyle} />

          <div
            className="finora-dialog-icon"
            style={createIconStyle(
              warning ? "warning" : "confirm"
            )}
            aria-hidden="true"
          >
            <Info size={28} strokeWidth={2.2} />
          </div>

          <h2
            id="paisarule-gold-recovery-heading"
            style={headingStyle}
          >
            Gold Loan Application
          </h2>

          <p
            id="paisarule-gold-recovery-message"
            style={messageStyle}
          >
            {message}
          </p>

          <div className="paisarule-gold-recovery-actions">
            {children}
          </div>

          {footer && (
            <div style={actionRowStyle}>
              {footer}
            </div>
          )}
        </section>
      </div>
    </>,
    document.body
  );
}