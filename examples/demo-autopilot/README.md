# slugify

Turns any title into a URL slug: lowercase `a-z`, `0-9` and single dashes.

## Usage

```js
import { slugify } from './slugify.js';

slugify('Café über Straße smør!');                  // 'cafe-uber-strasse-smor'
slugify('alpha beta gamma', { maxLength: 11 });     // 'alpha-beta'
slugify(null);                                      // ''
```

- Accented Latin letters are transliterated (`é`→`e`, `ü`→`u`, `ß`→`ss`, `ø`→`o`).
- Any run of spaces, underscores, punctuation or symbols becomes one dash; no leading or trailing dash.
- `options.maxLength` (default `60`): the slug is cut to at most this many characters, at a dash
  boundary when one exists (a single word longer than the limit is cut), with no trailing dash.
- Empty, whitespace-only, `null` or `undefined` input returns `''`. Non-string input never throws
  (numbers are converted; other types return `''`).

## Tests

```sh
node --test
```
