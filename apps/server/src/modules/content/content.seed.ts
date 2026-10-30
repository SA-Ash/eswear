import type { FaqDoc, LabResultDoc, TipDoc } from "./content.schema";

// Seed content (matches the storefront copy). Lab figures: CSIR-NPL test report
// 25050124/D#6.03a/T-013 (30.06.2025); blocked = 1 − 10^(−dB/10).

export const SEED_TIPS: TipDoc[] = [
  {
    slug: "why-distance-is-the-simplest-shield",
    title: "Why distance is the simplest shield",
    summary:
      "RF intensity drops sharply with every centimetre between you and the transmitter. Here's how to use that during a normal workday.",
    body: [
      "Radio-frequency energy spreads out as it travels, so its intensity falls off quickly with distance. Doubling the gap between your body and the phone cuts the energy reaching you to roughly a quarter.",
      "That's why the habits that matter most are the boring ones: a speaker or earbuds for long calls, the phone on the desk instead of in your pocket while you sit, and the charger on the dresser rather than the nightstand.",
      "Your briefs cover the hours when the phone has to be in your pocket. Distance covers the rest.",
    ],
    category: "at_work",
    readMinutes: 4,
    featured: true,
    order: 0,
    published: true,
  },
  {
    slug: "speaker",
    title: "Speaker or earbuds for long calls",
    summary: "A few centimetres of distance cuts exposure sharply.",
    body: [],
    category: "at_work",
    readMinutes: 1,
    featured: false,
    order: 1,
    published: true,
  },
  {
    slug: "one-bar",
    title: "One bar means more output",
    summary: "Phones transmit harder on weak signal. Wait for better reception for big downloads.",
    body: [],
    category: "on_the_move",
    readMinutes: 1,
    featured: false,
    order: 2,
    published: true,
  },
  {
    slug: "airplane",
    title: "Airplane mode overnight",
    summary: "Or charge the phone away from the nightstand.",
    body: [],
    category: "at_night",
    readMinutes: 1,
    featured: false,
    order: 3,
    published: true,
  },
  {
    slug: "desk",
    title: "Desk, not pocket",
    summary: "When you sit for long stretches, put the phone on the desk.",
    body: [],
    category: "at_work",
    readMinutes: 1,
    featured: false,
    order: 4,
    published: true,
  },
  {
    slug: "radios",
    title: "Turn off unused radios",
    summary: "Disable Bluetooth and Wi-Fi scanning when you are not using them.",
    body: [],
    category: "on_the_move",
    readMinutes: 1,
    featured: false,
    order: 5,
    published: true,
  },
  {
    slug: "router",
    title: "Router out of the bedroom",
    summary: "Place your Wi-Fi router in a hallway or living room.",
    body: [],
    category: "at_night",
    readMinutes: 1,
    featured: false,
    order: 6,
    published: true,
  },
];

export const SEED_FAQS: FaqDoc[] = [
  {
    page: "science",
    order: 1,
    question: "Does it affect my phone signal?",
    answer:
      "No. The shielded panel sits between your phone and your body, not around the phone. Signal to the tower is unaffected.",
  },
  {
    page: "science",
    order: 2,
    question: "Does the shielding wash out?",
    answer:
      "No. The steel fibers are knitted into the mesh, not printed or coated on. Lab tests show shielding retained after 100+ washes. Wash cold and use the mesh wash bag to protect the panel.",
  },
  {
    page: "science",
    order: 3,
    question: "Is the steel layer safe against the skin?",
    answer:
      "The steel layer never touches you — it sits between the modal outer and a modal lining. The fabric is OEKO-TEX® Standard 100 certified.",
  },
  {
    page: "science",
    order: 4,
    question: "Why only the front panel?",
    answer:
      "That's where your phone sits. Shielding the whole garment would make it warmer and stiffer without adding meaningful protection, so the rest stays plain, breathable cotton.",
  },
  {
    page: "general",
    order: 1,
    question: "How much is delivery?",
    answer: "Standard delivery is free on orders over ₹999, ₹79 otherwise. Express is ₹99 in most metros.",
  },
  {
    page: "general",
    order: 2,
    question: "Can I return or exchange a pair?",
    answer:
      "For hygiene reasons we can't take back or exchange underwear once it's delivered. If your order arrives damaged, write to us within 48 hours of delivery with photos and we'll replace it.",
  },
  {
    page: "general",
    order: 3,
    question: "How does the Refill Plan work?",
    answer:
      "Fresh pairs arrive every 2, 3, 4 or 6 months at an extra 15% off. Change sizes or colours, skip, delay or pause any time before a box locks, 3 days before it ships.",
  },
];

/** Questions removed from the storefront; re-seeding deletes them. */
export const RETIRED_FAQS = ["What is the 60-night trial?"];

export const SEED_LAB_RESULTS: LabResultDoc[] = [
  {
    band: "2G/4G",
    frequencyLabel: "900 MHz",
    attenuationDb: -19.5,
    blockedPct: 98.88,
    condition: "new",
    order: 1,
  },
  {
    band: "L-band",
    frequencyLabel: "1200 MHz",
    attenuationDb: -18.7,
    blockedPct: 98.65,
    condition: "new",
    order: 2,
  },
  {
    band: "Wi-Fi",
    frequencyLabel: "2400 MHz",
    attenuationDb: -21.9,
    blockedPct: 99.35,
    condition: "new",
    order: 3,
  },
  {
    band: "5G",
    frequencyLabel: "3300 MHz",
    attenuationDb: -30,
    blockedPct: 99.9,
    condition: "new",
    order: 4,
  },
];
