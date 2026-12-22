/**
 * Storytelling styles: how the AI director tells a story, not only how it looks.
 *
 * Each style is a way of telling a 5 to 30 second ad (or implying a story in a
 * single picture), drawn from the craft of well-known cinema directors, from
 * reality and documentary television, from advertising classics, and from
 * African oral and screen storytelling. They are written as techniques (how
 * the frame is built, how the story moves, how people talk) so the director
 * can apply them to any brand; no film, show or person is ever reproduced.
 *
 * Pure and shared: the Studio's quote card lists them, the director (and the
 * script writer) read them, Autopilot rotates through them, and the public
 * API and MCP tools accept their keys.
 */

export const STORY_GROUPS = ["African storytelling", "Cinema", "Reality and documentary", "Advertising classics"] as const;
export type StoryGroup = (typeof STORY_GROUPS)[number];

export interface StoryStyle {
  key: string;
  label: string;
  group: StoryGroup;
  /** One line for the person choosing it */
  summary: string;
  /** Whose craft it borrows from, named as influence only */
  inspiredBy: string;
  /** The beats of the story, in order */
  structure: string;
  /** Camera, light, edit, colour */
  craft: string;
  /** How people talk: narration, dialogue, tone */
  voice: string;
  /** Music and sound design */
  sound: string;
  /** What makes it feel East African, concretely */
  local: string;
  /** A short phrase for the composed prompt (when the director does not run) */
  recipe: string;
  /** Which kinds of result it suits; images get the implied-story version */
  media: ReadonlyArray<"IMAGE" | "VIDEO">;
}

const s = (x: StoryStyle) => x;

