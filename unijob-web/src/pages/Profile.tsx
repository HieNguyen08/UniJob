import { useAuthStore } from '@/store/authStore';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { updateUserProfile, getUserById } from '@/services/user.service';
import Avatar from '@/components/Avatar';
import { getJobsByUser } from '@/services/job.service';
import { getRatingsByUser } from '@/services/rating.service';
import { getCompletedWork } from '@/services/workHistory.service';
import { computeGamification } from '@/services/gamification.service';
import { FACULTIES, LEVELS } from '@/lib/constants';
import { MAX_PHONE, MAX_STUDENT_ID } from '@/lib/privateProfile';
import { averageRating, jobStatusLabel, profileJobs } from '@/lib/profile';
import type { Job, Rating } from '@/types';
import type { PublicUser, User } from '@/types/user';
import {
  Star,
  Mail,
  Phone,
  BookOpen,
  Award,
  Save,
  Edit3,
  FileDown,
  BadgeCheck,
  Calendar,
  ShieldCheck,
  ChevronLeft,
  Trophy,
  Zap,
  TrendingUp,
} from 'lucide-react';
import toast from 'react-hot-toast';

type ActivityTab = 'all' | 'completed' | 'reviews';

function profileForm(user: User | null) {
  return {
    faculty: user?.faculty || '',
    department: user?.department || '',
    studentId: user?.studentId || '',
    phone: user?.phone || '',
    bio: user?.bio || '',
    skills: user?.skills?.join(', ') || '',
  };
}

function formatDate(timestamp: unknown): string {
  if (!timestamp || typeof timestamp !== 'object') return 'N/A';

  const maybeTimestamp = timestamp as { toDate?: () => Date };
  if (!maybeTimestamp.toDate) return 'N/A';

  return maybeTimestamp.toDate().toLocaleDateString('vi-VN');
}

// Remount per user so one person's profile, jobs or a late response never show under another person's URL
export default function Profile() {
  const { userId } = useParams<{ userId?: string }>();
  return <ProfileInner key={userId ?? ''} />;
}

