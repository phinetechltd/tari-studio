-- A story imported from a storybook PDF keeps the PDF it came from.
ALTER TABLE "Story" ADD COLUMN "sourceKey" TEXT;