export const STORY_STYLES: readonly StoryStyle[] = [
  // ── African storytelling ────────────────────────────────────────────
  s({
    key: "hadithi",
    label: "Hadithi: the folktale",
    group: "African storytelling",
    summary: "A storyteller opens with a proverb and tells it like a tale told around a fire.",
    inspiredBy: "the griot tradition and Swahili oral storytelling",
    structure: "Open with a storyteller's call and a proverb (“Hadithi, hadithi? Hadithi njoo…” or a Swahili methali that fits), set the scene with one character and their want, a small test, the product as the wise turn, and a closing moral that is the brand's promise.",
    craft: "Warm, golden, slightly theatrical light; the storyteller or a listener's face in close-up; slow, deliberate camera; one wide establishing shot; a final tableau.",
    voice: "A warm narrator (an aunt, a grandfather, a market elder) speaks in rhythm, with repetition and a final line that lands like a proverb. Characters speak little.",
    sound: "A single instrument (nyatiti, kalimba, a soft drum) under the voice; the room goes quiet for the moral.",
    local: "A real courtyard, a kitchen, a veranda at dusk; names like Wanjiru, Otieno, Amina, Baraka; Kiswahili proverbs quoted exactly (Haraka haraka haina baraka; Mgaagaa na upwa hali wali mkavu).",
    recipe: "told like a Swahili folktale with a narrator and a proverb, warm golden light, a final moral that is the brand promise",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "nairobi-hustle",
    label: "Nairobi hustle",
    group: "African storytelling",
    summary: "Gritty, fast and proud: a hustler's day, with the product as the edge.",
    inspiredBy: "Kenyan urban cinema such as Nairobi Half Life, and Gengetone music video energy",
    structure: "Cold open on the grind (5 a.m., a matatu stage, a kiosk opening, a delivery rider), a setback that costs time or money, the product as the smart move, the win shown in a customer's reaction, a confident last line.",
    craft: "Handheld, eye-level, quick cuts on the beat; real street light, neon and matatu lights at night; bold colour; a hero low-angle shot for the win.",
    voice: "Sheng and Kiswahili-English mix spoken fast and dry; short lines; no preaching. The hustler talks to us like a friend.",
    sound: "Gengetone or Afro-drill beat with a drop on the win; city ambience: hooters, vendors, a boda engine.",
    local: "Matatus with graffiti and sound systems, boda bodas, M-Pesa agent booths, Gikomba, River Road, Eastleigh, a chips-mwitu stand; a till number flashed on screen only if given.",
    recipe: "a gritty, proud Nairobi hustle story, handheld street energy, Sheng lines, a beat drop on the win",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "afrobubblegum",
    label: "Afrobubblegum: joyful colour",
    group: "African storytelling",
    summary: "Fun, frivolous and fierce African joy: colour, dance and friendship.",
    inspiredBy: "Wanuri Kahiu's Afrobubblegum idea of joyful, colourful African stories",
    structure: "Start in the middle of fun (a dance, a laugh, a dare between friends), the product joins the fun rather than fixing a problem, a playful twist, end on a freeze-frame of joy with the brand.",
    craft: "Saturated candy colour with the brand palette, symmetrical playful framing, whip pans and match cuts, bright even light, pastel walls and bold prints.",
    voice: "Young, witty, warm; friends teasing each other in Kiswahili-English; one punchline.",
    sound: "Afrobeats or Amapiano with a hook; claps and laughter in the mix.",
    local: "Ankara and kitenge fashion, braids and fades, a rooftop in Kilimani, a Mombasa beach, a Kisumu lakeside; Kenyan youth slang used naturally.",
    recipe: "joyful Afrobubblegum energy, saturated candy colours with the brand palette, friends laughing and dancing, a freeze-frame finish",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "nollywood",
    label: "Nollywood drama",
    group: "African storytelling",
    summary: "Big emotion, a family twist and a satisfying resolution.",
    inspiredBy: "Nollywood's melodrama and the heightened, warm family dramas of African television",
    structure: "A family moment with tension (a mother-in-law's visit, a wedding budget, a report card), a dramatic reveal with a sting, the product changes the mood, a reconciliation and a line everyone will quote.",
    craft: "Rich warm interiors, two-shots and reaction close-ups, a dramatic zoom on the reveal, a soft glow on the happy ending.",
    voice: "Expressive, slightly larger than life; strong characters with memorable catchphrases; respectful humour about family.",
    sound: "A dramatic sting on the reveal, then warm highlife or rumba for the resolution.",
    local: "A Kenyan family home or a church fundraiser, chapati and tea on the table, Kiswahili and English, aunties and uncles with opinions.",
    recipe: "warm Nollywood-style family drama with a reveal, big reactions and a happy resolution",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "ubuntu",
    label: "Ubuntu: community heart",
    group: "African storytelling",
    summary: "Quiet, dignified and moving: one person's small act lifts others.",
    inspiredBy: "the neo-realist humanism of Ousmane Sembène and intimate African documentary portraits",
    structure: "A person we care about and their ordinary work, a need in their community, the product lets them give or do more, the effect seen on other people's faces, a still, dignified close.",
    craft: "Natural light, long steady takes, faces held in close-up, honest textures (mabati, dust, chalk), muted but warm colour; no flashy moves.",
    voice: "Sparse, sincere narration in the first person or none at all; real-sounding dialogue; silence allowed.",
    sound: "Ambient sound first (birds, a radio, children), a single guitar or voice comes in late.",
    local: "A shamba in Murang'a, a clinic in Kitui, a school in Kibera, a women's chama meeting; Kiswahili or mother tongue with subtitles implied.",
    recipe: "a quiet, dignified community story in natural light, long steady takes on real faces, one small act that lifts others",
    media: ["VIDEO", "IMAGE"],
  }),

  // ── Cinema ───────────────────────────────────────────────────────────
  s({
    key: "symmetry",
    label: "Symmetry and whimsy",
    group: "Cinema",
    summary: "Centred frames, pastel palette, deadpan charm and chapter cards.",
    inspiredBy: "Wes Anderson's symmetrical, storybook compositions",
    structure: "Chapter cards introduce each beat (“Chapter one: the shop”), a deadpan character faces the camera, a tidy problem, a tidy solution with the product placed dead-centre, a final group tableau.",
    craft: "Perfectly centred one-point perspective, flat lateral tracking and whip pans, pastel palette with the brand colours as accents, overhead flat-lays of objects in neat rows, storybook typography for on-screen words.",
    voice: "Dry, precise, polite narration; characters speak in short formal sentences without smiling, which is the joke.",
    sound: "A plucked, light orchestral or marimba tune; crisp foley.",
    local: "A pastel-painted duka, a hotel lobby in Nairobi, a neat matatu interior, uniforms and name badges; Kenyan politeness played straight.",
    recipe: "symmetrical storybook composition, centred one-point perspective, pastel palette with the brand colours, deadpan charm",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "epic",
    label: "Epic tension",
    group: "Cinema",
    summary: "A ticking clock, cross-cut tension and a thunderous payoff.",
    inspiredBy: "Christopher Nolan's time-driven, cross-cut set pieces",
    structure: "A deadline is set in the first line (“Order closes in ten minutes”), two threads cut against each other, stakes rise, the product is the move that beats the clock, a hard cut to black with the brand.",
    craft: "Wide anamorphic-feeling frames, cool blues and steel with one warm brand accent, slow push-ins that speed up, crisp cross-cutting, a low rumble under everything.",
    voice: "Low, serious, few words; a countdown spoken or shown; no jokes.",
    sound: "A rising pulse and a brass swell; silence just before the payoff; a deep hit on the brand.",
    local: "Nairobi CBD at night, the Expressway lights, a Thika Road traffic race against time, a Mombasa port crane; the clock is a phone screen.",
    recipe: "epic cross-cut tension with a ticking clock, cool steel palette with one warm brand accent, a thunderous payoff",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "street-poetry",
    label: "Street poetry",
    group: "Cinema",
    summary: "Characters speak straight to camera; the neighbourhood is the hero.",
    inspiredBy: "Spike Lee's direct-address, neighbourhood-rooted storytelling",
    structure: "A chorus of neighbours each say one line to camera about the problem, the product arrives through one of them, the chorus returns changed, a final line delivered with a stare.",
    craft: "Direct address to the lens, a floating dolly shot where the person glides through the street, saturated primary colours, Dutch tilts on tension, murals and signage as backdrop.",
    voice: "Rhythmic, opinionated, funny; overlapping voices; call and response.",
    sound: "Live-feeling percussion and a soul or benga sample; the street's own noise kept in.",
    local: "A Nairobi estate corridor, a Kisumu street, mama mboga stalls, a barber shop debate, the matatu crew; Sheng and Luo or Kikuyu phrases where they fit.",
    recipe: "street-poetry style with people speaking straight to camera, a gliding dolly through the neighbourhood, saturated colour",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "intimate",
    label: "Intimate realism",
    group: "Cinema",
    summary: "Close faces, soft light, quiet feeling; nothing shouted.",
    inspiredBy: "Barry Jenkins' tender, close-held realism",
    structure: "A glance, a small gesture, a memory; the product is part of a tender moment between two people; the feeling resolves without a hard sell; the brand appears last, softly.",
    craft: "Shallow focus on eyes and hands, soft window light and magic hour, slow motion sparingly, skin tones rendered rich and true, a muted jewel palette.",
    voice: "Whispered or quiet lines, pauses that mean something; often one line of voice-over at the end.",
    sound: "Strings or a soft piano; ambient hush; breath and small sounds kept.",
    local: "A Nairobi flat at golden hour, a Mombasa balcony with the sea behind, a mother and daughter plaiting hair, a couple sharing tea at a kibanda.",
    recipe: "intimate realism with soft window light, shallow focus on faces and hands, a tender quiet moment, a muted jewel palette",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "kinetic",
    label: "Kinetic montage",
    group: "Cinema",
    summary: "Fast cuts on the beat, visual gags, every frame moving.",
    inspiredBy: "Edgar Wright's beat-cut comedy and music-video montage",
    structure: "A rapid routine (getting ready, opening the shop) cut in snaps, a comic hitch, the product fixes it in three fast beats, a smash cut to the result, a quick stamp of the brand.",
    craft: "Whip pans, smash zooms, match cuts on sound, split screens, on-screen text that pops with each hit, bright punchy colour.",
    voice: "Barely any; a few sharp words timed to the cuts; sound effects do the talking.",
    sound: "A driving beat; every cut lands on a hit; cartoonish foley for the gags.",
    local: "A boda ride through Nairobi, a salon getting a client ready, a kiosk restock, matatu doors sliding, a phone buzzing with an M-Pesa message.",
    recipe: "kinetic montage with fast beat-matched cuts, whip pans and smash zooms, popping on-screen text",
    media: ["VIDEO"],
  }),
  s({
    key: "magic",
    label: "Magical realism",
    group: "Cinema",
    summary: "One impossible, wonderful thing happens in an ordinary place.",
    inspiredBy: "Supa Modo's homemade superhero wonder and magical-realist cinema",
    structure: "An ordinary place and person, a wish said aloud, the product makes one impossible thing happen (the shop lights up, time slows, the sky changes), delight on real faces, a gentle return to normal with the brand.",
    craft: "Natural light that turns golden on the magic, one clean visual effect, slow motion on the wonder, children or elders as witnesses, warm earthy colour.",
    voice: "Childlike wonder or a grandmother's calm; one wish, one line of awe.",
    sound: "A soft rising chime on the magic, then a warm melody; real ambience under it.",
    local: "An upcountry village, a Nairobi estate at dusk, a school field, a jua kali workshop; the magic uses local things (a jiko glows, a kanga flies).",
    recipe: "magical realism, one wonderful impossible moment in an ordinary East African place, golden light on the wonder",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "musical",
    label: "Musical spectacle",
    group: "Cinema",
    summary: "The whole street breaks into song and dance for the product.",
    inspiredBy: "Bollywood's big song numbers and the Afro-musical",
    structure: "A spark (someone tries the product), a hook sung by one person, the crowd joins, a choreographed set piece, a final pose with the brand name sung.",
    craft: "Wide shots of choreography, crane or drone rise on the chorus, colour-coordinated costumes in the brand palette, confetti or fabric in the air, bright sun.",
    voice: "Sung lines in Kiswahili or the mix, a chanted brand hook, playful spoken asides.",
    sound: "A full Afropop or Bongo Flava number with a chant-along chorus and drums.",
    local: "A market square, a matatu terminus, a wedding, a Mombasa beach; kangas and lesos as props; Gengetone or Bongo flavour.",
    recipe: "a musical spectacle where the street breaks into song and dance, wide choreography shots, costumes in the brand colours",
    media: ["VIDEO"],
  }),

  // ── Reality and documentary ─────────────────────────────────────────
  s({
    key: "nature-doc",
    label: "Nature documentary",
    group: "Reality and documentary",
    summary: "A hushed narrator observes the customer in their natural habitat.",
    inspiredBy: "the observational narration of wildlife documentaries",
    structure: "The narrator introduces the “species” (the Nairobi commuter, the small-business owner) and its habitat, observes a daily ritual, notes the challenge, watches the product solve it with awe, closes with a line about survival and thriving.",
    craft: "Long lenses, slow pans, golden-hour light, extreme close-ups of details, a sense of patient observation; the subject never looks at camera.",
    voice: "Hushed, authoritative, gently amused narration in the third person; no dialogue.",
    sound: "Soft orchestral swells, ambient wind and city sound, a moment of silence before the reveal.",
    local: "The habitat is real: a Nairobi estate at dawn, a Kitengela plain with a highway, a market at rush hour; the narrator may speak Kenyan English or Kiswahili.",
    recipe: "shot like a nature documentary with a hushed narrator observing the customer in their habitat, long lenses and golden light",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "food-travel",
    label: "Food and travel host",
    group: "Reality and documentary",
    summary: "A curious host walks us somewhere real and tastes, tries and talks.",
    inspiredBy: "first-person food and travel television in the spirit of Anthony Bourdain",
    structure: "The host arrives somewhere specific and tells us why it matters, meets the owner, tries the product on camera, an honest reaction, a reflection about the place and its people, where to find it.",
    craft: "Handheld documentary camera that follows the host, close-ups of hands and food or craft, natural light, a mix of walking shots and seated chats.",
    voice: "First-person, curious, wry, respectful; the owner gets real lines; no script-sounding praise.",
    sound: "Location sound first; a laid-back guitar or rumba under the reflection.",
    local: "Nyama choma at a roadside joint, a Swahili kitchen in Old Town Mombasa, a tea farm in Kericho, a fish market in Kisumu; the owner's name and story told.",
    recipe: "a curious food-and-travel host visiting a real place and trying the product, handheld documentary camera, honest reactions",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "kitchen-pressure",
    label: "Pressure cooker",
    group: "Reality and documentary",
    summary: "High stakes, a countdown and a demanding judge; the product delivers.",
    inspiredBy: "competitive kitchen and workshop reality television",
    structure: "A challenge is announced with a time limit, chaos and sweat, a judge or customer hovering, the product turns the tide, the clock stops, the verdict and the relief.",
    craft: "Fast handheld, over-the-shoulder shots, a visible timer, steam and sparks, hard overhead light, quick reaction cuts.",
    voice: "A demanding judge with short verdicts; the contestant talking to camera between beats; a tense host.",
    sound: "Ticking percussion, a stinger on the verdict, applause or a kitchen bell.",
    local: "A hotel kitchen in Westlands, a jua kali workshop, a salon on a Saturday, a tailor before a wedding; Kiswahili and English under pressure.",
    recipe: "a pressure-cooker reality challenge with a countdown and a demanding judge, fast handheld camera, the product delivers",
    media: ["VIDEO"],
  }),
  s({
    key: "makeover",
    label: "Before and after",
    group: "Reality and documentary",
    summary: "The reveal: how it was, the transformation, and the reaction.",
    inspiredBy: "makeover and renovation reveal television",
    structure: "The before shown honestly, the owner's wish, a montage of the work with the product central, the dramatic reveal with the reaction, a side-by-side before and after with the brand.",
    craft: "Matched before/after framings from the same spot, a slow push on the reveal, a swipe or split-screen comparison, clean bright light on the after.",
    voice: "A warm presenter, the owner's genuine reaction, one line summing up the change.",
    sound: "Light build during the montage, a swell and a gasp on the reveal.",
    local: "A duka repainted, a salon upgraded, a home in Ruaka, a matatu re-done, a farm after a new system; real Kenyan reactions (“Wueh!”).",
    recipe: "a before-and-after reveal story with matched framings and a dramatic reveal reaction",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "pitch",
    label: "The pitch",
    group: "Reality and documentary",
    summary: "A founder pitches the product to sharp judges and wins them over.",
    inspiredBy: "business-pitch reality shows",
    structure: "The founder walks in and states the problem in one line, the judges doubt, a live demo of the product, a killer fact (only from the data given), the judges lean in, a handshake and the brand.",
    craft: "A clean stage set with a spotlight, two-shots of judges reacting, a confident centred framing for the founder, product close-up on the demo.",
    voice: "Crisp, confident pitch; sceptical judges with short questions; one memorable closing line.",
    sound: "A tense underscore that resolves into triumphant brass on the deal.",
    local: "Kenyan founders and judges, a Nairobi studio set, references to real customer realities (chama savings, M-Pesa, matatu routes) without invented numbers.",
    recipe: "a confident founder's pitch to sceptical judges with a live demo and a winning handshake",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "day-in-life",
    label: "Day in the life",
    group: "Reality and documentary",
    summary: "Phone-shot vlog energy: a real day where the product just fits in.",
    inspiredBy: "creator vlogs and user-generated content",
    structure: "“Come with me” opening to camera, time-stamped moments through the day, the product used naturally at one of them, a candid opinion, a sign-off with the brand.",
    craft: "Selfie-camera and phone framing, imperfect natural light, jump cuts, on-screen time stamps and captions, authentic clutter.",
    voice: "Talking to the phone like a friend, unscripted-sounding, honest, in Kiswahili-English.",
    sound: "Trending-style upbeat track low in the mix; real room sound.",
    local: "A Nairobi morning commute, a campus day, a salon day, a mum's errands in Thika; M-Pesa buzzes, matatu rides, chai breaks.",
    recipe: "a phone-shot day-in-the-life vlog where the product fits naturally, jump cuts and on-screen time stamps",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "vox-pop",
    label: "Street interviews",
    group: "Reality and documentary",
    summary: "Real people on the street answer one question; the product is the answer.",
    inspiredBy: "man-on-the-street interview segments",
    structure: "A presenter asks one question to passers-by, a montage of short, funny, honest answers, one person who has found the product, their answer wins, the presenter closes with the brand.",
    craft: "Handheld with a microphone in frame, quick cuts between faces, lower-third names and places, bright daylight on a busy street.",
    voice: "Natural, overlapping, funny; a mix of Kiswahili, Sheng and English; the presenter is quick.",
    sound: "Street ambience; a light playful loop under the montage.",
    local: "Tom Mboya Street, a university gate, Kisumu's Oginga Odinga Street, a Mombasa ferry queue; names and estates on the lower thirds.",
    recipe: "street-interview style with a presenter asking passers-by one question, quick honest answers, the product as the winning answer",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "testimonial",
    label: "Customer story",
    group: "Reality and documentary",
    summary: "One customer tells, in their words, what changed.",
    inspiredBy: "documentary case studies and testimonial films",
    structure: "The customer introduces themselves and their business, the problem in their own words, how they found the product, a specific change they noticed (no invented numbers), what it means for their family or team, their recommendation.",
    craft: "A seated interview with soft key light and a shallow background, b-roll of their real work, close-ups of hands at work, a warm natural grade.",
    voice: "First person, unhurried, specific, sincere; the interviewer is never heard.",
    sound: "Quiet acoustic underscore; room tone kept.",
    local: "A real-feeling Kenyan business: a hardware shop in Nakuru, a bakery in Eldoret, a boutique in Nairobi; Kiswahili or English as they would speak it.",
    recipe: "a sincere customer-story testimonial with a seated interview, b-roll of real work, soft key light",
    media: ["VIDEO", "IMAGE"],
  }),

  // ── Advertising classics ────────────────────────────────────────────
  s({
    key: "problem-solution",
    label: "Problem, then solution",
    group: "Advertising classics",
    summary: "The classic: the pain, the product, the relief, the call to action.",
    inspiredBy: "the classic demonstration commercial",
    structure: "Show the problem vividly in the first three seconds, name it in one line, introduce the product as the answer with a clear demo, show the relief, end on a crisp call to action.",
    craft: "Clear, bright, uncluttered frames; the product large and sharp; a visible before/after; on-screen text for the key benefit.",
    voice: "Friendly, plain, direct; one benefit, not five; the call to action spoken and shown.",
    sound: "Upbeat, clean, with a light sting on the solution.",
    local: "The problem is a small, real local one (a queue, a long distance, a busy day) in a bright, real Kenyan setting, told lightly; the relief is joyful.",
    recipe: "a clear problem-then-solution commercial, the pain shown first, a clean product demo, a crisp call to action",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "grit",
    label: "Grit and glory",
    group: "Advertising classics",
    summary: "Sweat, drums and a montage of effort; the product is for people who try.",
    inspiredBy: "the motivational sports and hustle commercials of the big athletic brands",
    structure: "Dawn and discipline, a montage of effort across different people, a voice that honours the struggle, the product as the companion of the determined, a final line that is a challenge to the viewer.",
    craft: "Low-angle hero shots, slow motion on effort, golden sunrise light and glowing silhouettes, rich warm colour with the brand accent, sweat and dust catching the sun.",
    voice: "A deep, measured voice-over; second person (“You…”); short lines; no jokes.",
    sound: "Building drums and a choir swell; heartbeat; silence then the final hit.",
    local: "Runners on the Iten escarpment at sunrise, a boda rider on a green highland road, a tailor in a bright colourful workshop, students in a sunlit modern classroom; Kenyan drive and pride, never poverty clichés.",
    recipe: "a grit-and-glory montage with low-angle hero shots and slow motion, a measured second-person voice-over, building drums",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "minimal",
    label: "Minimal reveal",
    group: "Advertising classics",
    summary: "Silence, white space and one beautiful object; then the name.",
    inspiredBy: "the pared-back product films of premium technology brands",
    structure: "Black or white, a single detail, slow rotation or unfolding, three words on screen, the whole product, the name and one line.",
    craft: "A seamless backdrop, soft gradient light, macro details, slow deliberate motion, generous empty space, exact typography.",
    voice: "Almost none; three to six words on screen, perhaps one spoken line.",
    sound: "A single pure tone or a soft beat that starts late; crisp material sounds.",
    local: "Keep it minimal; a subtle local note only in the one spoken line or a Kiswahili word on screen.",
    recipe: "a minimal premium reveal, one object on a seamless backdrop, slow rotation, three words on screen, generous empty space",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "skit",
    label: "Comedy skit",
    group: "Advertising classics",
    summary: "A short Kenyan skit with a setup, a misunderstanding and a punchline.",
    inspiredBy: "Kenyan online skit comedy and classic sketch advertising",
    structure: "A quick setup with two characters, a misunderstanding or exaggeration about the problem, escalating reactions, the product resolves it with a punchline, a tag line delivered deadpan.",
    craft: "Simple two-shot staging, reaction close-ups, a comic zoom, bright flat light, on-screen text for the punchline.",
    voice: "Sheng and Kiswahili-English banter, exaggerated characters (the strict landlord, the know-it-all neighbour, the tough mum), timing over wordiness.",
    sound: "A comedic sting, record scratch, laughter kept subtle; no laugh track.",
    local: "An estate corridor, a plot's water tank, a matatu back seat, a chama meeting; characters with Kenyan names and habits.",
    recipe: "a short Kenyan comedy skit with a setup, a misunderstanding and a punchline that the product resolves",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "countdown",
    label: "Offer countdown",
    group: "Advertising classics",
    summary: "Urgency: a bold offer, a clock, a clear way to act now.",
    inspiredBy: "retail and promotional spots",
    structure: "The offer stated in the first second (only if the data gives it), what it includes, a visible countdown or deadline, how to buy in one step, the deadline repeated.",
    craft: "Bold brand colours, large clean text, product shots on rotation, a flashing but legible timer, high energy pacing.",
    voice: "Energetic announcer; short imperative lines; the call to action twice.",
    sound: "Fast upbeat track, whooshes on text, a bell on the deadline.",
    local: "Till or Paybill numbers and prices shown exactly as given, M-Pesa as the way to pay, Kenyan holidays and paydays as the hook.",
    recipe: "an offer countdown with bold brand colours, large legible text, a visible deadline and a one-step way to buy",
    media: ["VIDEO", "IMAGE"],
  }),
  s({
    key: "cinemagraph",
    label: "Living still",
    group: "Advertising classics",
    summary: "A beautiful still where one thing moves; calm, premium, hypnotic.",
    inspiredBy: "cinemagraphs and slow luxury advertising",
    structure: "A composed scene holds, one element moves (steam, fabric, light, a hand), the product sits in the frame as the hero, a single line fades in at the end.",
    craft: "Locked-off camera, one motion only, rich colour, long exposure feel, dust or steam in light; perfect for 4 to 6 second clips and stills.",
    voice: "None or one whispered line.",
    sound: "Ambient hum and one sound tied to the motion.",
    local: "A Swahili doorway in Lamu, chai steam at a kibanda, a kanga moving in the wind, Nairobi skyline lights blinking.",
    recipe: "a living-still cinemagraph where one element moves in a composed premium frame, locked-off camera",
    media: ["VIDEO", "IMAGE"],
  }),
];

