import { redirect } from "next/navigation";

/** The old help page: the user guide now lives at /docs, with screenshots. */
export default function HelpPage() {
  redirect("/docs");
}
