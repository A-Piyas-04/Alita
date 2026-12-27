import type { Draft } from "./types";

/** Opens the user's own mail or messaging app with the text filled in. ALITA never sends. */
export function sendLink(
  draft: Pick<Draft, "channel" | "subject" | "body" | "contact">,
): string | null {
  const contact = draft.contact ?? {};
  const text = encodeURIComponent(draft.body);
  const phone = (value: string) => value.replace(/[^\d]/g, "");
  const whatsapp = contact.whatsapp ?? contact.phone;
  switch (draft.channel) {
    case "email": {
      const subject = draft.subject ? `subject=${encodeURIComponent(draft.subject)}&` : "";
      return `mailto:${contact.email ? encodeURIComponent(contact.email) : ""}?${subject}body=${text}`;
    }
    case "whatsapp":
      return `https://wa.me/${whatsapp ? phone(whatsapp) : ""}?text=${text}`;
    case "sms":
      return `sms:${contact.phone ? `+${phone(contact.phone)}` : ""}?body=${text}`;
    default:
      if (whatsapp) return `https://wa.me/${phone(whatsapp)}?text=${text}`;
      if (contact.email) return `mailto:${encodeURIComponent(contact.email)}?body=${text}`;
      return null;
  }
}