export type StoryKey = (typeof STORY_STYLES)[number]["key"];
export const STORY_KEYS = STORY_STYLES.map((x) => x.key) as [string, ...string[]];

export function storyStyle(key: string | null | undefined): StoryStyle | undefined {
  return key ? STORY_STYLES.find((x) => x.key === key) : undefined;
}

/** The styles that suit a kind of result, in menu order. */
export function storyStylesFor(media: "IMAGE" | "VIDEO"): StoryStyle[] {
  return STORY_STYLES.filter((x) => x.media.includes(media));
}

/** The style a scheduled run uses: Autopilot walks the list so a feed never repeats one look. */
export function storyForRotation(n: number, media: "IMAGE" | "VIDEO"): StoryStyle {
  const list = storyStylesFor(media);
  return list[((n % list.length) + list.length) % list.length]!;
}

/** Short phrase for the composed prompt (used when the director does not run). */
export function storyRecipe(key: string | null | undefined): string | null {
  return storyStyle(key)?.recipe ?? null;
}

/** The director's instructions for a chosen style, as lines of the system prompt. */
export function storyDirectorLines(style: StoryStyle, media: "IMAGE" | "VIDEO"): string[] {
  const head = `STORY STYLE: "${style.label}" (${style.group}; in the spirit of ${style.inspiredBy}). Tell the story this way; borrow the craft, never a real film, show, song or person.`;
  if (media === "IMAGE") {
    return [
      head,
      `- The picture implies the story's key moment: ${style.structure} Pick the single frame that tells the most (the turn, the reveal or the reaction) and build it so a viewer can guess what happened before and what comes next.`,
      `- Craft: ${style.craft}`,
      `- Local detail: ${style.local}`,
      style.voice ? `- If words appear in the picture, their tone: ${style.voice}` : "",
    ].filter(Boolean);
  }
  return [
    head,
    `- Structure: ${style.structure}`,
    `- Craft: ${style.craft}`,
    `- Voice: ${style.voice}`,
    `- Sound: ${style.sound}`,
    `- Local detail: ${style.local}`,
  ];
}

