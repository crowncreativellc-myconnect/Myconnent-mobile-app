// Uploads on-device hashes of the user's contacts so the silent 2nd-degree
// bridge matching (see 20260810_network_bootstrap.sql) keeps working now that
// the old onboarding-contacts screen is gone. Only hashes leave the device.

import { db } from './supabase';
import { hashContactBatch } from './contactHashing';

const CHUNK = 500;

export async function uploadContactHashes(
  userId: string,
  contacts: { emails: string[]; phones: string[] },
): Promise<void> {
  const rows = await hashContactBatch(contacts);
  if (rows.length === 0) return;
  const payload = rows.map((row) => ({ ...row, user_id: userId }));
  for (let i = 0; i < payload.length; i += CHUNK) {
    const { error } = await db.hashed_contacts().upsert(payload.slice(i, i + CHUNK), {
      onConflict: 'user_id,hash,hash_type',
      ignoreDuplicates: true,
    });
    if (error) {
      console.error('[contactUpload] upload failed:', error.message);
      return;
    }
  }
}
