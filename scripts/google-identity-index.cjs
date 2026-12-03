// Uses an explicitly configured deployment URI; never prints credentials or users.
const mongoose = require('mongoose');
const { ensureGoogleIdentityIndex } = require('../dist/DB/google-identity-index');
async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  try {
    await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, serverSelectionTimeoutMS: 5000 });
    await ensureGoogleIdentityIndex();
    console.log('Verified MongoDB unique partial googleSub index; null/missing values excluded.');
  } finally { await mongoose.disconnect(); }
}
main().catch(error => {
  console.error('Google identity index verification failed:', error.code ?? error.name);
  process.exitCode = 1;
});
