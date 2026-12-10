#!/usr/bin/env node
// Generates a VAPID key pair for Web Push (run once, keep the private key secret).
//   node scripts/gen-vapid.mjs
// Put VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in GitHub secrets; the deploy workflow passes them to the Worker.
import { generateKeyPairSync } from 'node:crypto';
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwk = privateKey.export({ format: 'jwk' });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
console.log('VAPID_PUBLIC_KEY=' + pub);
console.log('VAPID_PRIVATE_KEY=' + jwk.d);
