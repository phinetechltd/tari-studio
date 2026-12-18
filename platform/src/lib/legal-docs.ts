/**
 * Terms of Service, Refund and Cancellation Policy, and Acceptable Use and
 * Responsible AI Policy for Tari Studio. The same rules as tari.africa/terms,
 * /refunds and /acceptable-use (Tari Africa site, src/data/legal.js), scoped to
 * the Studio. They state what the code does: keep them in step with
 * src/lib/pricing.ts, src/server/subscriptions.ts, src/lib/moderation.ts and the
 * AI label (src/server/ai-label.ts), and have counsel review them.
 *
 * Paragraph strings; arrays render as bullet lists.
 */

import {
  OPERATOR_ADDRESS,
  OPERATOR_NAME,
  OPERATOR_REG_NO,
  PRODUCT_NAME,
  SUPPORT_EMAIL,
  SUPPORT_PHONE,
} from "./brand";

export const LEGAL_UPDATED = "18 December 2026";

export type LegalBlock = string | string[];
export interface LegalSection {
  id: string;
  title: string;
  body: LegalBlock[];
}
export interface LegalDoc {
  title: string;
  lead: string;
  sections: LegalSection[];
}

const P = PRODUCT_NAME;
const E = SUPPORT_EMAIL;
const CONTACT_LINE = `${E} · ${SUPPORT_PHONE} · ${OPERATOR_ADDRESS}`;