/** A compact menu the director reads when no style was chosen, so it can pick one that fits and vary it. */
export function storyMenu(media: "IMAGE" | "VIDEO"): string {
  return storyStylesFor(media)
    .map((x) => `${x.key}: ${x.label}, ${x.summary.replace(/\.$/, "")}`)
    .join("\n");
}

/**
 * The craft of a story that holds attention, whatever the style. Written for a
 * model that will make a 5 to 30 second ad or a single ad picture.
 */
export const STORYTELLING_RULES: readonly string[] = [
  "STORYTELLING",
  "- Hook first: the first two seconds (or the first thing the eye lands on in a picture) must raise a question, show a want or a delight, or surprise. A problem only when the idea names one, told lightly, never hardship or lack. Never open on a logo or an empty establishing shot.",
  "- One story, one turn: a named person with one clear want, one obstacle, one turn where the product changes things, and one feeling at the end. Not a list of features.",
  "- Specific beats generic: real places, real times of day, real objects and gestures (a phone buzzing with an M-Pesa message, chai steam, a matatu door sliding shut). Name the person (Wanjiru, Otieno, Amina, Baraka, Chebet, Kipchoge, Fatma, Njoroge) and the place.",
  "- Show, do not announce: let the camera, the faces and the sound carry the benefit; spoken lines are short and human, never a brochure.",
  "- End with a landing: a clear final image of the product or brand and one line that could be quoted, then the call to action if one was given.",
  "- Vary the telling: do not reuse the structure, setting, opening or line of the latest requests in this project; a feed should feel like different stories by the same brand.",
];
