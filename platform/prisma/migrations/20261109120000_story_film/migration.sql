-- Story Studio: the assembled film of a story, and each scene's film edit (include, trims).
ALTER TABLE "Story" ADD COLUMN "film" JSONB;
ALTER TABLE "StoryScene" ADD COLUMN "edit" JSONB;