export const TERMS: LegalDoc = {
  title: "Terms of Service",
  lead: `The terms that apply when you create an account, buy a plan or credits, and use ${P}.`,
  sections: [
    {
      id: "about",
      title: "Who we are",
      body: [
        `${P} is sold and operated by ${OPERATOR_NAME} ("Tari Africa", "we", "us"), a private company incorporated in Kenya under the Companies Act, 2015, registration number ${OPERATOR_REG_NO}, of ${OPERATOR_ADDRESS}. We are the seller and merchant of record: we take your payment, provide the service, and handle support, refunds and complaints.`,
        `${P} is a self-service AI content platform. You use it yourself through an automated content director, which turns a brief and brand details into a content plan, scripts, captions, storyboards and finished content, and through video and image models tuned to represent African and Black people, languages, settings and culture.`,
        "By creating an account or paying, you agree to these terms, our Refund and Cancellation Policy, our Acceptable Use and Responsible AI Policy and our Privacy Policy.",
      ],
    },
    {
      id: "eligibility",
      title: "Who can use it",
      body: [
        [
          `${P} is for adults. You must be 18 or over to create an account, join a team or pay.`,
          "If you accept these terms for a business or other organisation, you confirm you are authorised to bind it.",
          "You must not use the service if the law of your country forbids it, or if you are subject to sanctions that forbid us from dealing with you.",
        ],
      ],
    },
    {
      id: "accounts",
      title: "Your account and team",
      body: [
        `Give us accurate details and keep your password secret. You are responsible for activity on your account. Tell us at once at ${E} if you think someone else has used it.`,
        "A team owner decides who joins the team and what they may do, and is responsible for them following these terms.",
      ],
    },
    {
      id: "payment",
      title: "Prices and payment",
      body: [
        [
          "Prices, the currency, the credits included, renewal terms and our refund policy are shown before you pay. The price at checkout is the price you pay, including any taxes we must charge.",
          "Payments are processed by Paystack, a licensed payment provider. In Kenya you can also pay by M-Pesa. We never see or store your full card number or M-Pesa PIN.",
          "Prices are in Kenyan shillings, and in US dollars where card payment in dollars is offered at checkout. Your bank may add its own foreign exchange or card fees.",
          "We issue tax invoices through the Kenya Revenue Authority eTIMS system. A receipt is emailed after each payment and the payment appears on your Billing page.",
          "Larger business plans can also be paid by Paystack invoice.",
          "We may correct obvious pricing errors. If we do, we tell you before applying the order and you may cancel for a full refund.",
        ],
      ],
    },
    {
      id: "subscriptions",
      title: "Plans and automatic renewal",
      body: [
        [
          "Monthly and annual plans include a set number of credits. Annual plans give their credits month by month.",
          "If you pay by card, you can let the plan renew automatically with that card at the end of each period. You can switch renewal off at any time on the Billing page. You keep the plan until the end of the period you paid for.",
          "We email you at least 7 days before an annual plan renews, with the date and amount.",
          "A renewal charges the price you bought the plan at. If we raise the price of your plan we tell you at least 30 days before it applies to you, and you can switch renewal off first.",
          "If a renewal payment fails we try again and tell you. If it stays unpaid, the plan ends.",
        ],
      ],
    },
    {
      id: "credits",
      title: "Credits",
      body: [
        [
          "Plan credits and top-up packs go into one credit balance for your team. Before anything is made, the Studio shows how many credits it will use, and every use is logged on the Billing page.",
          `Credits can only be used for content on ${P}. They have no cash value and cannot be transferred, sold, withdrawn, exchanged for money or used to pay anyone else. They are not a wallet, a deposit or a stored value product.`,
          "Credits do not expire while your account is open. If a plan ends, the credits already in your balance stay.",
          "If a generation fails on our side, its credits are returned to your balance automatically.",
          "Money refunds for credits are covered by the Refund and Cancellation Policy.",
        ],
      ],
    },
    {
      id: "delivery",
      title: "Delivery",
      body: [
        `${P} is delivered online. Access starts and credits appear in your balance as soon as the payment is confirmed. You create, edit and download content directly from the platform. No physical goods are shipped.`,
      ],
    },
    {
      id: "acceptable-use",
      title: "Acceptable use and responsible AI",
      body: [
        "You must follow the Acceptable Use and Responsible AI Policy. In particular you must not impersonate anyone, make deepfakes, use a person's face or voice without their written consent, or create sexual, hateful, misleading or unlawful content.",
        "Prompts are checked before generation, AI generated videos carry a label, and we may remove content or suspend or close accounts that break the policy. Accounts suspended for serious or repeated breaches are not refunded.",
      ],
    },
    {
      id: "content",
      title: "Your content and AI outputs",
      body: [
        [
          "You keep ownership of what you upload. You give us a licence to store and process it only to provide the service to your team.",
          "Subject to these terms and to other people's rights, you may use the content you generate for any lawful purpose, including commercial advertising. Check it before you publish: you are responsible for what it shows and claims.",
          "AI can produce similar results for different users, and the law on ownership of AI generated material is still developing. We do not promise that an output is unique or registrable as your intellectual property.",
          "We do not use your uploads, prompts or outputs to train AI models unless you separately agree in writing.",
          `The ${P} name and logo, our software, models and designs belong to us or our licensors.`,
        ],
      ],
    },
    {
      id: "availability",
      title: "Availability and changes",
      body: [
        "We work to keep the service available, but it may sometimes be unavailable for maintenance or reasons outside our control, and AI providers may change their models. If a change materially reduces what you paid for, you may cancel and receive a pro rata refund of the unused part of your prepaid period.",
      ],
    },
    {
      id: "termination",
      title: "Suspension and closing an account",
      body: [
        [
          `You may close your account at any time by writing to ${E}.`,
          "We may suspend or close an account, with notice where the law and safety allow, for breach of these terms or the Acceptable Use and Responsible AI Policy, non-payment, fraud or chargeback abuse, or where the law requires it.",
          "After an account closes you can download your content for 30 days, unless it was closed for unlawful content. Then we delete it as the Privacy Policy describes.",
        ],
      ],
    },
    {
      id: "consumer-rights",
      title: "Your rights as a consumer",
      body: [
        "Nothing in these terms takes away rights you have under consumer protection law that cannot be excluded, including the Consumer Protection Act, 2012 of Kenya and the mandatory consumer law of the country where you live.",
        "Consumers in the United Kingdom and the European Union normally have 14 days to cancel a contract for digital services. When you generate content, you ask us to start the service at once and you lose that right for the part already supplied. Our own refund windows still apply.",
      ],
    },
    {
      id: "liability",
      title: "Our responsibility to you",
      body: [
        "We provide the service with reasonable care and skill. To the extent the law allows, we do not promise that AI outputs will be accurate, error free or fit for a particular purpose, and we are not liable for indirect or consequential loss or for loss of profit, revenue, data or business opportunity.",
        "Our total liability for any claim is limited to what you paid us in the 12 months before it. Nothing limits liability that cannot be limited by law, including for fraud or for death or personal injury caused by negligence.",
      ],
    },
    {
      id: "complaints",
      title: "Complaints and disputes",
      body: [
        [
          `Step 1. Write to ${E} or call ${SUPPORT_PHONE}, with your account email and payment reference. We acknowledge within one business day.`,
          "Step 2. We investigate and answer in writing within 10 business days, or tell you why we need longer.",
          "Step 3. If you are not satisfied, ask for a review by a director. We reply within a further 10 business days.",
          "Step 4. If it is still not resolved, either of us may refer it to mediation in Nairobi before going to court. Consumers may also contact the Competition Authority of Kenya or their national consumer authority, and data protection complaints may go to the Office of the Data Protection Commissioner of Kenya.",
        ],
        "Please contact us before disputing a card payment with your bank: a refund through us is faster than a chargeback.",
      ],
    },
    {
      id: "law",
      title: "Governing law",
      body: [
        "These terms are governed by the laws of Kenya and the courts of Kenya sitting in Nairobi have jurisdiction. If you are a consumer living outside Kenya, you keep the protection of the mandatory laws of your country and may bring a claim in your local courts.",
      ],
    },
    {
      id: "changes",
      title: "Changes to these terms",
      body: [
        "We publish any new version on this page with its date. For changes that affect paying customers we email you at least 30 days before they apply, and you may cancel before then.",
      ],
    },
    {
      id: "contact",
      title: "Contact",
      body: [`${OPERATOR_NAME}, registration number ${OPERATOR_REG_NO}. ${CONTACT_LINE}. We respond within one business day.`],
    },
  ],
};

