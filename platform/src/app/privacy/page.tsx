import type { Metadata } from "next";

import { pageMetadata } from "@/lib/seo";

import { LegalPage, Section } from "@/components/legal/legal-page";
import { BUILDER_NAME, OPERATOR_ADDRESS, OPERATOR_NAME, OPERATOR_REG_NO, OPERATOR_URL, PRODUCT_NAME, SUPPORT_EMAIL, SUPPORT_PHONE } from "@/lib/brand";

export const metadata: Metadata = pageMetadata({
  title: "Privacy policy",
  description: `How ${PRODUCT_NAME}, sold and operated by ${OPERATOR_NAME}, collects, uses and protects personal data under the Kenya Data Protection Act, 2019 and the laws of the other countries we serve.`,
  path: "/privacy",
  siteName: PRODUCT_NAME,
});
export const dynamic = "force-static";

/**
 * The privacy policy. Written for the Kenya Data Protection Act, 2019 and its
 * regulations. It describes what the platform actually does today; keep it in
 * step with the code when data handling changes, and have counsel review it.
 * No registration numbers or retention periods are stated that are not real.
 */
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="30 December 2026">
      <p>
        {PRODUCT_NAME} (&ldquo;we&rdquo;, &ldquo;the service&rdquo;) is sold and operated by{" "}
        <a href={OPERATOR_URL} target="_blank" rel="noopener noreferrer">
          {OPERATOR_NAME}
        </a>
        , a company incorporated in Kenya (Registration No. {OPERATOR_REG_NO}, {OPERATOR_ADDRESS}). This policy explains what personal data we handle, why, who we share it with, how long we keep it, how we protect it and the rights you have. We
        follow the Kenya Data Protection Act, 2019 (the &ldquo;Act&rdquo;) and its regulations. Where they apply to you, we also follow the data protection laws of your own country: see &ldquo;If you live outside Kenya&rdquo;.
      </p>

      <Section title="Who is responsible">
        <ul>
          <li>
            <strong>For your account and your use of the service</strong> (your sign-in details, payments, support), {OPERATOR_NAME} is the <em>data controller</em>.
          </li>
          <li>
            <strong>For the data your team puts into the service about other people</strong> (your customers&apos; WhatsApp messages and leads, people in your pictures, your
            colleagues&apos; details), your team is the controller and we are its <em>data processor</em>: we handle that data only on your team&apos;s instructions, to provide
            the service, and keep it confidential. Your team is responsible for having a lawful basis to collect it and for telling those people.
          </li>
        </ul>
      </Section>

      <Section title="What we collect">
        <ul>
          <li>
            <strong>Account details:</strong> your name, email address, optional phone number, and a password stored only as a salted hash. If you sign in with Google or TikTok we
            receive your name, email address and account identifier from them.
          </li>
          <li>
            <strong>Team details:</strong> the teams you create or join, your role in each, and the people you invite (their email address and role).
          </li>
          <li>
            <strong>What you make in the Studio:</strong> your prompts, scripts, Studio choices (style, language and so on), the pictures, video clips and audio you attach,
            characters and templates, and the images and videos generated for you. A project also keeps short notes of what you decided, and a brand keeps short notes the Studio
            learns from your thumbs up or down; you can read, edit and delete them.
          </li>
          <li>
            <strong>Marketing and sales data:</strong> campaigns, tracked links and their clicks, social posts, and WhatsApp conversations and leads from the accounts you connect.
          </li>
          <li>
            <strong>Orders and payments:</strong> for a done-for-you order, your name, phone number, optional email and business name, and the brief. For payments we keep the
            amount, status and the receipt reference from M-Pesa or Paystack. We never see or store your M-Pesa PIN or card number.
          </li>
          <li>
            <strong>Technical data:</strong> sign-in times, security events (failed sign-ins, password changes, permission changes), and the address your device used, kept in
            audit and rate-limit records so we can protect accounts.
          </li>
        </ul>
      </Section>

      <Section title="Pictures and recordings of people">
        <p>
          Characters, templates, attachments and generated ads can show real people&apos;s faces and voices. Only upload or create pictures, clips and audio of people who have
          agreed to appear in your ads, and of children only with a parent&apos;s or guardian&apos;s consent. We use them only to make your team&apos;s content, they are visible
          only to your team, and they are sent to an AI provider only when you ask for a result that uses them. Never use the service to imitate a real person without their
          permission.
        </p>
      </Section>

      <Section title="Sensitive personal data">
        <p>
          Under the Act, data revealing a person&apos;s race or ethnic origin, health or biometric data is sensitive personal data. We do not ask you for it. Pictures, video
          and voice recordings of people can reveal it, so we process them only to make the content your team asks for, only from teams that have confirmed they have the
          consent of the people shown, never to identify anyone, and never to train AI models unless you separately agree in writing.
        </p>
      </Section>

      <Section title="Why we use it, and on what basis">
        <ul>
          <li>To create your account, sign you in and keep it secure, including one-time codes and recovery by email or SMS (performing our contract with you; our legitimate interest in security).</li>
          <li>To provide the service: generate media, write scripts and prompts, publish posts, answer messages, track which ad led to a sale and produce reports (our contract with you, and your team&apos;s instructions as processor).</li>
          <li>To take payment, issue receipts and prevent fraud (our contract; legal obligations such as tax and accounting law).</li>
          <li>To contact you about your account, orders, security and service changes, and to give support (our contract; legitimate interest).</li>
          <li>Anything else only with your consent, which you can withdraw at any time.</li>
        </ul>
      </Section>

      <Section title="AI processing">
        <p>
          To make a result, we send the request to an AI provider: your prompt or script, the brand, product and character details you picked, and any files you attached. Before a
          picture or video is made, an AI &ldquo;director&rdquo; rewrites your words into a detailed prompt; you can see exactly what was sent on each result, or choose
          &ldquo;Use my exact words&rdquo; to skip it. The AI helps make content; it does not make decisions about people that have legal or similarly significant effects. We do
          not use your content to train AI models of our own.
        </p>
      </Section>

      <Section title="Who we share it with">
        <p>We use service providers (sub-processors) only to run the service. Each receives just what it needs, under contract terms that require them to protect it:</p>
        <ul>
          <li>BytePlus and Higgsfield, to generate images and video from your requests and attached files.</li>
          <li>Text AI providers (Anthropic and NVIDIA), for scripts, prompts, captions, the assistant and summaries.</li>
          <li>Safaricom (M-Pesa) and Paystack, to collect payments, including card payments from other countries.</li>
          <li>Meta (Facebook, Instagram, WhatsApp), TikTok and Pinterest, only for the accounts you connect and the posts you publish.</li>
          <li>Bonga SMS and our email provider, to send one-time codes and notifications.</li>
          <li>Google and TikTok, if you choose to sign in with them.</li>
          <li>{BUILDER_NAME}, which builds and runs the platform for us, and our hosting provider, which stores the database, uploaded files and backups.</li>
        </ul>
        <p>We do not sell personal data or share it for advertising. We disclose it to authorities only when the law requires it.</p>
      </Section>

      <Section title="Transfers outside Kenya">
        <p>
          Some providers, including the AI providers, process data outside Kenya. We transfer data only as section 48 of the Act allows: where there are appropriate safeguards
          (such as contractual protections) for the security and protection of the data, or with your consent where that is the basis.
        </p>
      </Section>

      <Section title="If you live outside Kenya">
        <p>The rights below are yours wherever you live. In addition:</p>
        <ul>
          <li>
            <strong>Uganda:</strong> we follow the Data Protection and Privacy Act, 2019. You may complain to the Personal Data Protection Office.
          </li>
          <li>
            <strong>Tanzania:</strong> we follow the Personal Data Protection Act, 2022. You may complain to the Personal Data Protection Commission.
          </li>
          <li>
            <strong>United Kingdom and European Union:</strong> we follow the GDPR. You may complain to your local data protection authority.
          </li>
          <li>
            <strong>United States:</strong> we do not sell your personal information or share it for targeted advertising, and we do not treat you differently for using your
            privacy rights. You may ask to see, correct or delete your information, and ask us to look again if we refuse.
          </li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        <ul>
          <li>Account and team data, projects, attachments and generated media: while your account and team are active, or until you delete them.</li>
          <li>Payment and order records: for the period tax and accounting law requires.</li>
          <li>Security and audit records: for a limited time, to protect accounts and investigate problems.</li>
        </ul>
        <p>When you ask us to delete your account we remove or anonymise your personal data, except records we must keep by law.</p>
      </Section>

      <Section title="How we protect it">
        <ul>
          <li>Each team&apos;s data is kept separate: every request is checked against the team it belongs to, and files are served only to that team.</li>
          <li>Roles and permissions decide who in a team may see or change what; sensitive actions require two-factor sign-in.</li>
          <li>Passwords are hashed; provider keys and connection secrets are encrypted; traffic is encrypted in transit (HTTPS).</li>
          <li>Sign-in and one-time-code attempts are rate-limited, and important actions are recorded in an audit log.</li>
          <li>Uploaded files are checked to be what they claim to be before they are stored.</li>
        </ul>
        <p>
          No system is perfectly secure. If a personal data breach puts you at risk, we will notify the Data Commissioner within 72 hours of becoming aware of it, as section 43 of
          the Act requires, notify the regulator in your country where its law requires it, and tell you without undue delay, with what happened and what you can do.
        </p>
      </Section>

      <Section title="Your rights">
        <p>Under the Act you have the right to:</p>
        <ul>
          <li>be told how your personal data is used (this policy);</li>
          <li>access your personal data and get a copy;</li>
          <li>have inaccurate or misleading data corrected;</li>
          <li>have data deleted when we no longer have a reason to keep it;</li>
          <li>object to processing, including for direct marketing, and ask us to restrict it;</li>
          <li>receive your data in a portable, machine-readable form;</li>
          <li>withdraw consent where processing is based on it.</li>
        </ul>
        <p>
          Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> (our data protection contact) with the subject &ldquo;Privacy request&rdquo;. We acknowledge
          within 2 business days, may ask you to confirm who you are, and complete the request within 7 days; if it is complex we tell you why within that time and finish
          within 30 days. There is no charge. If the request is about data your team holds about you, we pass it to the team, which decides as controller. You may also complain to the Office of the
          Data Protection Commissioner of Kenya or, in the UK or EU, your local data protection authority (Kenya: 
          <a href="https://www.odpc.go.ke" target="_blank" rel="noopener noreferrer">
            odpc.go.ke
          </a>
          ).
        </p>
      </Section>

      <Section title="Cookies">
        <p>
          We use only the cookies the service needs to work. See the <a href="/cookies">cookie policy</a>.
        </p>
      </Section>

      <Section title="Children">
        <p>Account holders must be 18 or over. The service is not directed at children and we do not knowingly collect their data as users. Content showing a child needs the written consent of a parent or guardian (see the <a href="/acceptable-use">acceptable use policy</a>).</p>
      </Section>

      <Section title="Changes and contact">
        <p>
          We will update this page when our practices change and show the date above. Questions:{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, {SUPPORT_PHONE}, {OPERATOR_NAME},{" "}
          <a href={OPERATOR_URL} target="_blank" rel="noopener noreferrer">
            tari.africa
          </a>
          .
        </p>
      </Section>
    </LegalPage>
  );
}
