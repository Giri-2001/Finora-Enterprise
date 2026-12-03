import {
  finoraSuccess,
  finoraError
} from "../components/common/dialog/finoraDialog.service";

import {
  UserRound,
  Mail,
  Phone,
  Copy,
  MessageCircle
} from "lucide-react";

export type OwnerContact = {
  ownerName?: string;
  ownerEmail?: string;
  ownerMobile?: string;
};

export default function PaisaruleAdminOwnerContact({
  owner
}: {
  owner: OwnerContact;
}) {
  const name = typeof owner.ownerName === "string"
    ? owner.ownerName.trim() : "";

  const email = typeof owner.ownerEmail === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner.ownerEmail)
    ? owner.ownerEmail : "";

  const mobile = typeof owner.ownerMobile === "string" &&
    /^[6-9][0-9]{9}$/.test(owner.ownerMobile)
    ? owner.ownerMobile : "";

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);

      void finoraSuccess(label + " copied successfully.", {
        heading: "Copied Successfully"
      });
    } catch {
      void finoraError("Unable to copy. Select and copy the value manually.", {
        heading: "Copy Failed"
      });
    }
  }

  return (
    <section className="pr-admin-contact"
      aria-label="Owner Contact Details">
      <h4>Owner Contact Details</h4>

      <div className="pr-admin-contact-grid">
        <div className="pr-admin-contact-field">
          <UserRound size={19} aria-hidden="true" />
          <div>
            <small>Owner Full Name</small>
            <strong>{name || "Not available"}</strong>
          </div>
        </div>

        <div className="pr-admin-contact-field">
          <Mail size={19} aria-hidden="true" />
          <div>
            <small>Registered Gmail</small>
            <strong>{email || "Not available"}</strong>
          </div>
          {email && (
            <button type="button"
              className="pr-admin-copy"
              aria-label="Copy Owner Gmail"
              onClick={() => { void copy(email, "Gmail"); }}>
              <Copy size={17} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="pr-admin-contact-field">
          <Phone size={19} aria-hidden="true" />
          <div>
            <small>Mobile / WhatsApp</small>
            <strong>{mobile ? "+91 " + mobile : "Not available"}</strong>
          </div>
          {mobile && (
            <button type="button"
              className="pr-admin-copy"
              aria-label="Copy Owner Mobile"
              onClick={() => { void copy(mobile, "Mobile number"); }}>
              <Copy size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="pr-admin-contact-actions">
        {mobile && (
          <a className="pr-admin-action pr-admin-whatsapp"
            href={"https://wa.me/91" + mobile}
            target="_blank"
            rel="noopener noreferrer">
            <MessageCircle size={17} aria-hidden="true" />
            WhatsApp
          </a>
        )}

        {mobile && (
          <a className="pr-admin-action"
            href={"tel:+91" + mobile}>
            <Phone size={17} aria-hidden="true" />
            Call
          </a>
        )}

        {email && (
          <a className="pr-admin-action"
            href={"mailto:" + encodeURIComponent(email)}>
            <Mail size={17} aria-hidden="true" />
            Email
          </a>
        )}
      </div>
    </section>
  );
}