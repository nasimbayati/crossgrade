# slugify

Turns any title into a URL slug: lowercase, `a-z0-9` and single dashes.

```js
import { slugify } from './slugify.js';

slugify('Hello World');                          // 'hello-world'
slugify('Straße Café smør');                     // 'strasse-cafe-smor'
slugify('alpha beta gamma', { maxLength: 11 });  // 'alpha-beta' (never cuts inside a word)
slugify(null);                                   // ''
```

Options:

- `maxLength` (default `60`): maximum slug length. The slug is cut at the last dash that fits; a
  single word longer than the limit is cut hard. `0` returns `''`. Negative or non-numeric values
  use the default.

Accented Latin letters are transliterated (é→e, ü→u, ß→ss, ø→o, æ→ae, œ→oe, ł→l, đ→d, þ→th).
Letters from other scripts (Cyrillic, CJK…) are dropped. Non-string input never throws: numbers, booleans and bigints
are converted to text (`true` → `'true'`, `1n` → `'1'`); anything else (objects, arrays, symbols, functions) returns `''`.

Run the tests: `npm test` (uses `node --test`).
