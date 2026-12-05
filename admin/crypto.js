// AES-GCM encryption with a key derived from the admin password (PBKDF2-SHA256).
// The site is static, so all admin data is published only in encrypted form.
const RC = (() => {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ITER = 250000;
  const b64 = buf => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function deriveRaw(user, pass, saltB64) {
    const base = await crypto.subtle.importKey('raw', enc.encode(user.trim().toLowerCase() + '\n' + pass), 'PBKDF2', false, ['deriveBits']);
    return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: ITER }, base, 256);
  }
  const keyFromRaw = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

  async function encBytes(key, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes);
    return { iv: b64(iv), ct: b64(ct) };
  }
  async function decBytes(key, box) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.ct)));
  }
  const encJSON = async (key, obj) => encBytes(key, enc.encode(JSON.stringify(obj)));
  const decJSON = async (key, box) => JSON.parse(dec.decode(await decBytes(key, box)));

  return { b64, unb64, deriveRaw, keyFromRaw, encBytes, decBytes, encJSON, decJSON };
})();
