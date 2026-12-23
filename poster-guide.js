// Design details that upgrade the poster planner's 3,690 ideas for the
// Instagram square layout. Each planner row gives the occasion, headline,
// scene and "art style; layout". This file adds, for every row:
//   composition  - the old 4:5 layout turned into one that fits the square
//                  (ADMISSION OPEN and the year top left, logo top right)
//   rendering    - how to draw the art style as a polished vector poster
//   palette      - colours that suit the day and keep the text readable
//   decorations  - details that make the occasion recognisable
//   mood         - the feeling and lighting
//   secondText   - what the smaller text under the heading should be
//                  (a quote on festival days, the tip on tip days, the riddle
//                  on puzzle days and so on)
// and, from the poster's date, the month's marketing (MARKETING below): the
// admission tag and year at the top and the marketing line in the footer.
// A value typed in the planner's own columns of the same name wins over these.
// Plain data: edit freely; scripts/export-upgraded-planner shows the result
// for every row.

// The square canvas: y 60-300 holds ADMISSION OPEN, the year and the logo, so
// every composition below uses the space from y = 320 down to the footer.
const COMPOSITION = {
  "subject low in the frame, headline in the calm space above":
    "main subject in the lower half (y 640-960); heading in a calm, uncluttered band between y 340 and 600",
  "figures across the lower half, headline large in the sky":
    "a wide scene with the figures across the bottom (y 680-960); heading large in open sky between y 340 and 600",
  "empty centre reserved for the headline":
    "illustrated elements framing the edges and corners; heading centred in a clear space around y 480-680",
  "giant shape in the centre, headline below it":
    "one big, bold shape or object as the centrepiece (about y 330-700); heading below it (y 720-900)",
  "window on the right side, headline in a tall column on the left":
    "the scene inside a large rounded window on the right half (x 560-1000, y 330-930); heading and second text stacked on the left (x 60-520)",
  "headline filling two thirds of the poster, very little else":
    "typography-led: the heading is the main artwork, very large across the middle (y 340-800), with only small decorations around it",
  "three equal panels stacked under a headline strip":
    "heading first (y 340-470), then three small comic panels side by side in one row (y 500-880) showing the idea step by step",
  "model world at the bottom, plain wall above for the headline":
    "a small model world along the bottom (y 640-960); heading on the plain wall above it (y 340-600)",
  "drawing slightly tilted in the middle, headline above it":
    "heading at y 340-480; a hand-made drawing on a slightly tilted sheet in the middle and lower part (y 500-940)",
  "headline in the upper third, scene filling the lower part":
    "heading just below the admission lines (y 340-500); the scene fills the lower half",
  "scene in the centre, headline in a solid band below it":
    "the scene in the middle (y 330-760); heading below it on a softly coloured band (y 780-930)",
  "headline on the left, subject on the right with open space":
    "heading and second text on the left (x 60-520); subject on the right (x 560-1010) with breathing space",
  "wide scene across the poster, headline over a calm area of sky or wall":
    "a wide scene across the middle and bottom; heading over a calm area of sky or wall (y 340-560)",
  "scene inside a large circle, headline underneath":
    "the scene inside a large circle (about centre 540,560, radius 230); heading underneath (y 820-930)",
  "low horizon, large empty sky for the headline":
    "a low horizon (about y 800); heading in the large sky above it (y 360-640)",
  "subject at the centre bottom, headline above in simple type":
    "subject at the centre bottom (y 620-960); heading above it in simple, elegant type (y 360-560)",
  "headline centred inside the border with generous space":
    "a fine decorative border inside the safe margins; heading centred with generous space (y 420-760)",
};
const DEFAULT_COMPOSITION = "the scene in the middle and lower part (y 330-960); heading where the background is calm";

