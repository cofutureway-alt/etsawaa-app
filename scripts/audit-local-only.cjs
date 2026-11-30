// Preload for audit verification: never read credentials and allow loopback only.
const fs = require('node:fs');
const net = require('node:net');
const { syncBuiltinESMExports } = require('node:module');
const blocked = p => /(?:^|[\\/])(?:\.env[^\\/]*|subabase\.txt|[^\\/]*\.(?:pem|key|p12))$/i.test(String(p));
const absent = () => Object.assign(new Error('Audit: sensitive file unavailable'), { code: 'ENOENT' });
const exists = fs.existsSync;
fs.existsSync = p => blocked(p) ? false : exists(p);
for (const name of ['statSync', 'lstatSync']) {
  const original = fs[name];
  fs[name] = function(p, ...args) { if (blocked(p)) { if (args[0]?.throwIfNoEntry === false) return undefined; throw absent(); } return original.call(this, p, ...args); };
}
for (const name of ['readFileSync', 'openSync']) {
  const original = fs[name];
  fs[name] = function(p, ...args) { if (blocked(p)) throw absent(); return original.call(this, p, ...args); };
}
for (const name of ['readFile', 'open']) {
  const original = fs[name];
  fs[name] = function(p, ...args) { if (blocked(p)) { queueMicrotask(() => args.at(-1)(absent())); return; } return original.call(this, p, ...args); };
  const promiseOriginal = fs.promises[name];
  fs.promises[name] = async function(p, ...args) { if (blocked(p)) throw absent(); return promiseOriginal.call(this, p, ...args); };
}
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === 'object' ? options.host : typeof args[1] === 'string' ? args[1] : 'localhost';
  // Named pipes are used by local build tools.
  const pipe = typeof options === 'string' && !/^\d+$/.test(options);
  if (!pipe && host && !['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('Audit: external networking disabled');
  return connect.apply(this, args);
};
syncBuiltinESMExports();
