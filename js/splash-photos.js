// Works out which photos play with each topic word in the splash intro.
// Used by js/splash.js in the browser and by tools/build-splash-web.mjs, so both
// always agree. Needs SPLASH_WORDS and SPLASH_WORD_IMAGES (data/splash.js) and
// PROJECTS (data/projects.js).
//
// Every topic gets photos. Where data/splash.js has none for a word yet, up to
// two placeholders are taken from posts carrying that tag (cover photos first,
// then gallery photos), skipping logos. Add the word to SPLASH_WORD_IMAGES to
// choose your own.
function resolveSplashPhotos() {
  const PLACEHOLDERS_PER_WORD = 2;
  const words = SPLASH_WORDS.filter(Boolean);
  const wordImages = Object.assign({}, typeof SPLASH_WORD_IMAGES !== "undefined" ? SPLASH_WORD_IMAGES : {});
  const used = new Set(Object.values(wordImages).flat());
  const isPhoto = (src) => src && /\.(jpe?g|png|webp)$/i.test(src);
  words.forEach((w) => {
    if (wordImages[w] && wordImages[w].length) return;
    if (typeof PROJECTS === "undefined") return;
    const key = w.toLowerCase();
    const picks = [];
    PROJECTS.forEach((p) => {
      if (picks.length >= PLACEHOLDERS_PER_WORD) return;
      if (!(p.categories || []).some((c) => c.toLowerCase() === key)) return;
      const candidates = [];
      if (!p.imageFit) candidates.push(p.image);
      (p.images || []).forEach((src) => candidates.push(src));
      const src = candidates.find((s) => isPhoto(s) && !used.has(s));
      if (src) { picks.push(src); used.add(src); }
    });
    if (picks.length) wordImages[w] = picks;
  });
  return { words, wordImages };
}
