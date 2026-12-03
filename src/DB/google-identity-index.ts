import { UserModel } from './models/user/user.model';

// Do not syncIndexes: unrelated indexes must never be dropped here. Duplicate
// legacy identities or incompatible indexes require explicit operator repair.
export async function ensureGoogleIdentityIndex(): Promise<void> {
  await UserModel.collection.createIndex({ googleSub: 1 }, {
    unique: true,
    partialFilterExpression: { googleSub: { $type: 'string' } },
  });
  const indexes = await UserModel.collection.listIndexes().toArray();
  const valid = indexes.some(index =>
    Object.keys(index.key).length === 1 && index.key.googleSub === 1 &&
    index.unique === true && !index.sparse &&
    JSON.stringify(index.partialFilterExpression) === JSON.stringify({ googleSub: { $type: 'string' } }),
  );
  if (!valid) throw new Error('Required unique Google identity index is missing');
}
