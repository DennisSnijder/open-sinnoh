# Third-party notices

The game (play.opensinnoh.com) bundles the third-party software and fonts below; the website
(opensinnoh.com) bundles only the fonts. Each build ships this file as `third-party-notices.txt`.
Development-only tools (Vite, Vitest, Playwright, TypeScript, ESLint and the rest of `devDependencies`)
are not shipped and are not listed. OpenSinnoh's own code is under the licence in [LICENSE](LICENSE).

No part of any Pokémon game is included: the game data comes from the player's own ROM, imported in
their browser.

## Software under the MIT License

### three.js

three 0.186.1, https://github.com/mrdoob/three.js

Copyright © 2010-2026 three.js authors

### @pkmn/sim (Pokémon Showdown's simulator)

@pkmn/sim 0.10.11, https://github.com/pkmn/ps

Copyright (c) 2011-2026 Guangcong Luo and other contributors http://pokemonshowdown.com/

### @pkmn/streams

@pkmn/streams 1.1.0, https://github.com/pkmn/ps

Copyright (c) 2011-2021 Guangcong Luo and other contributors http://pokemonshowdown.com/

### @pkmn/sets, @pkmn/types

@pkmn/sets 5.2.0, @pkmn/types 4.0.0, https://github.com/pkmn/ps

Copyright (c) the pkmn/ps contributors (MIT per package.json; the packages ship no licence file)

### fflate

fflate 0.8.3, https://github.com/101arrowz/fflate (changed: `patches/fflate@0.8.3.patch`)

Copyright (c) 2026 Arjun Barrett

### ts-chacha20 (a dependency of @pkmn/sim)

ts-chacha20 1.2.0, https://github.com/hscrypt/ts-chacha20

Copyright (c) 2017 Mykola Bubelich

### Sentry JavaScript SDK (the error-report chunk)

@sentry/browser, @sentry/core, @sentry/browser-utils and the packages they pull in, 10.76.0, https://github.com/getsentry/sentry-javascript

Copyright (c) 2019 Functional Software, Inc. dba Sentry

### quickjs-emscripten (the mod code sandbox)

quickjs-emscripten-core 0.32.0, @jitl/quickjs-wasmfile-release-sync 0.32.0 and @jitl/quickjs-ffi-types 0.32.0,
https://github.com/justjake/quickjs-emscripten

Copyright (c) 2019-2024 Jake Teton-Landis

### QuickJS (compiled into quickjs-emscripten's WebAssembly)

QuickJS 2025-09-13, https://bellard.org/quickjs/

Copyright (c) 2017-2021 Fabrice Bellard
Copyright (c) 2017-2021 Charlie Gordon

### Emscripten runtime and musl libc (in quickjs-emscripten's loader and WebAssembly)

Emscripten, https://emscripten.org/ (used under its MIT option), and musl, https://musl.libc.org/

Copyright (c) 2010-2014 Emscripten authors
Copyright © 2005-2020 Rich Felker, et al.

### The MIT License text

Each package above is distributed under these terms, with its copyright line above:

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Fonts under the SIL Open Font License 1.1

Self-hosted from the Fontsource packages (latin subsets, unmodified).

### Pixelify Sans

@fontsource/pixelify-sans 5.3.0

Copyright 2021 The Pixelify Sans Project Authors (https://github.com/eifetx/Pixelify-Sans)

### Silkscreen

@fontsource/silkscreen 5.3.0

Copyright 2001 The Silkscreen Project Authors (https://github.com/googlefonts/silkscreen)

### Figtree

@fontsource/figtree 5.3.0

Copyright 2022 The Figtree Project Authors (https://github.com/erikdkennedy/figtree)

### JetBrains Mono

@fontsource/jetbrains-mono 5.3.0

Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)

### The SIL Open Font License 1.1 text

Each font above is licensed under these terms, with its copyright line above:

```
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```
