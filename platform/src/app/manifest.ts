import type { MetadataRoute } from "next";

import { APP_SHORT_NAME, PRODUCT_NAME, PRODUCT_TAGLINE } from "@/lib/brand";
import { ATTACHMENT_RULES } from "@/lib/studio-routing";

/**
 * The web app manifest: how the site installs as a phone app (the PWA). With the
 * service worker (public/sw.js) it gives a home-screen icon, a full-screen window,
 * long-press shortcuts, and sharing to the app from the phone's gallery.
 * Icons come from scripts/pwa-icons.tsx; screenshots show in the install dialog.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Stable identity: changing start_url later must not make phones see a new app.
    id: "/app",
    name: PRODUCT_NAME,
    short_name: APP_SHORT_NAME,
    description: PRODUCT_TAGLINE,
    start_url: "/app?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#0f0805",
    theme_color: "#0f0805",
    lang: "en-KE",
    dir: "ltr",
    categories: ["business", "productivity", "photo"],
    prefer_related_applications: false,
    // A second tap on the icon brings back the open app instead of a second window.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/badge-96.png", sizes: "96x96", type: "image/png", purpose: "monochrome" },
    ],
    shortcuts: [
      { name: "Create a video or picture", short_name: "Create", url: "/content?new=1", icons: [{ src: "/icons/shortcut-studio.png", sizes: "192x192", type: "image/png" }] },
      { name: "Library", short_name: "Library", url: "/content/assets", icons: [{ src: "/icons/shortcut-library.png", sizes: "192x192", type: "image/png" }] },
      { name: "Inbox", short_name: "Inbox", url: "/app/inbox", icons: [{ src: "/icons/shortcut-inbox.png", sizes: "192x192", type: "image/png" }] },
      { name: "Notifications", short_name: "Alerts", url: "/notifications", icons: [{ src: "/icons/shortcut-alerts.png", sizes: "192x192", type: "image/png" }] },
    ],
    // Pictures, clips and voice files shared from the gallery open in the Studio as attachments.
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "media", accept: [...ATTACHMENT_RULES.IMAGE.types, ...ATTACHMENT_RULES.VIDEO.types, ...ATTACHMENT_RULES.AUDIO.types, ".jpg", ".jpeg", ".png", ".webp", ".mp4", ".wav"] }],
      },
    },
    screenshots: [
      { src: "/screenshots/phone-studio.png", sizes: "1080x2340", type: "image/png", form_factor: "narrow", label: "Describe an ad and the Studio makes it" },
      { src: "/screenshots/phone-library.png", sizes: "1080x2340", type: "image/png", form_factor: "narrow", label: "Every picture and video in one library" },
      { src: "/screenshots/desktop-home.png", sizes: "1440x900", type: "image/png", form_factor: "wide", label: "Your workspace on a computer" },
    ],
  };
}
