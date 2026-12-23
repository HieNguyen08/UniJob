import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, FileText, Star } from 'lucide-react';
import Avatar from '@/components/Avatar';
import { getJobById, acceptApplication, applicationsErrorMessage, updateApplicationStatus, subscribeToJobApplications } from '@/services/job.service';
import { getUserById } from '@/services/user.service';
import type { Application, Job } from '@/types';
import type { PublicUser } from '@/types/user';
import toast from 'react-hot-toast';
import './my-job-candidates.css';

// Remount per job so state from a previous job never leaks into the next one
export default function MyJobCandidates() {
  const [searchParams] = useSearchParams();
  return <MyJobCandidatesInner key={searchParams.get('jobId') ?? ''} />;
}

function MyJobCandidatesInner() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const jobId = searchParams.get('jobId');

  const [job, setJob] = useState<Job | null>(null);
  const [applications, setApplications] = useState<Application[]>([]);
  const [userProfiles, setUserProfiles] = useState<Record<string, PublicUser>>({});
  const [loading, setLoading] = useState(!!jobId);
  const [applicationsLoaded, setApplicationsLoaded] = useState(!jobId);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [accepting, setAccepting] = useState<string | null>(null);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;

    getJobById(jobId)
      .then((data) => {
        if (!cancelled) setJob(data);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setLoadError('Không tải được thông tin công việc. Kiểm tra kết nối mạng rồi thử lại.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    const unsub = subscribeToJobApplications(jobId, (apps) => {
      const pendingApps = apps.filter((a) => a.status === 'pending');
      setApplications(pendingApps);
      setApplicationsLoaded(true);

      const missingIds = pendingApps.map((a) => a.applicantId);
      
      setUserProfiles((prev) => {
        const fetchIds = missingIds.filter((id) => !prev[id]);
        if (fetchIds.length > 0) {
          Promise.all(
            fetchIds.map(async (id) => {
              const user = await getUserById(id);
              if (user) {
                setUserProfiles((latest) => ({ ...latest, [id]: user }));
              }
            })
          );
        }
        return prev;
      });
    }, (err) => {
      if (cancelled) return;
      console.error(err);
      setLoadError(applicationsErrorMessage(err));
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [jobId, attempt]);

  function handleRetry() {
    setLoadError(null);
    setLoading(true);
    setApplicationsLoaded(false);
    setAttempt((n) => n + 1);
  }

  async function handleAccept(applicationId: string) {
    const target = applications.find((a) => a.id === applicationId);
    if (!target || !jobId) return;
    setAccepting(applicationId);
    try {
      // từ chối các đơn đang chờ khác trong cùng batch (rules chỉ cho duyệt khi job còn 'open')
      const otherPending = applications
        .filter((a) => a.id !== applicationId && a.status === 'pending')
        .map((a) => a.id);
      await acceptApplication(jobId, applicationId, target.applicantId, otherPending);
    } catch (err) {
      console.error(err);
      toast.error('Lỗi khi chấp nhận ứng viên');
      setAccepting(null);
      return;
    }
    toast.success('Đã chấp nhận ứng viên!');
    navigate('/my-jobs');
    setAccepting(null);
  }

  async function handleReject(applicationId: string) {
    try {
      await updateApplicationStatus(applicationId, 'rejected');
      setApplications((prev) => prev.filter((a) => a.id !== applicationId));
      toast.success('Đã từ chối ứng viên');
    } catch (err) {
      console.error(err);
      toast.error('Lỗi khi từ chối ứng viên');
    }
  }

  if (!loadError && (loading || (job && !applicationsLoaded))) {
    return (
      <div className="candidates-page">
        <div className="candidates-container flex justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-500" />
        </div>
      </div>
    );
  }

  return (
    <div className="candidates-page">
      <div className="candidates-container">
        <button onClick={() => navigate('/my-jobs')} className="candidates-back-link" type="button">
          <ChevronLeft className="h-4 w-4" />
          Quay lại danh sách việc
        </button>

        <h1 className="candidates-title">Danh sách ứng viên</h1>

        {job && (
          <section className="candidates-job-card">
            <p className="candidates-job-title">
              Công việc: <span>{job.title}</span>
            </p>
            <div className="candidates-job-meta">
              <span className="candidates-price">
                {job.payment > 0
                  ? new Intl.NumberFormat('vi-VN').format(job.payment) + 'đ'
                  : 'Tình nguyện'}
              </span>
              <span className="candidates-status">
                {job.status === 'open'
                  ? loadError ? 'Đang tìm người' : `Đang tìm người (${applications.length} ứng viên)`
                  : 'Đã ngừng nhận ứng viên'}
              </span>
            </div>
          </section>
        )}

        {loadError ? (
          <div role="alert" className="rounded-xl border border-dashed border-gray-200 px-4 py-16 text-center text-sm text-gray-500">
            <p>{loadError}</p>
            <button
              type="button"
              onClick={handleRetry}
              className="mt-4 font-medium text-[var(--color-primary)] hover:underline"
            >
              Thử lại
            </button>
          </div>
        ) : applications.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 px-4 py-16 text-center text-sm text-gray-400">
            {job ? 'Chưa có ứng viên nào' : 'Không tìm thấy công việc'}
          </div>
        ) : (
          <div className="candidates-list">
            {applications.map((app) => {
              const profile = userProfiles[app.applicantId];
              return (
                <article key={app.id} className="candidate-card">
                  <div className="candidate-left">
                    <div className="candidate-avatar-wrap">
                      <Avatar src={profile?.photoURL} name={app.applicantName || profile?.displayName} size="md" className="candidate-avatar" />
                    </div>
                    <h3 className="candidate-name">{app.applicantName || profile?.displayName || 'Sinh viên'}</h3>
                    <p className="candidate-faculty">{profile?.faculty || 'Chưa cập nhật'}</p>
                    <div className="candidate-rating">
                      <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                      <span className="candidate-rating-score">
                        {profile?.ratingScore ? profile.ratingScore.toFixed(1) : '0.0'}/5
                      </span>
                      <span className="candidate-rating-count">({profile?.totalRatings ?? 0} đánh giá)</span>
                    </div>
                  </div>

                  <div className="candidate-message-col">
                    <p className="candidate-message-label">Lời nhắn / Cover Letter:</p>
                    <p className="candidate-message">{app.message || 'Không có lời nhắn.'}</p>
                  </div>

                  <div className="candidate-actions">
                    <button
                      className="candidate-btn candidate-btn-accept"
                      type="button"
                      disabled={accepting !== null}
                      onClick={() => handleAccept(app.id)}
                    >
                      {accepting === app.id ? 'Đang xử lý...' : 'Chấp nhận'}
                    </button>
                    <button
                      className="candidate-btn candidate-btn-reject"
                      type="button"
                      disabled={accepting !== null}
                      onClick={() => handleReject(app.id)}
                    >
                      Từ chối
                    </button>
                    <button
                      className="candidate-link"
                      type="button"
                      onClick={() => navigate(`/profile/${app.applicantId}`)}
                    >
                      <FileText className="h-4 w-4" />
                      Xem hồ sơ chi tiết
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
