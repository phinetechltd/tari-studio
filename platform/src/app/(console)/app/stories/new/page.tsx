import type { Metadata } from "next";

import { NewStoryForm } from "@/components/stories/new-story-form";
import { PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { listCharacters } from "@/server/characters";

export const metadata: Metadata = { title: "New story" };
export const dynamic = "force-dynamic";

export default async function NewStoryPage({ searchParams }: { searchParams: Promise<{ brand?: string; idea?: string }> }) {
  const { organizationId } = await requirePermission("ai:generate");
  const { brand, idea } = await searchParams;
  const [brands, characters] = await Promise.all([
    db.brand.findMany({ where: { organizationId, status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listCharacters(organizationId),
  ]);
  return (
    <>
      <PageHeader title="New story" subtitle="Start with an idea. The writer proposes directions before anything is written in full." back={{ href: "/app/stories", label: "Stories" }} />
      <NewStoryForm
        brands={brands}
        characters={characters.map((c) => ({ id: c.id, name: c.name }))}
        start={{ brandId: brands.find((b) => b.id === brand)?.id ?? null, idea: (idea ?? "").slice(0, 2000) }}
      />
    </>
  );
}