function ProfileInner() {
  const navigate = useNavigate();
  const { userId } = useParams<{ userId?: string }>();
  const { userProfile, refreshProfile } = useAuthStore();
  const [externalProfile, setExternalProfile] = useState<PublicUser | null>(null);
  const [loadingExternal, setLoadingExternal] = useState(true);

  // Determine if we're viewing someone else's profile
  const isViewingOther = !!userId && userId !== userProfile?.uid;
  // Email, phone and student id are only known for the own profile
  const displayProfile: (PublicUser & Partial<User>) | null = isViewingOther ? externalProfile : userProfile;

  const [isEditing, setIsEditing] = useState(false);
  const [activeTab, setActiveTab] = useState<ActivityTab>('all');
  const [myJobs, setMyJobs] = useState<Job[]>([]);
  const [myRatings, setMyRatings] = useState<Rating[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [activityError, setActivityError] = useState(false);
  const [form, setForm] = useState(() => profileForm(userProfile));

  // Fetch external user profile when viewing another user
  useEffect(() => {
    if (!isViewingOther || !userId) return;
    getUserById(userId)
      .then((profile) => {
        setExternalProfile(profile);
      })
      .catch((error) => {
        console.error(error);
        toast.error('Không tải được hồ sơ người dùng');
      })
      .finally(() => {
        setLoadingExternal(false);
      });
  }, [userId, isViewingOther]);

  useEffect(() => {
    if (!userProfile || isViewingOther) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- legacy fetch-in-effect; replace with TanStack Query in UI rebuild (sub-project B)
    setForm(profileForm(userProfile));
  }, [userProfile, isViewingOther]);

  useEffect(() => {
    const targetUid = isViewingOther ? userId : userProfile?.uid;
    if (!targetUid) return;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- legacy fetch-in-effect; replace with TanStack Query in UI rebuild (sub-project B)
    setLoadingActivity(true);
    Promise.all([
      getJobsByUser(targetUid),
      getCompletedWork(targetUid),
      getRatingsByUser(targetUid),
    ])
      .then(([posted, worked, ratings]) => {
        setMyJobs(profileJobs(posted, worked, !isViewingOther));
        setActivityError(false);
        setMyRatings(ratings);
      })
      .catch((error) => {
        console.error(error);
        setActivityError(true);
        toast.error('Không tải được lịch sử hoạt động');
      })
      .finally(() => {
        setLoadingActivity(false);
      });
  }, [userProfile?.uid, userId, isViewingOther]);

  const completedJobs = useMemo(
    () => myJobs.filter((job) => job.status === 'completed'),
    [myJobs]
  );

  // the stat counts work this person did; jobs they posted only show in the activity list
  const profileUid = displayProfile?.uid ?? '';
  const workedCount = completedJobs.filter((job) => job.assignedTo?.includes(profileUid)).length;

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- legacy optional-chain deps; fix in UI rebuild (sub-project B)
  const trustScore = useMemo(() => {
    if (!displayProfile?.totalRatings) return 0;
    return Math.max(0, Math.min(100, Math.round((displayProfile.ratingScore / 5) * 100)));
  }, [displayProfile?.ratingScore, displayProfile?.totalRatings]);

  const gamification = useMemo(
    () => computeGamification(displayProfile ?? null, myJobs, myRatings),
    [displayProfile, myJobs, myRatings],
  );

  if (!userProfile) {
    return (
      <div className="py-20 text-center">
        <p className="text-[var(--color-muted-foreground)]">Vui lòng đăng nhập</p>
      </div>
    );
  }

  if (isViewingOther && loadingExternal) {
    return (
      <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-500" />
      </div>
    );
  }

  if (isViewingOther && !externalProfile) {
    return (
      <div className="py-20 text-center">
        <p className="text-[var(--color-muted-foreground)]">Không tìm thấy hồ sơ người dùng</p>
        <button
          onClick={() => navigate(-1)}
          className="mt-4 text-sm text-emerald-600 hover:underline"
        >
          ← Quay lại
        </button>
      </div>
    );
  }

  const rating = averageRating(displayProfile!);

  const handleSave = async () => {
    try {
      await updateUserProfile(userProfile.uid, {
        faculty: form.faculty,
        department: form.department,
        studentId: form.studentId,
        phone: form.phone,
        bio: form.bio,
        skills: form.skills
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      await refreshProfile();
      setIsEditing(false);
      toast.success('Cập nhật profile thành công!');
    } catch (error) {
      toast.error('Lỗi khi cập nhật');
      console.error(error);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] flex-col bg-gradient-to-b from-white to-gray-50 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {isViewingOther && (
        <button
          onClick={() => navigate(-1)}
          className="mb-4 flex items-center gap-1 text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
        >
          <ChevronLeft className="h-4 w-4" />
          Quay lại
        </button>
      )}
      <p className="mb-6 text-xs font-medium tracking-widest text-[var(--color-muted-foreground)] uppercase opacity-60 sm:text-xs">
        {isViewingOther ? 'Hồ sơ người dùng' : 'User Profile and Portfolio Page'}
      </p>

      <div className="grid flex-1 gap-6 xl:grid-cols-12">
        {/* Left Profile Sidebar */}
        <aside className="xl:col-span-4">
          <div className="overflow-hidden rounded-2xl bg-white p-6 shadow-[0_4px_12px_rgba(0,0,0,0.08)] sm:p-7 hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300">
            {/* Avatar + Header Info - Centered in Box */}
            <div className="mb-6 flex flex-col items-center text-center">
              <div className="relative mb-4 h-32 w-32 sm:h-36 sm:w-36">
                <Avatar
                  src={displayProfile!.photoURL}
                  name={displayProfile!.displayName}
                  size="xl"
                  className="h-full w-full border-4 border-emerald-100 shadow-lg text-6xl"
                />
                {/* Signing in needs a verified HCMUT email, so this holds for the viewer; other people's email is private */}
                {!isViewingOther && (
                  <div className="absolute right-0 bottom-2 rounded-full bg-emerald-500 p-2 text-white shadow-lg">
                    <BadgeCheck className="h-5 w-5" />
                  </div>
                )}
              </div>

              {!isViewingOther && (
                <span className="inline-block rounded-full bg-emerald-100 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                  Sinh viên xác thực
                </span>
              )}
              <h2 className="mt-4 text-2xl font-bold tracking-tight leading-tight">{displayProfile!.displayName}</h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--color-muted-foreground)]">
                {displayProfile!.faculty || 'Chưa cập nhật khoa'}
                {!isViewingOther && displayProfile!.studentId ? ` • ${displayProfile!.studentId}` : ''}
              </p>
            </div>

            {!isViewingOther && (
              <div className="space-y-4 border-t border-gray-100 pt-5">
                <div className="flex items-start gap-3">
                  <Mail className="mt-1 h-4 w-4 flex-shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-xs font-medium text-[var(--color-muted-foreground)]">Email</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-900 break-all">{displayProfile!.email}</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Phone className="mt-1 h-4 w-4 flex-shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-xs font-medium text-[var(--color-muted-foreground)]">Số điện thoại</p>
                    <p className="mt-0.5 text-sm font-medium text-gray-900">{displayProfile!.phone || 'Chưa cập nhật'}</p>
                  </div>
                </div>
              </div>
            )}

            {isViewingOther && displayProfile!.bio && (
              <div className="border-t border-gray-100 pt-5">
                <p className="text-xs font-medium text-[var(--color-muted-foreground)] mb-1">Giới thiệu</p>
                <p className="text-sm text-gray-700 leading-relaxed">{displayProfile!.bio}</p>
              </div>
            )}

            {isViewingOther && displayProfile!.skills && displayProfile!.skills.length > 0 && (
              <div className="mt-4">
                <p className="text-xs font-medium text-[var(--color-muted-foreground)] mb-2">Kỹ năng</p>
                <div className="flex flex-wrap gap-1.5">
                  {displayProfile!.skills.map((skill) => (
                    <span key={skill} className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {!isViewingOther && (
              <>
                <button
                  onClick={() => navigate('/cv-export')}
                  className="mt-5 w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg hover:bg-emerald-600 transition-all duration-200 flex items-center justify-center gap-2"
                >
                  <FileDown className="h-4 w-4" />
                  Xuất CV Passport
                </button>

                <button
                  onClick={() => setIsEditing((prev) => !prev)}
                  className="mt-3 w-full rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition-all duration-200 hover:bg-blue-100 hover:shadow-md flex items-center justify-center gap-2"
                >
                  <Edit3 className="h-4 w-4" />
                  {isEditing ? 'Đóng chỉnh sửa' : 'Chỉnh sửa hồ sơ'}
                </button>
              </>
            )}

            {/* Profile Completion - only for own profile */}
            {!isViewingOther && (() => {
              const fields = [
                { label: 'Họ tên', done: !!displayProfile!.displayName },
                { label: 'Khoa', done: !!displayProfile!.faculty },
                { label: 'MSSV', done: !!displayProfile!.studentId },
                { label: 'Số điện thoại', done: !!displayProfile!.phone },
                { label: 'Giới thiệu bản thân', done: !!displayProfile!.bio },
                { label: 'Kỹ năng', done: (displayProfile!.skills?.length ?? 0) > 0 },
              ];
              const done = fields.filter((f) => f.done).length;
              const pct = Math.round((done / fields.length) * 100);
              const missing = fields.filter((f) => !f.done).map((f) => f.label);
              if (pct === 100) return null;
              return (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-800">Hoàn thiện hồ sơ</span>
                    <span className="text-xs font-bold text-amber-700">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-amber-100">
                    <div
                      className="h-2 rounded-full bg-amber-400 transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {missing.length > 0 && (
                    <p className="mt-2 text-[11px] text-amber-700">
                      Còn thiếu: {missing.join(', ')}
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        </aside>

        {/* Right Content */}
        <section className="space-y-6 xl:col-span-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="overflow-hidden rounded-2xl bg-white p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] sm:p-6 hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Đánh giá trung bình</p>
              <p className="mt-3 text-4xl font-bold tracking-tight leading-none">
                {rating.toFixed(1)}
                <span className="text-xl ml-1 font-semibold text-gray-400">/ 5</span>
              </p>
              <div className="mt-3 flex gap-1.5">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Star
                    key={index}
                    className={`h-4 w-4 ${
                      index < Math.round(rating)
                        ? 'fill-yellow-400 text-yellow-400'
                        : 'text-gray-200'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl bg-white p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] sm:p-6 hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Điểm uy tín</p>
              <p className="mt-3 text-4xl font-bold tracking-tight leading-none">{trustScore}<span className="text-xl ml-1 font-semibold text-gray-400">%</span></p>
              <div className="mt-4 h-2.5 rounded-full bg-gray-100">
                <div
                  className="h-2.5 rounded-full bg-gradient-to-r from-emerald-400 to-emerald-500 transition-all duration-500"
                  style={{ width: `${trustScore}%` }}
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl bg-white p-5 shadow-[0_4px_12px_rgba(0,0,0,0.08)] sm:p-6 hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300 sm:col-span-2 lg:col-span-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Đã hoàn thành</p>
              <p className="mt-3 text-4xl font-bold tracking-tight leading-none">{activityError ? '—' : workedCount}</p>
              <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">Công việc</p>
            </div>
          </div>

          {/* ══ Gamification: Level & Badges ══ */}
          <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_12px_rgba(0,0,0,0.08)] hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300">
            {/* Level bar */}
            <div className="border-b border-gray-100 p-6">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${gamification.level.bgColor}`}>
                    <Trophy className={`h-5 w-5 ${gamification.level.color}`} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-gray-900">
                      Level {gamification.level.level} — {gamification.level.name}
                    </p>
                    <p className="text-xs text-[var(--color-muted-foreground)]">
                      {gamification.xp} XP
                      {gamification.level.level < LEVELS.length && (
                        <> · {gamification.level.maxXP + 1 - gamification.xp} XP đến level tiếp</>
                      )}
                    </p>
                  </div>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${gamification.level.bgColor} ${gamification.level.color}`}>
                  Lv.{gamification.level.level}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-gray-100">
                <div
                  className={`h-2.5 rounded-full transition-all duration-700 ${
                    gamification.level.level >= 5
                      ? 'bg-gradient-to-r from-yellow-400 to-amber-500'
                      : gamification.level.level >= 4
                        ? 'bg-gradient-to-r from-purple-400 to-purple-500'
                        : gamification.level.level >= 3
                          ? 'bg-gradient-to-r from-green-400 to-emerald-500'
                          : gamification.level.level >= 2
                            ? 'bg-gradient-to-r from-blue-400 to-blue-500'
                            : 'bg-gradient-to-r from-gray-300 to-gray-400'
                  }`}
                  style={{ width: `${gamification.xpProgress}%` }}
                />
              </div>
            </div>

            {/* Badges grid */}
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-500" />
                  Huy hiệu ({gamification.badges.length})
                </h3>
                {gamification.nextBadgeHint && (
                  <p className="text-xs text-amber-600 flex items-center gap-1">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {gamification.nextBadgeHint}
                  </p>
                )}
              </div>

              {gamification.badges.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {gamification.badges.map((badge) => (
                    <div
                      key={badge.id}
                      className={`group relative flex flex-col items-center rounded-xl border p-3 text-center transition-all duration-200 hover:shadow-md ${
                        badge.tier === 'platinum'
                          ? 'border-yellow-300 bg-gradient-to-b from-yellow-50 to-amber-50'
                          : badge.tier === 'gold'
                            ? 'border-amber-200 bg-amber-50/50'
                            : badge.tier === 'silver'
                              ? 'border-blue-200 bg-blue-50/50'
                              : 'border-gray-200 bg-gray-50/50'
                      }`}
                    >
                      <span className="text-2xl mb-1.5">{badge.icon}</span>
                      <p className="text-xs font-bold text-gray-900">{badge.name}</p>
                      <p className="text-[10px] text-[var(--color-muted-foreground)] mt-0.5">{badge.earnedAt}</p>
                      {/* Tooltip on hover */}
                      <div className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 rounded-lg bg-gray-900 px-3 py-1.5 text-[10px] text-white opacity-0 transition-opacity group-hover:opacity-100 whitespace-nowrap z-10">
                        {badge.description}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-gray-200 px-4 py-8 text-center">
                  <Zap className="mx-auto h-8 w-8 text-gray-300 mb-2" />
                  <p className="text-sm text-[var(--color-muted-foreground)]">Chưa có huy hiệu nào</p>
                  <p className="text-xs text-[var(--color-muted-foreground)] mt-1">Hoàn thành công việc để nhận huy hiệu đầu tiên!</p>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_12px_rgba(0,0,0,0.08)] hover:shadow-[0_8px_20px_rgba(0,0,0,0.12)] transition-shadow duration-300">
            <div className="border-b border-gray-100 p-6">
              <h3 className="text-xl font-bold tracking-tight leading-tight">Lịch sử hoạt động</h3>
            </div>

            <div className="border-b border-gray-100">
              <div className="flex overflow-x-auto">
                <button
                  onClick={() => setActiveTab('all')}
                  className={`min-w-max border-b-2 px-6 py-3.5 text-sm font-semibold whitespace-nowrap transition-all ${
                    activeTab === 'all'
                      ? 'border-emerald-500 text-emerald-700 bg-emerald-50/50'
                      : 'border-transparent text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                  }`}
                >
                  Tất cả
                </button>
                <button
                  onClick={() => setActiveTab('completed')}
                  className={`min-w-max border-b-2 px-6 py-3.5 text-sm font-semibold whitespace-nowrap transition-all ${
                    activeTab === 'completed'
                      ? 'border-emerald-500 text-emerald-700 bg-emerald-50/50'
                      : 'border-transparent text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                  }`}
                >
                  Hoàn thành
                </button>
                <button
                  onClick={() => setActiveTab('reviews')}
                  className={`min-w-max border-b-2 px-6 py-3.5 text-sm font-semibold whitespace-nowrap transition-all ${
                    activeTab === 'reviews'
                      ? 'border-emerald-500 text-emerald-700 bg-emerald-50/50'
                      : 'border-transparent text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]'
                  }`}
                >
                  Đánh giá
                </button>
              </div>
            </div>

            <div className="divide-y divide-gray-100 p-6">
              {loadingActivity && (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-16 animate-pulse rounded-lg bg-gray-50"
                    />
                  ))}
                </div>
              )}

              {!loadingActivity && activeTab !== 'reviews' && (
                <div className="space-y-3 -my-6">
                  {(activeTab === 'all' ? myJobs : completedJobs).map((job) => (
                    <article
                      key={job.id}
                      className="flex flex-col gap-3 rounded-lg bg-gray-50 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-gray-100 transition-colors"
                    >
                      <div className="flex-1">
                        <h4 className="text-sm font-semibold text-gray-900">{job.title}</h4>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--color-muted-foreground)]">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDate(job.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-semibold ${
                          job.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-700'
                            : job.status === 'in-progress'
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-gray-200 text-gray-700'
                        }`}
                      >
                        {jobStatusLabel(job.status)}
                      </span>
                    </article>
                  ))}
                </div>
              )}

              {!loadingActivity && activeTab === 'reviews' && (
                <div className="space-y-3 -my-6">
                  {myRatings.map((rating) => (
                    <article
                      key={rating.id}
                      className="rounded-lg bg-gray-50 p-4 hover:bg-gray-100 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-gray-900">
                          {rating.type === 'worker-to-poster' ? 'Từ người làm' : 'Từ người thuê'}
                        </p>
                        <span className="flex items-center gap-1 text-sm font-semibold text-amber-500">
                          <Star className="h-4 w-4 fill-current" />
                          {rating.score.toFixed(1)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-[var(--color-muted-foreground)] leading-relaxed">
                        {rating.comment || 'Không có nhận xét'}
                      </p>
                    </article>
                  ))}
                </div>
              )}

              {!loadingActivity && activeTab !== 'reviews' && (activeTab === 'all' ? myJobs : completedJobs).length === 0 && (
                <div className="rounded-lg border border-dashed border-gray-200 px-4 py-12 text-center text-sm text-[var(--color-muted-foreground)]">
                  {activityError ? 'Không tải được lịch sử hoạt động' : 'Chưa có hoạt động nào'}
                </div>
              )}

              {!loadingActivity && activeTab === 'reviews' && myRatings.length === 0 && (
                <div className="rounded-lg border border-dashed border-gray-200 px-4 py-12 text-center text-sm text-[var(--color-muted-foreground)]">
                  {activityError ? 'Không tải được đánh giá' : 'Chưa có đánh giá'}
                </div>
              )}
            </div>
          </div>

          {isEditing && !isViewingOther && (
            <div className="overflow-hidden rounded-2xl bg-white shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
              <div className="border-b border-gray-100 bg-gradient-to-r from-emerald-50 to-transparent p-6">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-emerald-600" />
                  <h3 className="text-lg font-bold">Cập nhật thông tin</h3>
                </div>
              </div>

              <div className="p-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="profile-name" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Họ và tên</label>
                    <div className="relative">
                      <Award className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--color-muted-foreground)]" />
                      <input
                        id="profile-name"
                        type="text"
                        value={userProfile.displayName}
                        readOnly
                        aria-describedby="profile-name-hint"
                        className="w-full rounded-lg border border-gray-200 bg-gray-50 py-2.5 pr-3 pl-10 text-sm text-gray-600 outline-none"
                      />
                    </div>
                    <p id="profile-name-hint" className="mt-1.5 text-xs text-[var(--color-muted-foreground)]">
                      Họ tên lấy từ tài khoản Google HCMUT của bạn nên không sửa được tại đây.
                    </p>
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Khoa</label>
                    <div className="relative">
                      <BookOpen className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--color-muted-foreground)]" />
                      <select
                        value={form.faculty}
                        onChange={(e) => setForm({ ...form, faculty: e.target.value })}
                        className="w-full rounded-lg border border-gray-200 py-2.5 pr-3 pl-10 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition"
                      >
                        <option value="">Chọn khoa</option>
                        {FACULTIES.map((faculty) => (
                          <option key={faculty} value={faculty}>
                            {faculty}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Bộ môn</label>
                    <input
                      type="text"
                      value={form.department}
                      onChange={(e) => setForm({ ...form, department: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition"
                    />
                  </div>

                  <div>
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">MSSV</label>
                    <input
                      type="text"
                      value={form.studentId}
                      maxLength={MAX_STUDENT_ID}
                      onChange={(e) => setForm({ ...form, studentId: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Số điện thoại</label>
                    <div className="relative">
                      <Phone className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[var(--color-muted-foreground)]" />
                      <input
                        type="tel"
                        value={form.phone}
                        maxLength={MAX_PHONE}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        className="w-full rounded-lg border border-gray-200 py-2.5 pr-3 pl-10 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition"
                      />
                    </div>
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Giới thiệu</label>
                    <textarea
                      value={form.bio}
                      onChange={(e) => setForm({ ...form, bio: e.target.value })}
                      rows={3}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition resize-none"
                      placeholder="Kể về bản thân, kinh nghiệm, và tình yêu thích của bạn..."
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[var(--color-muted-foreground)]">Kỹ năng</label>
                    <input
                      type="text"
                      value={form.skills}
                      onChange={(e) => setForm({ ...form, skills: e.target.value })}
                      placeholder="React, Python, Thiết kế (phân cách bằng dấu phẩy)..."
                      className="w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-200 transition"
                    />
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap gap-3 border-t border-gray-100 pt-6">
                  <button
                    onClick={handleSave}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-white shadow-md hover:shadow-lg hover:bg-emerald-600 transition-all duration-200"
                  >
                    <Save className="h-4 w-4" />
                    Lưu thay đổi
                  </button>
                  <button
                    onClick={() => {
                      setForm(profileForm(userProfile));
                      setIsEditing(false);
                    }}
                    className="rounded-lg border border-gray-200 px-5 py-2.5 text-sm font-semibold text-[var(--color-muted-foreground)] hover:bg-gray-50 transition"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
