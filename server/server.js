'use strict';
// Starts Rabbit Ears, once the part that draws text and pictures has loaded.
require('./lib/canvas').ready.then(() => require('./main')).catch((e) => { console.error(e); process.exit(1); });
