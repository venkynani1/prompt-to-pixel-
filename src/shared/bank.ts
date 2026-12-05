// Built-in content: original movie-genre scenes (Round 1) and mashup reels (Round 2).
// Round 1 scenes: AI-generated originals supplied by the organiser (bank-src/), processed by scripts/import-bank.ts.

export interface BankScene { id: string; title: string; genre: string }

export const ROUND1_SCENES: BankScene[] = [
  { id: 'puddle-astronaut', title: 'The Puddle Astronaut', genre: 'Cinematic' },
  { id: 'goldfish-knight', title: 'The Goldfish Knight', genre: 'Surreal' },
  { id: 'red-umbrella-spiral', title: 'Red Umbrella Spiral', genre: 'Architecture' },
  { id: 'piano-ducks', title: 'Ducks on the Keys', genre: 'Studio' },
  { id: 'chai-stall-rain', title: 'Cutting Chai in the Rain', genre: 'City life' },
  { id: 'woodblock-metro', title: 'The Woodblock Metro', genre: 'Ukiyo-e' },
  { id: 'dewdrop-lighthouse', title: 'Lighthouse in a Dewdrop', genre: 'Macro' },
  { id: 'server-island', title: 'Server Island', genre: 'Fantasy diorama' },
  { id: 'rainforest-tiger', title: 'Rainforest Tiger', genre: 'Double exposure' },
  { id: 'impossible-library', title: 'The Impossible Library', genre: 'Surreal' },
  { id: 'blue-candle-still-life', title: 'Blue Candle Still Life', genre: 'Fine art' },
  { id: 'maverick-garage-sign', title: 'Maverick Garage', genre: 'Vintage' },
  { id: 'banana-leaf-breakfast', title: 'Banana Leaf Breakfast', genre: 'Food' },
  { id: 'laundromat-cat', title: 'Laundromat Selfie Cat', genre: 'Retro comedy' },
  { id: 'salt-flat-chess', title: 'Chess on the Salt Flats', genre: 'Aerial' },
];

export const sceneUrl = (id: string, kind: 'full' | 'judge' | 'thumb') =>
  kind === 'full' ? `/bank/${id}.webp` : kind === 'judge' ? `/bank/${id}-judge.jpg` : `/bank/${id}-thumb.webp`;

// Round 2 "Movie Mashup": one pick from each reel → teams design that movie's poster.
export const MASHUP_REELS = {
  genre: [
    'Bollywood musical', 'Zombie horror', 'Space opera', 'Heist thriller', 'Superhero origin story',
    'Wildlife documentary', 'Noir detective mystery', 'Animated fairy tale', 'Kung-fu action', 'Time-travel comedy',
  ],
  hero: [
    'a Chennai auto-rickshaw driver', 'a robot chef', 'a grandmother with a skateboard', 'a street cat',
    'a nervous IT intern', 'a cricket captain', 'a retired astronaut', 'a talking coconut tree',
    'a filter-coffee vendor', 'a giant friendly elephant',
  ],
  setting: [
    'on a Chennai Metro train', 'inside a giant biryani pot', 'at Marina Beach at sunset', 'on Mars',
    'in a floating market in the clouds', 'inside a video game', 'at a monsoon-flooded traffic signal',
    'in an underwater temple', 'on a never-ending escalator', 'in a 1970s cinema hall',
  ],
} as const;

export type ReelKey = keyof typeof MASHUP_REELS;
export const REEL_LABEL: Record<ReelKey, string> = { genre: 'Genre', hero: 'Hero', setting: 'Setting' };
