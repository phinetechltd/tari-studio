-- Starter marketing email templates (Platform admin -> Marketing -> Templates). Admins
-- edit or archive them; ones that already exist are left as they are.
-- Facts only: features the Studio has today; the price comes from the live price list
-- through the {{plans_from}} merge field, never a number written here.
INSERT INTO "MarketingTemplate" ("id", "name", "subject", "preheader", "heroImage", "body", "createdAt", "updatedAt") VALUES
(
  'mkt_tpl_intro',
  'Introduce Tari Studio (everyone)',
  '{{company|Your business}}: video ads in minutes, made for Kenya',
  'AI video and image ads in Kiswahili or English, posted to Facebook, Instagram and TikTok.',
  '/showcase/tari-ad-24s.jpg',
  $body$## Hello {{company|there}},

Good video ads used to need a crew, a studio and a week. With **Tari Studio** you describe the ad in a sentence and get a finished video or poster in minutes, with local scenes, local faces and speech in Kiswahili, English as Kenyans speak it, or the mix.

- **AK1 and AK2**: video models tuned for African Kontent, up to 30 seconds with sound
- **Image ads with clear text**: posters and product shots in every social shape
- **Publish and follow up**: post to Facebook, Instagram and TikTok, answer on WhatsApp automatically, and see which ad brought the sale
- **The cost first**: every quote shows the credits before anything is made, and credits never expire

[button: Start free](/signup)

Plans start from {{plans_from|a small monthly fee}}, and you pay by M-Pesa or card.

> This campaign for Tari prepaid meters was made in the Studio.

![A poster made in Tari Studio for Tari prepaid meters](/showcase/tari-poster.jpg)

Questions? Just reply to this email.$body$,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
),
(
  'mkt_tpl_agencies',
  'Marketing, PR and advertising agencies',
  'More client videos for {{company|your agency}}, without more crews',
  'One workspace for every client brand: AI video, posters, publishing and WhatsApp replies.',
  '/showcase/tari-ad-24s.jpg',
  $body$## Hello {{company|there}},

Your clients want fresh video every week. **Tari Studio** helps your team make it in minutes instead of days, in the African look and languages their customers respond to.

- **A brand profile per client**: colours, voice, products and do's and don'ts, so every ad stays on brand
- **AK1 and AK2 video models** tuned for African scenes, people and accents, up to 30 seconds with sound
- **Scripts in seconds**: type /script and the AI director writes timed scenes and lines you can edit
- **Team roles**: designers make, managers approve, and nothing goes out by mistake
- **Done for you**: send a brief and our team delivers the finished ad

[button: Try it free](/signup)

Plans from {{plans_from|a small monthly fee}}; pay by M-Pesa or card. Reply to this email if you would like us to walk your team through it.$body$,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
),
(
  'mkt_tpl_schools',
  'Schools',
  'Admissions videos for {{company|your school}}, in an afternoon',
  'Short videos and posters for open days, admissions and parent updates.',
  NULL,
  $body$## Hello {{company|there}},

Parents choose schools on their phones. A short video of your classrooms, teachers and results, posted on Facebook and shared on WhatsApp, reaches more families than a printed flyer.

With **Tari Studio** you describe what you want and get it in minutes:

- **Admissions and open-day videos** up to 30 seconds, with music and a voice-over in English or Kiswahili
- **Posters with clear text**: fee reminders, term dates, events and results, in every social shape
- **Your own photos**: attach pictures of your school and the Studio builds the ad around them
- **Post and reply**: publish to Facebook and Instagram, and answer parents' WhatsApp questions automatically

[button: Make your first ad free](/signup)

Plans from {{plans_from|a small monthly fee}}, paid by M-Pesa or card.

> Only use pictures of pupils whose parents or guardians agreed.

Questions? Reply to this email.$body$,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
),
(
  'mkt_tpl_tourism',
  'Tourism, safari and hospitality',
  'Show guests the Kenya they will love, in a 30-second video',
  'Video ads and posters for safaris, hotels and travel offers, ready in minutes.',
  NULL,
  $body$## Hello {{company|there}},

Travellers book what they can picture. **Tari Studio** turns a sentence, or your own photos, into scroll-stopping video ads and posters for your tours, rooms and seasonal offers.

- **Video up to 30 seconds with sound**, in English, Kiswahili, French or Mandarin for international guests
- **Your photos, brought to life**: attach pictures of your lodge or vehicles and animate them into a clip
- **Posters for every offer**: rates, packages and dates in clear, correctly spelled text
- **Post everywhere and answer fast**: Facebook, Instagram and TikTok, with WhatsApp replies that never sleep

[button: Start free](/signup)

Plans from {{plans_from|a small monthly fee}}; pay by M-Pesa or card. Reply to this email and we will show you what the Studio can make for {{company|you}}.$body$,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
),
(
  'mkt_tpl_dealers',
  'Car dealers and showrooms',
  'Sell more cars with video that looks like Nairobi',
  'Showroom videos, offer posters and WhatsApp replies for {{company|your dealership}}.',
  NULL,
  $body$## Hello {{company|there}},

Buyers scroll through dozens of listings a day. A short, sharp video of the car, the price and your showroom gets them to stop and message you.

With **Tari Studio**:

- **Car photos into video**: attach your photos and get a clip with motion, music and a voice-over
- **Offer posters with clear prices** in every social shape, with your contacts spelled correctly
- **Post to Facebook, Instagram and TikTok** and see which ad brought each enquiry
- **Answer on WhatsApp instantly**, even after hours

[button: Try it free](/signup)

Plans from {{plans_from|a small monthly fee}}, paid by M-Pesa or card. Questions? Reply to this email.$body$,
  CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;
