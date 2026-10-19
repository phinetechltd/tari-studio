import type { SeedPost } from "../blog-posts";

import { PART_01 } from "./part-01";
import { PART_02 } from "./part-02";
import { PART_03 } from "./part-03";
import { PART_04 } from "./part-04";
import { PART_05 } from "./part-05";
import { PART_06 } from "./part-06";
import { PART_07 } from "./part-07";
import { PART_08 } from "./part-08";
import { PART_09 } from "./part-09";
import { PART_10 } from "./part-10";

/**
 * The October 2026 batch: 100 posts on how Tari Studio fits Kenyan and African
 * industries, plus AI and technology news. Researched on 19 October 2026; news
 * posts link to their sources, product posts describe only what the Studio does
 * today, and prices are left to /pricing. No invented customers, quotes or figures.
 *
 * Every post's cover is the site's own branded card (/og), made from its title,
 * so no stock picture is shown without its "stock" label.
 */

/** A post as written; the cover is added below. */
export type Draft = Omit<SeedPost, "coverImageUrl">;

export const OCT_2026_CATEGORIES: Record<string, string> = {
  "Retail & e-commerce": "Selling more from dukas, supermarkets and online shops with short video and WhatsApp.",
  "Food & hospitality": "Restaurants, cafés, kitchens and bars: menus that move and tables that fill.",
  "Tourism & travel": "Safari operators, hotels and destinations winning the next booking.",
  "Real estate": "Developers, agents and landlords filling units and selling off-plan.",
  Education: "Schools, colleges and edtech telling their story to parents and learners.",
  "Health & wellness": "Clinics, pharmacies, gyms and health campaigns people actually watch.",
  Agriculture: "Farmers, agro-dealers, co-operatives and food brands from farm to shelf.",
  "Finance & fintech": "Banks, SACCOs, insurers and mobile money explaining money simply.",
  "Fashion & beauty": "Designers, salons, barbers and beauty brands made for African skin and style.",
  "Automotive & transport": "Car yards, matatus, logistics and the electric shift on the road.",
  "Events & sports": "AFCON 2027, concerts, races and celebrations: selling the moment.",
  "Energy & utilities": "Solar, clean cooking, meters and utilities explained on screen.",
  "NGOs & social impact": "Impact stories told with dignity, for donors and communities.",
  "Manufacturing & FMCG": "Made-in-Africa products competing on shelf and on screen.",
  "Creative economy": "Musicians, filmmakers, agencies and creators in the age of AI video.",
  "AI & tech news": "What happened in AI and technology, and what it means here.",
  "Africa tech": "Policy, funding, talent and big-tech moves across the continent.",
  "Marketing strategy": "Practical craft: hooks, shapes, tests, creators and measurement.",
  "Responsible AI": "Consent, labelling, bias, elections and the law in AI advertising.",
  "Ideas & vision": "Where African business and AI video could go next.",
};

/** The site's branded share card as a cover: title on top, category underneath. */
export const coverFor = (title: string, category: string) => `/og?title=${encodeURIComponent(title.slice(0, 90))}&subtitle=${encodeURIComponent(category)}`;

export const OCT_2026_POSTS: SeedPost[] = [...PART_01, ...PART_02, ...PART_03, ...PART_04, ...PART_05, ...PART_06, ...PART_07, ...PART_08, ...PART_09, ...PART_10].map((p) => ({
  ...p,
  coverImageUrl: coverFor(p.title, p.category),
}));