export const REFUNDS: LegalDoc = {
  title: "Refund and Cancellation Policy",
  lead: `How to cancel a ${P} plan, when you can get your money back, and how to ask.`,
  sections: [
    {
      id: "summary",
      title: "Summary",
      body: [
        [
          "Switch renewal off at any time on the Billing page; you keep the plan until the end of the period you paid for.",
          "Full refund within 7 days of your first payment for a plan, if fewer than 20 percent of its credits have been used.",
          "Unused top-up credits refunded within 14 days of purchase.",
          "Failed generations give their credits back automatically.",
          "We email you 7 days before an annual plan renews.",
          "Refunds go back to the original payment method.",
        ],
        `The seller is ${OPERATOR_NAME}. This policy is part of our Terms of Service.`,
      ],
    },
    {
      id: "cancel",
      title: "How to cancel",
      body: [
        [
          "Open Billing and switch automatic renewal off. The page shows the date your plan ends.",
          `Or write to ${E} from your account email and we will switch it off and confirm in writing.`,
          "Plans paid by M-Pesa do not renew automatically; they simply end unless you pay again.",
          "Cancelling stops future payments. On its own it does not refund the current period; see below.",
        ],
      ],
    },
    {
      id: "plans",
      title: "Plans",
      body: [
        [
          "First payment for a plan: full refund if you ask within 7 days of the payment and have used fewer than 20 percent of the credits it gave.",
          "Annual renewals: if you forgot to switch renewal off and ask within 7 days of the renewal payment without having used the new period's credits, we refund it in full.",
          "Monthly renewals: switch renewal off before the renewal date to avoid being charged.",
          "When a plan payment is refunded, the credits it gave are removed from your balance.",
        ],
      ],
    },
    {
      id: "top-ups",
      title: "Credit top-ups",
      body: [
        [
          "Unused credits from a top-up pack are refunded at the price you paid per credit if you ask within 14 days of purchase.",
          "Credits used from your balance are counted against plan credits first.",
          "If a generation fails on our side, its credits go back to your balance automatically. This is a return of credits, not money.",
          "Credits have no cash value: apart from the refunds in this policy, they are not paid out in money.",
        ],
      ],
    },
    {
      id: "always",
      title: "When we always refund",
      body: [
        [
          "You were charged twice for the same thing, or charged after you switched renewal off.",
          "You were charged the wrong amount.",
          "We could not deliver the credits or plan you paid for.",
          "We made a change that materially reduced what you paid for and you chose to cancel (pro rata for the unused period).",
        ],
      ],
    },
    {
      id: "no-refund",
      title: "When we do not refund",
      body: [
        [
          "After the windows above have passed, unless the law requires a refund.",
          "Where 20 percent or more of a plan's credits have been used.",
          "Accounts suspended or closed for breaking the Acceptable Use and Responsible AI Policy, for fraud, or for refund or chargeback abuse.",
          "Dislike of the creative style of content produced as requested. You can regenerate it.",
        ],
        "None of this affects your rights under consumer protection law, including the Consumer Protection Act, 2012 of Kenya and the mandatory consumer law of the country where you live.",
      ],
    },
    {
      id: "procedure",
      title: "How to ask for a refund",
      body: [
        [
          `Step 1. Email ${E} from your account email with the subject "Refund", the payment reference from your Billing page or receipt, and the reason.`,
          "Step 2. We acknowledge within one business day.",
          "Step 3. We check the payment and the credit usage log and give you a written decision within 5 business days.",
          "Step 4. If approved, we send the refund through Paystack or M-Pesa to the original card or mobile money account within 2 business days. It usually reaches you within 5 to 10 business days, depending on your bank or provider.",
          "Step 5. If you disagree with the decision, follow the complaints steps in the Terms of Service.",
        ],
        "Refunds are paid in the currency you paid in, to the account you paid from. Fees and exchange differences charged by your bank are outside our control.",
      ],
    },
    {
      id: "chargebacks",
      title: "Chargebacks",
      body: [
        "Please contact us before disputing a payment with your bank. If a chargeback is raised, we give the payment provider the records we keep for every transaction: the checkout record, the receipt, the credits granted and the usage log, including generations and downloads. Paid features may be paused while it is open.",
      ],
    },
    {
      id: "contact",
      title: "Contact",
      body: [`Refunds and cancellations: ${CONTACT_LINE}.`],
    },
  ],
};

