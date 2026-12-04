Build a small JavaScript module `slugify.js` exporting `slugify(text, options)` that turns any title into a URL slug.

Requirements:
1. Lowercase output; only a-z, 0-9 and single dashes.
2. Accented Latin letters are transliterated (é -> e, ü -> u, ß -> ss, ø -> o).
3. Any run of spaces, underscores, punctuation or symbols becomes ONE dash; no leading or trailing dash.
4. `options.maxLength` (default 60): the slug is cut to at most that length, never in the middle of a word when a dash boundary exists; no trailing dash after cutting.
5. Empty, whitespace-only, null or undefined input returns "" (never throws).
6. Tests with `node --test` covering every requirement above.
7. A short README with usage.
