-- Plans bought in US dollars renew in US dollars (Paystack international payments, 18 Dec 2026).
ALTER TABLE "Subscription" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'KES';
