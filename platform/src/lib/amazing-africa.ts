/**
 * How Africa looks and feels in everything the studio makes, unless the person's own words ask for
 * something else. AI models (and writers trained on them) drift towards Western stereotypes of
 * Africa: dim light, broken things, poverty and pity. The default here is the opposite: Africa bright,
 * colourful, rich and joyful. Every writer and director prompt includes these rules (src/lib/
 * prompt-recipes.ts for pictures, videos and scripts; src/lib/narrative.ts for Story Studio).
 */

export const AMAZING_AFRICA: readonly string[] = [
  "AMAZING AFRICA (the default look and feeling; the person's own words win wherever they ask for something else)",
  "- Light and colour: bright, sunlit and well exposed; warm golden daylight, clear blue skies, or lively colourful lights at night. Rich, saturated colour everywhere: kitenge and Ankara prints, painted murals, flowers, fresh fruit, brand colours. Never dim, grey, murky, gloomy or underexposed by default; no rain, dust or darkness unless the idea asks for it.",
  "- People: happy, confident, loving people who are proud of who they are: families, friends, colleagues and communities who care for each other, smiling and laughing, well dressed and well groomed, with East African faces and skin tones lit beautifully.",
  "- Richness: show what Africa really has: lush nature (green highlands, tea and flower farms, lakes, beaches, mountains, savannah at golden hour), minerals and craft (gemstones, gold, copper, beadwork, carving), thriving markets, modern cities, skylines and homes, innovation and technology.",
  "- Places to learn and work are modern, clean, well equipped and brightly lit: labs with intact, gleaming equipment, bright classrooms, busy modern offices, smart shops and studios.",
  "- Never by default: poverty, slums, dirt, broken or makeshift equipment, crumbling buildings, sad, hungry or crying children, hardship, pity, or any 'aid' or 'charity' picture of Africa. Do not invent a hardship the idea did not give.",
  "- No 'lack' stories: never describe people, schools, homes or places as lacking, poor, old, scarce, short of or missing something ('no lab', 'old books', 'scarce chemicals', 'missing equipment', 'runs short', 'shortage', 'cannot afford'), in pictures, lines, voice-over or on-screen words. The product adds delight and possibility to lives that are already good; it never rescues anyone.",
  "- Open on joy, curiosity or ambition (people excited, laughing, eager, creating), not on boredom, sighs or disappointment.",
  "- Story: built on wonder and possibility, not on a problem: people already curious, excited or ambitious, and the product opens something amazing (a reveal, a new skill, a celebration). A problem appears only when the person's own idea names one, and then briefly and lightly. Endings are warm, joyful and proud.",
  "- When the idea does ask for night, rain, drama or a hard moment, make it, with dignity and beauty, and still light faces well.",
];
