// Project wallet keys are stored AES-256-GCM encrypted with MASTER_KEY.
const crypto = require('crypto');
const { Keypair } = require('@solana/web3.js');
const cfg = require('./config');

function key() {
  if (!/^[0-9a-f]{64}$/i.test(cfg.MASTER_KEY)) {
    if (cfg.DRY_RUN) return Buffer.alloc(32, 7);
    throw new Error('MASTER_KEY must be 64 hex chars');
  }
  return Buffer.from(cfg.MASTER_KEY, 'hex');
}

function seal(secretKey) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(Buffer.from(secretKey)), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

function open(sealed) {
  const [iv, tag, enc] = sealed.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Keypair.fromSecretKey(Buffer.concat([d.update(enc), d.final()]));
}

function newWallet() {
  const kp = Keypair.generate();
  return { pubkey: kp.publicKey.toBase58(), sealed: seal(kp.secretKey) };
}

module.exports = { newWallet, open };
