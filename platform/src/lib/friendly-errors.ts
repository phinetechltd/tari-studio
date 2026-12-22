/**
 * What to tell a person when a request fails without a message of its own (a
 * proxy refusing an upload, a timeout, a page that answers with HTML). Every
 * screen falls back to this instead of a status code. Client-safe.
 */
export function friendlyStatus(status: number): string {
  if (status === 0) return "No connection. Check your internet and try again.";
  if (status === 400) return "We could not read that request. Refresh the page and try again.";
  if (status === 401) return "Your session has ended. Sign in again to continue.";
  if (status === 402) return "This needs more credits or a plan that includes it. See Plan & billing.";
  if (status === 403) return "You do not have access to this. Ask a team owner if you need it.";
  if (status === 404) return "We could not find that. It may have been moved or deleted.";
  if (status === 409) return "This changed while you were working on it. Refresh the page and try again.";
  if (status === 413) return "That file is too large. Pictures can be up to 10 MB and clips up to 100 MB.";
  if (status === 422) return "Some of the details are not right. Check the form and try again.";
  if (status === 429) return "That was a lot of tries in a short time. Wait a minute, then try again.";
  if (status === 502 || status === 503 || status === 504) return "The service is busy or restarting. Please try again in a moment.";
  if (status >= 500) return "Something went wrong on our side. Please try again in a moment.";
  return "That did not work. Please try again.";
}
