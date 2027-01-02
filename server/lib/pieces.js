'use strict';
// The list of pieces a viewer's player works from. The pieces are one second long, and the list used to say so. Apple's player takes that as a promise:
// when nothing new is there after one and a half times as long, it gives up. One late piece was enough, and the picture stood still.
// So the list says three. The pieces stay short, and there is time for one to be late.
const SLACK = 3;
const roomy = (t) => t.replace(/#EXT-X-TARGETDURATION:\d+/, '#EXT-X-TARGETDURATION:' + SLACK), count = (t) => t.split('#EXTINF').length - 1;
module.exports = { SLACK, roomy, count };
