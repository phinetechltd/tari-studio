/** How marketing campaign, send and contact states read in the console. */
export const CAMPAIGN_STATUS: Record<string, { label: string; tone: "info" | "warning" | "success" | "neutral" | "danger" }> = {
  QUEUED: { label: "Waiting to send", tone: "info" },
  SENDING: { label: "Sending", tone: "warning" },
  SENT: { label: "Sent", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export const SEND_STATUS: Record<string, { label: string; tone: "info" | "warning" | "success" | "neutral" | "danger" }> = {
  QUEUED: { label: "Waiting", tone: "info" },
  SENDING: { label: "Sending", tone: "warning" },
  SENT: { label: "Sent", tone: "success" },
  FAILED: { label: "Failed", tone: "danger" },
  SKIPPED: { label: "Skipped", tone: "neutral" },
};

export const CONTACT_STATUS: Record<string, { label: string; tone: "success" | "neutral" | "danger" }> = {
  ACTIVE: { label: "Active", tone: "success" },
  UNSUBSCRIBED: { label: "Unsubscribed", tone: "neutral" },
  BOUNCED: { label: "Bounced", tone: "danger" },
};
