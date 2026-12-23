import {
  collection,
  doc,
  addDoc,
  updateDoc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  arrayUnion,
  writeBatch,
  type QueryConstraint,
  onSnapshot,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { Job, JobCreateInput, JobFilter, Application } from '@/types';
import { ITEMS_PER_PAGE } from '@/lib/constants';
import { PROFILE_NAME_ERROR } from '@/lib/deadline';
import { getUserById } from '@/services/user.service';
const jobsCollection = collection(db, 'jobs');
const applicationsCollection = collection(db, 'applications');

/**
 * Poster name and photo as the rules require them: the anonymous label, or the values currently stored in the
 * poster's profile (the caller's cached profile may be stale after an edit on another device).
 */
async function posterIdentity(
  jobData: JobCreateInput
): Promise<Pick<JobCreateInput, 'postedByName' | 'postedByPhoto'>> {
  if (jobData.isAnonymous) return { postedByName: 'Ẩn danh', postedByPhoto: '' };
  const profile = await getUserById(jobData.postedBy);
  if (!profile?.displayName) throw new Error(PROFILE_NAME_ERROR);
  return { postedByName: profile.displayName, postedByPhoto: profile.photoURL ?? '' };
}

/**
 * Create a new job
 */
export async function createJob(jobData: JobCreateInput): Promise<string> {
  const identity = await posterIdentity(jobData);
  const docRef = await addDoc(jobsCollection, {
    ...jobData,
    ...identity,
    status: 'open',
    applicants: [],
    assignedTo: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return docRef.id;
}

/**
 * Get a job by ID
 */
export async function getJobById(jobId: string): Promise<Job | null> {
  const jobRef = doc(db, 'jobs', jobId);
  const jobSnap = await getDoc(jobRef);
  if (jobSnap.exists()) {
    return { id: jobSnap.id, ...jobSnap.data() } as Job;
  }
  return null;
}

/**
 * Get jobs with filters (first `pageSize` matches)
 */
export async function getJobs(
  filters: JobFilter = {},
  pageSize: number = ITEMS_PER_PAGE
): Promise<Job[]> {
  const constraints: QueryConstraint[] = [];

  // Apply filters
  if (filters.category) {
    constraints.push(where('category', '==', filters.category));
  }
  if (filters.faculty) {
    constraints.push(where('faculty', '==', filters.faculty));
  }
  if (filters.isUrgent !== undefined) {
    constraints.push(where('isUrgent', '==', filters.isUrgent));
  }
  if (filters.status) {
    constraints.push(where('status', '==', filters.status));
  }
  if (filters.paymentType) {
    constraints.push(where('paymentType', '==', filters.paymentType));
  }

  // Sort
  switch (filters.sortBy) {
    case 'oldest':
      constraints.push(orderBy('createdAt', 'asc'));
      break;
    case 'payment-high':
      constraints.push(orderBy('payment', 'desc'));
      break;
    case 'payment-low':
      constraints.push(orderBy('payment', 'asc'));
      break;
    default:
      constraints.push(orderBy('createdAt', 'desc'));
  }

  constraints.push(limit(pageSize));

  const q = query(jobsCollection, ...constraints);
  const snapshot = await getDocs(q);

  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Job[];
}

/**
 * Get jobs by user (posted by)
 */
export async function getJobsByUser(userId: string): Promise<Job[]> {
  const q = query(jobsCollection, where('postedBy', '==', userId), orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Job[];
}

/**
 * Update a job
 */
export async function updateJob(jobId: string, data: Partial<Job>): Promise<void> {
  const jobRef = doc(db, 'jobs', jobId);
  await updateDoc(jobRef, {
    ...data,
    updatedAt: serverTimestamp(),
  });
}

export const ALREADY_APPLIED_MESSAGE = 'Bạn đã ứng tuyển công việc này rồi';

/**
 * Whether the user already has an application for the job
 */
export async function hasAppliedToJob(jobId: string, userId: string): Promise<boolean> {
  const snap = await getDoc(doc(db, 'applications', `${jobId}_${userId}`));
  return snap.exists();
}

/**
 * Apply for a job
 */
export async function applyForJob(
  jobId: string,
  applicantId: string,
  message: string
): Promise<string> {
  const applicationId = `${jobId}_${applicantId}`;
  const appRef = doc(db, 'applications', applicationId);
  if ((await getDoc(appRef)).exists()) {
    throw new Error(ALREADY_APPLIED_MESSAGE);
  }
  // The rules compare the name and photo with the profile as stored now, not with the caller's cached copy.
  const identity = await applicantIdentity(applicantId);
  try {
    await commitApplication(jobId, applicantId, message, identity);
  } catch (error) {
    // The server may have written the name between the read and the commit (first minutes of a new profile).
    if ((error as { code?: unknown }).code !== 'permission-denied') throw error;
    const now = await applicantIdentity(applicantId).catch(() => identity);
    if (now.applicantName === identity.applicantName && now.applicantPhoto === identity.applicantPhoto) throw error;
    await commitApplication(jobId, applicantId, message, now);
  }
  return applicationId;
}

type ApplicantIdentity = Pick<Application, 'applicantName' | 'applicantPhoto'>;

async function applicantIdentity(uid: string): Promise<ApplicantIdentity> {
  const profile = await getUserById(uid);
  return { applicantName: profile?.displayName ?? '', applicantPhoto: profile?.photoURL ?? '' };
}

async function commitApplication(jobId: string, applicantId: string, message: string, identity: ApplicantIdentity): Promise<void> {
  // Atomic: đơn ứng tuyển + applicants của job cùng thành công hoặc cùng thất bại
  const batch = writeBatch(db);
  batch.set(doc(db, 'applications', `${jobId}_${applicantId}`), {
    jobId,
    applicantId,
    ...identity,
    message,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'jobs', jobId), {
    applicants: arrayUnion(applicantId),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/**
 * Get applications for a job
 */
export async function getApplicationsByJob(jobId: string): Promise<Application[]> {
  const q = query(applicationsCollection, where('jobId', '==', jobId), orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Application[];
}

/**
 * Get applications by user
 */
export async function getApplicationsByUser(userId: string): Promise<Application[]> {
  const q = query(applicationsCollection, where('applicantId', '==', userId), orderBy('createdAt', 'desc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Application[];
}

/**
 * Update application status
 * Accept: the escrow is held server-side when the job moves open -> in-progress (separate retried trigger), not by this write.
 */
export async function updateApplicationStatus(
  applicationId: string,
  status: 'accepted' | 'rejected'
): Promise<void> {
  await updateDoc(doc(db, 'applications', applicationId), {
    status,
    updatedAt: serverTimestamp(),
  });
}

/** Max other applications rejected in the accept batch (Firestore batches allow 500 writes). */
export const MAX_REJECTS_PER_ACCEPT = 450;

/**
 * Accept an applicant atomically: the application becomes accepted, the job is
 * assigned + moved to in-progress, and every other pending application is rejected,
 * all in one batch (rules only allow decisions while the job is still open).
 * Notifications are created by Cloud Functions; the escrow record is created server-side when the job moves open -> in-progress.
 */
export async function acceptApplication(
  jobId: string,
  applicationId: string,
  applicantId: string,
  otherPendingApplicationIds: string[] = []
): Promise<void> {
  const others = [...new Set(otherPendingApplicationIds)].filter((id) => id !== applicationId);
  if (others.length > MAX_REJECTS_PER_ACCEPT) {
    throw new Error(
      `Không thể từ chối hơn ${MAX_REJECTS_PER_ACCEPT} đơn khác trong một lần chấp nhận (có ${others.length}).`
    );
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'applications', applicationId), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'jobs', jobId), {
    assignedTo: [applicantId],
    status: 'in-progress',
    updatedAt: serverTimestamp(),
  });
  for (const id of others) {
    batch.update(doc(db, 'applications', id), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

/** Text for a failed applications listener. */
export function applicationsErrorMessage(err: unknown): string {
  return (err as { code?: unknown } | null)?.code === 'permission-denied'
    ? 'Bạn không có quyền xem ứng viên của công việc này. Chỉ người đăng việc mới xem được.'
    : 'Không tải được danh sách ứng viên. Kiểm tra kết nối mạng rồi thử lại.';
}

/**
 * Subscribe to real-time updates on applications for a specific job.
 * After onError Firestore has stopped the listener: subscribe again to retry.
 */
export function subscribeToJobApplications(
  jobId: string,
  onUpdate: (apps: Application[]) => void,
  onError: (err: unknown) => void
): () => void {
  const q = query(applicationsCollection, where('jobId', '==', jobId), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snapshot) => {
    const apps = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })) as Application[];
    onUpdate(apps);
  }, onError);
}
