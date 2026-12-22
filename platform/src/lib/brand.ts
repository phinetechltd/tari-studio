/**
 * The product's name lives here and nowhere else.
 *
 * Named Tari Studio by the owner on 2 Oct 2026. The rename from XOS to Raut
 * showed what happens when a name is scattered through strings, seeds and
 * email templates: some copies always survive. Everything user-facing imports
 * from this file, and `scripts/check-brand.mjs` fails the build if the name
 * appears as a literal anywhere else in `src/`.
 *
 * Tenant brands (an agency's client brands) are a different thing entirely and
 * live in the database.
 */

export const PRODUCT_NAME: string = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? "Tari Studio";

/** The name under the home-screen icon: the full name when it fits (launchers cut at about 12 letters). */
export const APP_SHORT_NAME: string = PRODUCT_NAME.length <= 12 ? PRODUCT_NAME : (PRODUCT_NAME.split(" ")[0] ?? PRODUCT_NAME);

export const PRODUCT_TAGLINE =
  "AI images and video ads for African brands: make them, publish them, and see what they sell.";

/** Where system email appears to come from, before a domain exists. */
export const PRODUCT_EMAIL_FROM_NAME: string = PRODUCT_NAME;

/**
 * Logo files, cut from the owner's artwork by colour-to-alpha (public/brand/).
 * The supplied lock-up has a navy wordmark for light backgrounds; the `*Dark`
 * files carry a white wordmark for the dark console and landing page.
 */
export const PRODUCT_LOGO = {
  /** The T-and-play mark alone, square, transparent */
  mark: "/brand/tari-mark.png",
  /** Mark beside the wordmark, for navigation bars on dark backgrounds */
  horizontalDark: { src: "/brand/tari-studio-horizontal-dark.png", width: 1183, height: 322 },
  /** Mark beside the wordmark, navy, for light backgrounds */
  horizontal: { src: "/brand/tari-studio-horizontal.png", width: 1183, height: 322 },
  /** Stacked lock-up, white wordmark */
  stackedDark: { src: "/brand/tari-studio-logo-dark.png", width: 766, height: 889 },
  /** Gold, red and green recolour of the mark with a cream wordmark, for the African-themed public pages */
  afroMark: "/brand/tari-afro-mark.png",
  afroHorizontal: { src: "/brand/tari-afro-horizontal.png", width: 1183, height: 322 },
  afroHorizontalLight: { src: "/brand/tari-afro-horizontal-light.png", width: 1183, height: 322 },
  afroStackedLight: { src: "/brand/tari-afro-stacked-light.png", width: 766, height: 889 },
  afroStacked: { src: "/brand/tari-afro-stacked.png", width: 766, height: 889 },
  /** Stacked lock-up as supplied, navy wordmark */
  stacked: { src: "/brand/tari-studio-logo.png", width: 766, height: 889 },
} as const;

/** The group the product belongs to: its logo is shown as "A Tari Africa product" on the public and sign-in pages. */
export const PARENT_NAME = "Tari Africa";
export const PARENT_LOGO = { src: "/brand/tari-africa-logo.svg", width: 1084, height: 542 } as const;

/**
 * The company that sells and operates the platform: the merchant of record named
 * at checkout, in the footer and in the legal pages (Paystack international
 * payments letter, 18 Dec 2026). Keep these in step with tari.africa/terms.
 */
export const OPERATOR_NAME = "Tari Africa Platforms Limited";
export const OPERATOR_SHORT_NAME = "Tari Africa";
export const OPERATOR_URL = "https://tari.africa/";
export const OPERATOR_REG_NO = "PVT-5JUEV6KG";
export const OPERATOR_ADDRESS = "Ramco Court, Mombasa Road, Nairobi, Kenya";
/** Where people write for help, refunds and data requests. */
export const SUPPORT_EMAIL = "hello@tari.africa";
export const SUPPORT_PHONE = "+254 758 424 283";
export const SUPPORT_PHONE_HREF = "tel:+254758424283";

/** The company that builds and hosts the platform for the operator. */
export const BUILDER_NAME = "Phine Tech Ltd";
export const BUILDER_URL = "https://phinetech.co.ke/";