// How to draw each art style with vector shapes. First match wins.
const RENDERING = [
  [/photorealistic|photograph|realistic still life|macro/i, "make it look almost photographic with vectors: layered gradients, soft shadows, rim light and highlights, subtle depth of field (blur the background shapes slightly)"],
  [/3d|clay|toy-block|diorama/i, "soft 3D look: rounded shapes, gradient shading, highlights on top edges, soft contact shadows on the ground"],
  [/watercolou?r|ink wash|gouache/i, "soft painted look: gentle gradient washes, slightly transparent layers, organic edges"],
  [/oil-painting|painterly|tonal painting/i, "rich painted look: deep layered gradients, warm highlights, soft glow"],
  [/paper-cut|paper-craft|embossed paper|cut-out collage|felt|fabric/i, "layered paper look: flat layers stacked with soft drop shadows between them, slightly irregular edges"],
  [/chalk/i, "chalkboard look: dark green board background, chalky light lines with a little texture"],
  [/crayon|pencil|finger-painting|storyboard|charcoal/i, "hand-made children's art look: playful textured strokes and bright marks on paper, still neat and readable"],
  [/comic|halftone/i, "comic look: bold outlines, flat bright colours, small dot patterns for shading"],
  [/stained-glass/i, "stained-glass look: bold dark outlines around bright jewel-coloured pieces with a soft glow behind"],
  [/warli/i, "Warli-inspired look: simple stick-figure motifs and circles in white over an earthy or modern colour field"],
  [/folk-art|miniature-painting|traditional Indian patterns/i, "Indian folk-art look: ornate borders and motifs (paisley, florals, mandalas) in rich colours"],
  [/silhouette|stencil|double-exposure/i, "bold graphic look: strong silhouettes in one or two colours over a bright gradient, with one detailed focal area"],
  [/isometric/i, "clean isometric illustration with crisp edges and soft shading"],
  [/hand-lettering|3d letters/i, "typography-led: big decorative lettering with depth (shadow layers) and small supporting illustrations"],
  [/pastel|mist/i, "soft pastel look: misty layered gradients, gentle morning light, light haze between near and far shapes"],
  [/line art|minimal|flat vector|gradient illustration/i, "clean modern vector look: bold simple shapes, smooth gradients, plenty of space"],
  [/retro|screen-print/i, "retro print look: limited warm colours, slight offset, fine grain made with a pattern"],
];
const DEFAULT_RENDERING = "polished vector illustration with smooth gradients, light and shadow";

// Per category: colours, decorations, mood and what the second text is.
const QUOTE = "a short, meaningful, emotionally engaging quote about the day for parents of young children (8 to 16 words, original, not attributed to anyone)";
const CATEGORY = {
  "Special day": { palette: "bright colours that suit the day, with one strong accent colour", decorations: "small symbols of the day scattered tastefully", mood: "cheerful, warm and meaningful", secondText: QUOTE },
  Festival: { palette: "rich festive colours (warm gold, deep reds, bright accents)", decorations: "the festival's traditional decorations", mood: "joyful, glowing festive light", secondText: QUOTE },
  "National / Maharashtra day": { palette: "dignified colours; saffron, white, green and navy on national days", decorations: "respectful symbols of the day", mood: "proud, respectful and inspiring", secondText: QUOTE },
  Admission: { palette: "the school's navy blue and golden yellow with bright, happy accents", decorations: "school bags, books, crayons, balloons, stars", mood: "welcoming, bright and trustworthy", secondText: "one short, persuasive line for parents about why their child will love the school (8 to 14 words)" },
  "Parenting tip": { palette: "soft, calm colours (teal, peach, cream) with one bright accent", decorations: "simple home and family details", mood: "warm, supportive and practical", secondText: "the parenting tip itself, as one clear and practical sentence (10 to 18 words)" },
  "Activity and talent": { palette: "bright primary colours", decorations: "craft materials, paint splashes, stars", mood: "playful, creative and energetic", secondText: "one short line telling parents how to try the activity at home (10 to 16 words)" },
  "Monday motivation": { palette: "fresh morning colours (sunrise yellow, sky blue, leaf green)", decorations: "sun rays, small stars, sparkles", mood: "uplifting and energetic", secondText: "a short motivational quote for children and parents to start the week (8 to 14 words, original)" },
  "Fun fact / puzzle": { palette: "bright, playful colours with high contrast", decorations: "question marks, light bulbs, magnifying glass, sparkles", mood: "curious and fun", secondText: "the fun fact or the riddle itself in one or two short lines; for a riddle end with \"What am I?\" and do not reveal the answer" },
  "Family Sunday": { palette: "warm, cosy colours (sunset orange, soft pink, cream)", decorations: "hearts, small home details, leaves", mood: "cosy, loving and relaxed", secondText: "a short, warm family quote or a simple family activity idea (8 to 16 words)" },
  "Health and safety": { palette: "clean fresh colours (mint green, sky blue, white) with a red or orange accent for safety", decorations: "simple safety and health icons", mood: "caring, reassuring and clear", secondText: "the health or safety tip as one clear, friendly sentence (10 to 16 words)" },
  "Our classroom": { palette: "the school's navy blue and golden yellow with bright classroom colours", decorations: "alphabet blocks, crayons, books, artwork on a wall", mood: "lively, happy and real", secondText: "one short line about what the children learn or enjoy in class (8 to 14 words)" },
  "School theme": { palette: "the school's navy blue and golden yellow with bright accents", decorations: "school bags, books, stars, ribbons of colour", mood: "proud, positive and welcoming", secondText: "one short, warm line for parents about the theme (8 to 14 words)" },
};