export const ACCEPTABLE_USE: LegalDoc = {
  title: "Acceptable Use and Responsible AI Policy",
  lead: `What you may and may not create with ${P}, how we check content, how AI videos are labelled, and how to report misuse.`,
  sections: [
    {
      id: "people",
      title: "Real people, faces and voices",
      body: [
        [
          "Do not impersonate a real person or organisation, or present content as coming from someone who did not make or approve it.",
          "Do not make deepfakes: realistic images, video or audio showing a real person saying or doing something they did not say or do.",
          "Use a person's face, body, name or voice only with their written consent. Keep it, and show it to us if we ask. For anyone under 18 you need the written consent of a parent or guardian.",
          "Characters and attachments of real people are visible only to your team and are sent to an AI provider only when you ask for a result that uses them.",
        ],
      ],
    },
    {
      id: "prohibited",
      title: "Prohibited content",
      body: [
        "You must not create, upload or publish content that:",
        [
          "Is sexual or pornographic, or sexualises anyone under 18 in any way.",
          "Promotes hate, discrimination or violence because of race, ethnicity, tribe, nationality, religion, gender, sexual orientation, disability or another protected characteristic.",
          "Harasses, threatens or defames anyone.",
          "Promotes terrorism, violent extremism, self harm or dangerous activities.",
          "Makes false or misleading claims, including fake reviews and false health, financial or product claims, or breaks advertising or consumer protection law.",
          "Spreads false information about elections, voting or public health, or impersonates a candidate, official or government body.",
          "Infringes copyright, trademarks or other rights.",
          "Promotes illegal goods or services, unlicensed gambling, weapons, drugs, scams or fraud.",
        ],
      ],
    },
    {
      id: "platform",
      title: "Fair use of the platform",
      body: [
        [
          "Do not attack, overload or probe the service, or get around limits, checks or payment.",
          "Do not share accounts outside your team, resell access or credits, or create accounts with automated tools.",
          "Use the public API and MCP server only with your own API keys and within their limits.",
        ],
      ],
    },
    {
      id: "moderation",
      title: "How we check content",
      body: [
        [
          "Every prompt and script is checked before it is sent to a model. Requests that clearly break this policy are refused and the refusal is logged; no credits are charged.",
          "The AI providers we use apply their own safety filters to prompts and results.",
          "Our team reviews reports and flagged requests. We look at a team's content only as far as needed to enforce this policy, investigate abuse or meet a legal duty, and we record what we did.",
        ],
      ],
    },
    {
      id: "labels",
      title: "AI labels",
      body: [
        [
          `Videos made with ${P} carry a visible "Made with AI" label, and their files record in their metadata that they were made with AI.`,
          "Do not remove or hide the label in a way that misleads people into thinking AI content is real footage of real events or people.",
          "When you publish on Facebook, Instagram, TikTok or YouTube, turn on the platform's own AI content disclosure where it has one.",
        ],
      ],
    },
    {
      id: "representation",
      title: "Representing African and Black people with respect",
      body: [
        "Our models are tuned to represent African and Black people, skin tones, languages, settings and cultures accurately. Use them to show people with dignity, never to create stereotypes or caricatures or to mock any people, tribe or culture. Tell us when an output is biased or inaccurate: reports help us improve.",
      ],
    },
    {
      id: "enforcement",
      title: "If the policy is broken",
      body: [
        [
          "We may refuse a request, remove content, limit features, or suspend or close the account, depending on how serious the breach is.",
          "Accounts suspended or closed for serious or repeated breaches are not refunded.",
          "We report child sexual abuse material and credible threats to life to the authorities.",
          `If you think we got it wrong, write to ${E} within 14 days. Someone other than the person who decided reviews it and replies within 10 business days.`,
        ],
      ],
    },
    {
      id: "report",
      title: "Report misuse or ask for removal",
      body: [
        [
          `Email ${E} with the subject "Report", a link to or copy of the content, and why it is a problem. If it uses your face, voice or work, say so and include your contact details.`,
          "We acknowledge within one business day. Reports of non-consensual intimate content, deepfakes of real people, or content involving children are handled first, normally within 24 hours.",
          "We tell you what we did. We do not give the account holder your contact details unless you agree.",
        ],
      ],
    },
    {
      id: "contact",
      title: "Contact",
      body: [`Reports and questions: ${CONTACT_LINE}.`],
    },
  ],
};
