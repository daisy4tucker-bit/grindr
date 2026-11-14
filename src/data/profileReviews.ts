import { Profile, ProfileReview } from '../types';

const SEED_REVIEWS_BY_PROFILE: Record<string, Array<Omit<ProfileReview, 'id' | 'profileId'>>> = {
  'derek-muscular': [
    {
      authorName: 'Brandon M.',
      rating: 5,
      comment:
        'Pictures are 100% accurate and he looks even better in person. Super chill energy, spotless incall, and zero rush.',
      dateFormatted: 'Nov 10',
      createdAt: 1794297600000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Carlos T.',
      rating: 5,
      comment:
        'Great conversationalist and very attentive. Communication before meeting was quick and discreet.',
      dateFormatted: 'Nov 4',
      createdAt: 1793779200000,
      isVerified: true,
      tag: 'Incall',
    },
    {
      authorName: 'J.R.',
      rating: 5,
      comment:
        'Booked a 90-minute evening session—warm, muscular, and genuinely made the whole time feel effortless.',
      dateFormatted: 'Oct 28',
      createdAt: 1793174400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
  ],
  'brock-huge': [
    {
      authorName: 'Devon K.',
      rating: 5,
      comment:
        'Gentle giant energy. Huge frame, super respectful of boundaries, and smelled amazing.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Trevor L.',
      rating: 5,
      comment:
        'Right on time for outcall at my hotel. Easygoing, confident, and unforgettable physique.',
      dateFormatted: 'Nov 2',
      createdAt: 1793606400000,
      isVerified: true,
      tag: 'Outcall',
    },
  ],
  'lucas-simp': [
    {
      authorName: 'Nathan P.',
      rating: 5,
      comment:
        'Sweet, handsome, and really responsive over chat. Had a great time hanging out and grabbing drinks first.',
      dateFormatted: 'Nov 9',
      createdAt: 1794211200000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Eli R.',
      rating: 4,
      comment:
        'Very friendly and genuine guy. Took a little while to coordinate timing, but the meetup itself was awesome.',
      dateFormatted: 'Oct 30',
      createdAt: 1793347200000,
      isVerified: false,
      tag: 'Great Vibes',
    },
  ],
  'jean-paul': [
    {
      authorName: 'Marc D.',
      rating: 5,
      comment:
        'Polished, charming, and effortless chemistry right away. Easily one of the best experiences I have had on here.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Samir K.',
      rating: 5,
      comment:
        'Discreet luxury apartment setup and completely matches his photos. Will definitely see him again next trip.',
      dateFormatted: 'Nov 5',
      createdAt: 1793865600000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  manny: [
    {
      authorName: 'Victor S.',
      rating: 5,
      comment:
        'Super laid-back and attentive. Made me feel comfortable within five minutes of walking in.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Alex G.',
      rating: 5,
      comment:
        'Fast replies, honest photos, and great sense of humor. Highly recommend.',
      dateFormatted: 'Nov 1',
      createdAt: 1793520000000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  nyjah: [
    {
      authorName: 'Keith W.',
      rating: 5,
      comment:
        'Athletic, energetic, and 100% real. Kept the mood fun and relaxed the whole evening.',
      dateFormatted: 'Nov 8',
      createdAt: 1794124800000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Julian C.',
      rating: 5,
      comment:
        'Exactly as described on his profile. Punctual, clean, and very easy to talk to.',
      dateFormatted: 'Oct 29',
      createdAt: 1793260800000,
      isVerified: true,
      tag: 'Outcall',
    },
  ],
  thomas: [
    {
      authorName: 'Andre F.',
      rating: 5,
      comment:
        'Classy and respectful gentleman. Photos are recent and his communication is top-notch.',
      dateFormatted: 'Nov 10',
      createdAt: 1794297600000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Owen B.',
      rating: 4,
      comment:
        'Very handsome and accommodating. Great evening conversation and relaxed pace.',
      dateFormatted: 'Oct 27',
      createdAt: 1793088000000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  shota: [
    {
      authorName: 'Ryan H.',
      rating: 5,
      comment:
        'Adorable smile, super clean studio, and great company. Exceeded every expectation.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Miles T.',
      rating: 5,
      comment:
        'Polite, responsive, and totally matches his album. Would book again without hesitation.',
      dateFormatted: 'Nov 3',
      createdAt: 1793692800000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  mateo: [
    {
      authorName: 'Leo V.',
      rating: 5,
      comment:
        'Warm Latin charm and super attentive. Clear expectations from the first message.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Daniel N.',
      rating: 5,
      comment:
        '10/10 experience. Very fit, respectful, and made sure everything was comfortable.',
      dateFormatted: 'Nov 4',
      createdAt: 1793779200000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  julian: [
    {
      authorName: 'Chris A.',
      rating: 5,
      comment:
        'Smart, handsome, and totally genuine. Time flew by—already planning our next meetup.',
      dateFormatted: 'Nov 9',
      createdAt: 1794211200000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Ben S.',
      rating: 5,
      comment:
        'Photos are real and he is even warmer in person. Discreet and reliable.',
      dateFormatted: 'Oct 31',
      createdAt: 1793433600000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  'valentina-trans': [
    {
      authorName: 'Jordan P.',
      rating: 5,
      comment:
        'Stunning in person—flawless skin, welcoming smile, and an immaculate private place. True 5-star experience.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Marcus D.',
      rating: 5,
      comment:
        'She was prompt, gorgeous, and made me feel completely at ease. 100% real photos.',
      dateFormatted: 'Nov 6',
      createdAt: 1793952000000,
      isVerified: true,
      tag: 'Incall',
    },
    {
      authorName: 'A.K.',
      rating: 5,
      comment:
        'Warm energy and zero attitude. Best company in the city by far.',
      dateFormatted: 'Oct 29',
      createdAt: 1793260800000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  'chloe-trans': [
    {
      authorName: 'Evan R.',
      rating: 5,
      comment:
        'Sweet, feminine, and looks straight off her profile gallery. Communication was seamless.',
      dateFormatted: 'Nov 10',
      createdAt: 1794297600000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Tyler B.',
      rating: 5,
      comment:
        'Relaxed vibe and genuinely fun to spend an hour with. Cannot recommend her enough.',
      dateFormatted: 'Nov 1',
      createdAt: 1793520000000,
      isVerified: true,
      tag: 'Outcall',
    },
  ],
  'sasha-trans': [
    {
      authorName: 'Damian L.',
      rating: 5,
      comment:
        'Drop-dead gorgeous and very considerate. Everything was smooth and discreet from start to finish.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Noah M.',
      rating: 5,
      comment:
        'Her photos do not even do her justice. Engaging personality and unforgettable chemistry.',
      dateFormatted: 'Nov 3',
      createdAt: 1793692800000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  'isabella-trans': [
    {
      authorName: 'Gabriel O.',
      rating: 5,
      comment:
        'Elegance and confidence all around. Private location with easy parking and zero stress.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Sean W.',
      rating: 5,
      comment:
        'Respectful, punctual, and breathtaking. Worth every minute.',
      dateFormatted: 'Nov 5',
      createdAt: 1793865600000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  'maya-trans': [
    {
      authorName: 'Tariq H.',
      rating: 5,
      comment:
        'Playful, affectionate, and 100% genuine. Made my evening feel special.',
      dateFormatted: 'Nov 9',
      createdAt: 1794211200000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'lucas_92',
      rating: 4,
      comment:
        'Very pretty and responsive. Clean incall setup and great conversation.',
      dateFormatted: 'Oct 30',
      createdAt: 1793347200000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  'nikki-trans': [
    {
      authorName: 'Andre J.',
      rating: 5,
      comment:
        'Super sweet and welcoming right at the door. Authentic pics and relaxed pace.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Matt R.',
      rating: 5,
      comment:
        'Great sense of humor and amazing company. Looking forward to booking a longer date next time.',
      dateFormatted: 'Nov 2',
      createdAt: 1793606400000,
      isVerified: true,
      tag: 'Great Vibes',
    },
  ],
  'elena-trans': [
    {
      authorName: 'Julian F.',
      rating: 5,
      comment:
        'Absolute standout—graceful, attentive, and completely verified. Easily my favorite meetup.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
    {
      authorName: 'Derrick Y.',
      rating: 5,
      comment:
        'Prompt replies, immaculate presentation, and unforgettable energy.',
      dateFormatted: 'Nov 4',
      createdAt: 1793779200000,
      isVerified: true,
      tag: 'Outcall',
    },
  ],
  'massage-new-1': [
    {
      authorName: 'Patrick C.',
      rating: 5,
      comment:
        'Incredible deep-tissue work—fixed my lower back tension while keeping the atmosphere calm and sensual.',
      dateFormatted: 'Nov 11',
      createdAt: 1794384000000,
      isVerified: true,
      tag: 'Massage',
    },
    {
      authorName: 'Greg M.',
      rating: 5,
      comment:
        'Heated table, great oils, and skilled hands. Left feeling completely refreshed.',
      dateFormatted: 'Nov 3',
      createdAt: 1793692800000,
      isVerified: true,
      tag: 'Verified Meet',
    },
  ],
  'massage-new-2': [
    {
      authorName: 'Henry Z.',
      rating: 5,
      comment:
        'Strong pressure and great pacing. Very soothing studio music and spotless linens.',
      dateFormatted: 'Nov 10',
      createdAt: 1794297600000,
      isVerified: true,
      tag: 'Massage',
    },
    {
      authorName: 'Cole B.',
      rating: 5,
      comment:
        'Friendly, professional, and attentive from start to finish. Definitely rebooking.',
      dateFormatted: 'Nov 1',
      createdAt: 1793520000000,
      isVerified: true,
      tag: 'Incall',
    },
  ],
  'massage-new-3': [
    {
      authorName: 'Simon W.',
      rating: 5,
      comment:
        'Best sports & relaxation session I have had in months. Really knows muscle anatomy.',
      dateFormatted: 'Nov 12',
      createdAt: 1794470400000,
      isVerified: true,
      tag: 'Massage',
    },
    {
      authorName: 'Eric P.',
      rating: 4,
      comment:
        'Great pressure and relaxed vibe. Easy booking process.',
      dateFormatted: 'Oct 28',
      createdAt: 1793174400000,
      isVerified: true,
      tag: 'Verified Meet',
    },
  ],
};

const FALLBACK_TEMPLATES: Array<Omit<ProfileReview, 'id' | 'profileId'>> = [
  {
    authorName: 'Liam K.',
    rating: 5,
    comment:
      'Verified photos and prompt replies. Smooth, discreet meetup with zero hassle.',
    dateFormatted: 'Nov 10',
    createdAt: 1794297600000,
    isVerified: true,
    tag: 'Verified Meet',
  },
  {
    authorName: 'Jordan V.',
    rating: 5,
    comment:
      'Friendly energy and very respectful. Everything matched what was listed on the profile.',
    dateFormatted: 'Nov 4',
    createdAt: 1793779200000,
    isVerified: true,
    tag: 'Great Vibes',
  },
];

export function getInitialReviewsForProfile(profile: Pick<Profile, 'id'>): ProfileReview[] {
  const raw = SEED_REVIEWS_BY_PROFILE[profile.id] || FALLBACK_TEMPLATES;
  return raw.map((item, idx) => ({
    ...item,
    id: `seed-rev-${profile.id}-${idx + 1}`,
    profileId: profile.id,
  }));
}

export function mergeProfileReviews(
  existing: ProfileReview[] | undefined,
  incoming: ProfileReview[] | undefined
): ProfileReview[] {
  const byId = new Map<string, ProfileReview>();
  for (const r of existing || []) {
    if (r && r.id && r.comment) byId.set(r.id, r);
  }
  for (const r of incoming || []) {
    if (r && r.id && r.comment) {
      const prev = byId.get(r.id);
      byId.set(r.id, prev ? { ...prev, ...r } : r);
    }
  }
  return Array.from(byId.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function computeRatingSummary(reviews: ProfileReview[]): {
  average: number;
  count: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
} {
  const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  if (!reviews || reviews.length === 0) {
    return { average: 5.0, count: 0, breakdown };
  }
  let sum = 0;
  for (const r of reviews) {
    const clamped = Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5))) as 1 | 2 | 3 | 4 | 5;
    breakdown[clamped] += 1;
    sum += clamped;
  }
  const average = Math.round((sum / reviews.length) * 10) / 10;
  return {
    average,
    count: reviews.length,
    breakdown,
  };
}

export function enrichProfileWithReviews(
  profile: Profile,
  extraReviews?: ProfileReview[]
): Profile {
  const seeded = getInitialReviewsForProfile(profile);
  const merged = mergeProfileReviews(seeded, [
    ...(Array.isArray(profile.reviews) ? profile.reviews : []),
    ...(Array.isArray(extraReviews) ? extraReviews : []),
  ]);
  const summary = computeRatingSummary(merged);
  return {
    ...profile,
    reviews: merged,
    rating: summary.average,
    reviewCount: summary.count,
  };
}
