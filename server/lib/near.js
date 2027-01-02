'use strict';
// Who may talk to the two home doors, the viewer page and your own website: devices on a home network, asking for this Mac by an address or a name that belongs to it.
// Without the second part, a website somewhere could point its own name at this Mac and read what is here through the browser of someone at home.
const net = require('net'), os = require('os');
const plain = (a) => String(a || '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '').toLowerCase();
const HOME = new net.BlockList();
for (const [a, n] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]]) HOME.addSubnet(a, n, 'ipv4');
for (const [a, n] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]]) HOME.addSubnet(a, n, 'ipv6');
// the networks this Mac is on now: some homes use addresses that are not the usual home ones, and with IPv6 every device has one the whole internet could use
let own = null, at = 0;
function mine() { if (own && Date.now() - at < 30000) return own; own = new net.BlockList(); at = Date.now(); for (const l of Object.values(os.networkInterfaces())) for (const i of l || []) { const n = +String(i.cidr || '').split('/')[1], six = i.family === 'IPv6' || i.family === 6; if (n >= (six ? 48 : 8)) try { own.addSubnet(plain(i.address), n, six ? 'ipv6' : 'ipv4'); } catch {} } return own; }
function near(address) { const a = plain(address), v = net.isIP(a); if (!v) return false; const k = v === 6 ? 'ipv6' : 'ipv4'; return HOME.check(a, k) || mine().check(a, k); }
// A bare address can't be a trick: only a name can be pointed somewhere else. Names with no dot, and the ones only a home network gives out, can't belong to a website
function known(host, names = []) {
  let h = String(host || '').toLowerCase().trim(); if (!h) return false; h = h.startsWith('[') ? h.slice(1).split(']')[0] : h.replace(/:\d*$/, ''); h = h.replace(/\.$/, ''); if (net.isIP(h)) return true;
  return /^[a-z0-9_-]+$/.test(h) || /\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h) || [os.hostname(), ...names].some((n) => n && String(n).toLowerCase() === h);
}
module.exports = { near, known };
