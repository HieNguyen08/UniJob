import {
  collection,
  setDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  doc,
  getDoc,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { COMPLETION_VERSION, isServerRecord } from '@/lib/completion';
import type { RatingTarget, SubmittedScore } from '@/lib/rating';
import type { Rating, JobCompletion } from '@/types';

const ratingsCollection = collection(db, 'ratings');

/**
 * Submit a rating
 */
export async function submitRating(
  jobId: string,
  fromUserId: string,
  toUserId: string,
  score: number,
  comment: string,
  type: 'poster-to-worker' | 'worker-to-poster'
): Promise<string> {
  const ratingId = `${jobId}_${fromUserId}_${toUserId}`;
  const docRef = doc(db, 'ratings', ratingId);
  await setDoc(docRef, {
    jobId,
    fromUserId,
    toUserId,
    score,
    comment,
    type,
    createdAt: serverTimestamp(),
  });

  // Điểm trung bình và số đánh giá do trigger onRatingCreated (server) cập nhật.

  return docRef.id;
}

async function getSubmittedRating(target: RatingTarget): Promise<SubmittedScore | null> {
  const snap = await getDoc(doc(db, 'ratings', `${target.jobId}_${target.fromUserId}_${target.toUserId}`));
  if (!snap.exists()) return null;
  const { score, comment } = snap.data() as SubmittedScore;
  return { score, comment };
}

/** 'unavailable': the rules deny a rating until the server has recorded the work history of the job. */
export type RatingState = { status: 'open' | 'unavailable' } | { status: 'rated'; rating: SubmittedScore };

export async function getRatingState(target: RatingTarget): Promise<RatingState> {
  const [rating, history] = await Promise.all([
    getSubmittedRating(target),
    getDoc(doc(db, 'workHistory', `${target.jobId}_${target.workerId}`)),
  ]);
  if (rating) return { status: 'rated', rating };
  return { status: history.data()?.serverVersion === COMPLETION_VERSION ? 'open' : 'unavailable' };
}

/**
 * Submit a rating for the target. The rules allow one rating per person and job, so a denied write may mean
 * it was already sent (another tab): the stored rating is returned then.
 */
export async function rateJob(
  target: RatingTarget,
  score: number,
  comment: string
): Promise<{ rating: SubmittedScore; alreadyRated: boolean }> {
  const text = comment.trim();
  try {
    await submitRating(target.jobId, target.fromUserId, target.toUserId, score, text, target.type);
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code !== 'permission-denied') throw err;
    const rating = await getSubmittedRating(target).catch(() => null);
    if (!rating) throw err;
    return { rating, alreadyRated: true };
  }
  return { rating: { score, comment: text }, alreadyRated: false };
}

/**
 * Get ratings for a user
 */
export async function getRatingsByUser(userId: string): Promise<Rating[]> {
  const q = query(ratingsCollection, where('toUserId', '==', userId));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Rating[];
}

// Xác nhận hoàn thành do callable confirmCompletion (completion.service) ghi; client chỉ đọc.
/**
 * Get the completion record for a job (jobCompletions/{jobId}). Only the poster and the assigned
 * worker may read it; for anyone else the rules deny the get, which means "no completion for you".
 */
export async function getJobCompletion(jobId: string): Promise<JobCompletion | null> {
  let docSnap;
  try {
    docSnap = await getDoc(doc(db, 'jobCompletions', jobId));
  } catch (err) {
    if ((err as { code?: unknown }).code === 'permission-denied') return null;
    throw err;
  }
  if (!docSnap.exists()) return null;
  // The server treats docs without its version marker (legacy / client-written) as absent; so does the UI.
  const data = docSnap.data();
  if (!isServerRecord(data) || data.jobId !== docSnap.id) return null;
  return { id: docSnap.id, ...docSnap.data() } as JobCompletion;
}