// Occasion details: what makes each day recognisable. First match wins.
const OCCASION = [
  [/new year'?s eve|new year/i, { decorations: "fireworks, confetti, balloons, a glowing clock or calendar", palette: "midnight blue with gold and bright confetti colours" }],
  [/makar sankranti/i, { decorations: "colourful kites and strings in a clear sky, tilgul sweets, sugarcane", palette: "sky blue with bright kite colours" }],
  [/republic day|independence day|august kranti|national unity|constitution day/i, { decorations: "the Indian tricolour flag drawn accurately (saffron, white, green, navy Ashoka Chakra with 24 spokes), tricolour ribbons, balloons", palette: "saffron, white, green and navy" }],
  [/martyrs|mahaparinirvan|good friday|muharram|kargil|armed forces flag/i, { decorations: "a few simple, respectful symbols (candles, flowers, soft light)", palette: "muted, dignified tones", mood: "calm, respectful and dignified; no confetti, balloons or party elements" }],
  [/shivaji|rajmata jijau|maharashtra day/i, { decorations: "a fort on a hill, saffron flags, Maharashtrian motifs", palette: "saffron, deep red and gold" }],
  [/savitribai|jyotiba phule|ambedkar|shahu maharaj|tilak|netaji|gandhi|kalam|national youth|national education/i, { decorations: "books, a lamp of learning, respectful portrait-free symbols of the person's message (no realistic portrait)", palette: "warm, dignified colours" }],
  [/vasant panchami/i, { decorations: "yellow flowers, a veena, books, mustard fields", palette: "bright yellow with soft green" }],
  [/maha shivratri/i, { decorations: "a glowing Shiva lingam with bel leaves, a crescent moon, diyas (respectfully, simple)", palette: "deep blue night with warm gold light" }],
  [/eid|ramzan|bakrid/i, { decorations: "a crescent moon and star, lanterns, mosque silhouettes, sweets", palette: "emerald green, deep teal and gold" }],
  [/holika|holi|dhulivandan/i, { decorations: "bursts of coloured powder (gulal), water balloons, pichkaris", palette: "pink, yellow, green, blue and purple powder colours" }],
  [/gudi padwa/i, { decorations: "a gudi with silk cloth, neem leaves and a kalash, rangoli, mango leaves toran", palette: "saffron, yellow and green" }],
  [/ram navami|hanuman/i, { decorations: "saffron flags, a bow and arrow or gada as simple symbols, marigolds, diyas", palette: "saffron, gold and deep red" }],
  [/mahavir|buddha/i, { decorations: "a lotus, a peaceful glow, a bodhi leaf or simple Jain symbol, soft light", palette: "white, soft gold and lotus pink", mood: "peaceful and serene" }],
  [/guru nanak/i, { decorations: "a glowing lamp, the golden temple silhouette softly in the distance, flowers", palette: "saffron, gold and deep blue", mood: "peaceful and devotional" }],
  [/christmas/i, { decorations: "a decorated tree with a star, gifts, fairy lights, snowflakes, a snowman", palette: "deep blue or green with red and gold" }],
  [/diwali|dhanteras|narak chaturdashi|padwa|bhau beej/i, { decorations: "glowing diyas, rangoli, lanterns (akash kandil), marigold torans, fairy lights", palette: "deep purple or maroon night with glowing gold and orange" }],
  [/ganesh|anant chaturdashi/i, { decorations: "a friendly Ganesha (simple and respectful), modaks, marigolds, decorated pandal", palette: "saffron, red and gold" }],
  [/navratri|dussehra/i, { decorations: "dandiya sticks, garba patterns, a glowing lamp (garbo), marigolds", palette: "the bright colours of Navratri (red, orange, yellow, green, pink)" }],
  [/kojagiri/i, { decorations: "a big full moon, a bowl of masala milk, soft moonlight", palette: "deep blue night with silver and cream" }],
  [/raksha bandhan/i, { decorations: "a decorated rakhi, a thali with a diya and sweets", palette: "pink, orange and gold" }],
  [/janmashtami|dahi handi/i, { decorations: "a dahi handi pot hanging high, a flute and peacock feather, butter pot", palette: "peacock blue, green and gold" }],
  [/ashadhi|guru purnima/i, { decorations: "a lamp, tulsi, a palkhi procession or a respectful guru-and-child scene", palette: "saffron and soft gold", mood: "devotional and grateful" }],
  [/nag panchami|bail pola|kisan|farmers/i, { decorations: "green fields, decorated bullocks or village details, flowers", palette: "fresh green, earthy brown and gold" }],
  [/teachers'? day/i, { decorations: "an apple, books, a blackboard, a flower from a child", palette: "warm gold, navy and soft red" }],
  [/children'?s day|world children/i, { decorations: "balloons, toys, kites, colourful confetti", palette: "rainbow colours" }],
  [/mother'?s day|father'?s day|global day of parents/i, { decorations: "hearts, flowers, a warm family hug", palette: "soft pink, peach and warm gold" }],
  [/women'?s day|girl child/i, { decorations: "flowers, stars, a proud girl reaching high", palette: "purple, pink and gold" }],
  [/earth|environment|nature|biodiversity|biological|soil|ozone|oceans|tiger|sparrow|animal|energy/i, { decorations: "the day's nature symbols (globe, leaves, animals, waves, sun)", palette: "fresh greens and blues" }],
  [/science|mathematics|pi day|engineers|space|moon day|air force|navy/i, { decorations: "the day's symbols (numbers, atoms, planets, rockets, ships or planes) in a playful way", palette: "deep blue with bright accent colours" }],
  [/book|literacy|braille|language|hindi diwas|marathi bhasha|radio|theatre|dance|photography|museum|heritage|handloom|tourism/i, { decorations: "the day's symbols (books, letters, a microphone, a stage, a camera, crafts)", palette: "bright, creative colours" }],
  [/yoga|sports|bicycle|laughter|kindness|peace|friendship|mental health|human rights|united nations|disabilities|doctors|food|pulses/i, { decorations: "the day's symbols in a friendly way", palette: "bright, positive colours" }],
];

// The marketing plan, month by month (sessions start in April). Every poster
// carries the month's admission tag and year at the top, and the marketing
// line just above the footer, whatever the day's event is.
//   tag      - first line on the poster
//   year     - "this" = the session that starts (Jan-Mar) or started (Apr-Nov)
//              in this year's April: 2027-28 all through 2027 to November;
//              "next" = next April's session (December 2027: 2028-29)
//   hero     - true: the tag is as big as the brief asks; false: a little
//              smaller, so the day's event leads (the tag is still clearly there)
//   line     - the marketing line above the footer, and in the post text
//   focus    - the selling point the poster should quietly support
const MARKETING = {
  "01": { tag: "ADMISSION OPEN", year: "this", hero: true, line: "Admissions for the April session · Visit with your child", focus: "parents choosing their child's first school; invite them to visit and see the school" },
  "02": { tag: "ADMISSION OPEN", year: "this", hero: true, line: "Admissions for the April session · Talk to our parents", focus: "trust: happy children, caring teachers and parents who recommend the school" },
  "03": { tag: "ADMISSION OPEN", year: "this", hero: true, line: "Last seats for the April session · Book a visit today", focus: "urgency: the new session is close and the last seats are filling" },
  "04": { tag: "ADMISSION OPEN", year: "this", hero: false, line: "New session has begun · Seats available", focus: "a warm welcome; it is not too late to join the new session" },
  "05": { tag: "ADMISSION OPEN", year: "this", hero: false, line: "Book a school visit this summer", focus: "families planning ahead during the summer holidays" },
  "06": { tag: "ADMISSION OPEN", year: "this", hero: false, line: "School reopens · Join us this session", focus: "a safe, happy return to school" },
  "07": { tag: "ADMISSION OPEN", year: "this", hero: false, line: "Meet our caring teachers · Visit us", focus: "the school's teachers and joyful teaching methods" },
  "08": { tag: "ADMISSION OPEN", year: "this", hero: false, line: "Visit us with your child", focus: "values and confidence the school builds in children" },
  "09": { tag: "MID-TERM ADMISSION", year: "this", hero: true, line: "Opens in October · Enquire now", focus: "families who moved city or want a happier school this year" },
  "10": { tag: "MID-TERM ADMISSION OPEN", year: "this", hero: true, line: "It is not too late to join this year", focus: "an easy, happy mid-year start; children settle in quickly" },
  "11": { tag: "MID-TERM ADMISSION OPEN", year: "this", hero: true, line: "Limited seats · Easy settling in", focus: "limited mid-term seats and gentle settling in" },
  "12": { tag: "ADMISSION OPEN", year: "next", hero: true, line: "Book early for April · Mid-term seats also open now", focus: "early booking for next April, and the last mid-term seats now" },
};

// The marketing for a poster date: { tag, year: "2027–28", hero, line, focus }.
// Planner columns "Admission tag" and "Marketing line" win. The year always
// comes from the poster's real date, as the planner's rows are reused for
// other years.
function marketingFor(date, idea = {}) {
  const [year, month] = String(date).split("-").map(Number);
  const plan = MARKETING[String(month).padStart(2, "0")] || MARKETING["01"];
  const start = plan.year === "next" ? year + 1 : year;
  const pick = (key, fallback) => (idea[key] && String(idea[key]).trim()) || fallback;
  return {
    tag: pick("admissionTag", plan.tag).toUpperCase(),
    year: `${start}–${String((start + 1) % 100).padStart(2, "0")}`,
    hero: plan.hero,
    line: pick("marketingLine", plan.line),
    focus: plan.focus,
  };
}

function find(rules, text) {
  for (const [pattern, value] of rules) if (pattern.test(text)) return value;
  return null;
}

// The upgraded details for one planner idea. Columns typed in the planner
// (same names) win.
function enrich(idea) {
  const [art, layout] = String(idea.style || "").split(";").map((part) => part.trim());
  const category = CATEGORY[idea.category] || CATEGORY["Special day"];
  const occasion = find(OCCASION, `${idea.occasion} ${idea.small || ""}`) || {};
  const respectful = /calm and dignified/i.test(art || "") || /no confetti/.test(occasion.mood || "");
  const pick = (key, fallback) => (idea[key] && String(idea[key]).trim()) || fallback;
  return {
    art: art || "polished vector illustration",
    composition: pick("composition", COMPOSITION[layout] || DEFAULT_COMPOSITION),
    rendering: pick("rendering", find(RENDERING, art || "") || DEFAULT_RENDERING),
    palette: pick("palette", occasion.palette || category.palette),
    decorations: pick("decorations", occasion.decorations || category.decorations),
    mood: pick("mood", respectful ? "calm, respectful and dignified; soft light; no confetti, balloons or party elements" : occasion.mood || category.mood),
    secondText: pick("secondText", category.secondText),
    respectful,
  };
}

module.exports = { COMPOSITION, RENDERING, CATEGORY, OCCASION, MARKETING, enrich, marketingFor };
