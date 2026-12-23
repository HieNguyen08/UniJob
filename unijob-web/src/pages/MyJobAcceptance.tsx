import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, Clock3, Mail } from 'lucide-react';
import JobRating from '@/components/job/JobRating';
import { useAuthStore } from '@/store/authStore';
import { getJobById } from '@/services/job.service';
import { getJobCompletion } from '@/services/rating.service';
import {
  confirmCompletion,
  completionErrorMessage,
  completionSuccessMessage,
  isCompletionPreconditionFailed,
} from '@/services/completion.service';
import { getUserById } from '@/services/user.service';
import type { Job, JobCompletion } from '@/types';
import { formatDeadline } from '@/lib/deadline';
import { acceptanceState } from '@/lib/workStatus';
import type { PublicUser } from '@/types/user';
import toast from 'react-hot-toast';
import './my-job-acceptance.css';

export default function MyJobAcceptance() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const uid = useAuthStore((s) => s.userProfile?.uid);
  const jobId = searchParams.get('jobId');

  const [job, setJob] = useState<Job | null>(null);
  const [completion, setCompletion] = useState<JobCompletion | null>(null);
  const [worker, setWorker] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(!!jobId);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    async function load() {
      try {
        const [jobData, completionData] = await Promise.all([
          getJobById(jobId!),
          getJobCompletion(jobId!),
        ]);
        if (cancelled) return;
        setJob(jobData);
        setCompletion(completionData);

        // Load worker profile
        if (jobData?.assignedTo?.[0]) {
          const workerProfile = await getUserById(jobData.assignedTo[0]);
          if (!cancelled) setWorker(workerProfile);
        }
      } catch (err) {
        if (cancelled) return;
        console.error(err);
        toast.error('Không tải được thông tin công việc');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  async function handleConfirm() {
    if (!job || !completion?.workerConfirmed) return;
    setConfirming(true);
    try {
      const result = await confirmCompletion(job.id);
      toast.success(completionSuccessMessage(result, 'poster'));
      navigate('/my-jobs');
    } catch (err) {
      console.error(err);
      toast.error(completionErrorMessage(err));
      // refresh the timeline (and the job when it was completed or cancelled elsewhere)
      setCompletion(await getJobCompletion(job.id).catch(() => completion));
      if (isCompletionPreconditionFailed(err)) setJob(await getJobById(job.id).catch(() => job));
    } finally {
      setConfirming(false);
    }
  }

  if (loading) {
    return (
      <div className="accept-page">
        <div className="accept-shell flex justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-500" />
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="accept-page">
        <div className="accept-shell">
          <p className="text-center text-gray-500 py-20">Không tìm thấy công việc.</p>
        </div>
      </div>
    );
  }

  const state = acceptanceState(job.status, completion);

  const workerInitials = worker?.displayName
    ? worker.displayName.split(' ').map((n) => n[0]).slice(-2).join('')
    : 'SV';

  return (
    <div className="accept-page">
      <div className="accept-shell">
        <button className="accept-back-link" type="button" onClick={() => navigate('/my-jobs')}>
          <ChevronLeft className="h-4 w-4" />
          Quay lại trang công việc của tôi
        </button>
        <h1 className="accept-page-title">Xác nhận đã làm xong</h1>

        <section className="accept-card">
          <div className="accept-header-row">
            <div>
              <h2 className="accept-job-title">{job.title}</h2>
              <p className="accept-job-id">Mã công việc: #{job.id.slice(-8).toUpperCase()}</p>
            </div>
            <span className="accept-pill">{state.label}</span>
          </div>

          <div className="accept-timeline-wrap">
            <div className="accept-timeline-line" />
            <div className="accept-steps">
              <div className="accept-step done">
                <div className="accept-step-icon"><CheckCircle2 className="h-4 w-4" /></div>
                <p>Đã nhận việc</p>
              </div>
              <div className={`accept-step ${completion?.workerConfirmed ? 'done' : 'active'}`}>
                <div className="accept-step-icon">
                  {completion?.workerConfirmed
                    ? <CheckCircle2 className="h-4 w-4" />
                    : <Clock3 className="h-4 w-4" />}
                </div>
                <p>Sinh viên báo hoàn thành</p>
                <small>{completion?.workerConfirmed ? 'Đã nộp' : 'Chờ nộp'}</small>
              </div>
              <div className={`accept-step ${completion?.posterConfirmed ? 'done' : 'active'}`}>
                <div className="accept-step-icon">
                  {completion?.posterConfirmed
                    ? <CheckCircle2 className="h-4 w-4" />
                    : <Clock3 className="h-4 w-4" />}
                </div>
                <p>Người đăng xác nhận</p>
                <small>{completion?.posterConfirmed ? 'Đã xác nhận' : state.canConfirm ? 'Đang chờ bạn' : 'Chưa xác nhận'}</small>
              </div>
              <div className="accept-step muted">
                <div className="accept-step-icon">4</div>
                <p>Thanh toán & Đánh giá</p>
                <small>{completion?.status === 'confirmed' ? 'Hoàn thành' : 'Chờ xử lý'}</small>
              </div>
            </div>
          </div>

          <div className="accept-result-wrap">
            <p className="accept-section-title">Thông tin sinh viên thực hiện</p>
            <div className="accept-user-row">
               <div className="accept-user-avatar">{workerInitials}</div>
              <div>
                <p className="accept-user-name">{worker?.displayName || 'Sinh viên'}</p>
                <p className="accept-user-msg">{worker?.faculty || ''}</p>
              </div>
            </div>
          </div>

          {state.showConfirm && (
            <div className="accept-warning-box">
              <div className="accept-warning-title-row">
                <AlertTriangle className="h-4 w-4" />
                <h3>Xác nhận nghiệm thu công việc</h3>
              </div>
              <p>Vui lòng kiểm tra kỹ kết quả trước khi xác nhận. Sau khi xác nhận sẽ không được hoàn tác.</p>
              <div className="accept-warning-actions">
                <button
                  type="button"
                  className="accept-confirm-btn"
                  disabled={confirming || !state.canConfirm}
                  onClick={handleConfirm}
                >
                  {confirming ? 'Đang xử lý...' : 'Xác nhận: Đã nhận kết quả'}
                </button>
              </div>
              {!state.canConfirm && (
                <p className="accept-warning-note text-amber-600">
                  ⚠ Đang chờ sinh viên báo cáo hoàn thành trước.
                </p>
              )}
            </div>
          )}

          <section className="accept-footer">
            <p className="accept-footer-note">
              Lưu ý: Mọi hành vi xác nhận sai sự thật sẽ bị trừ điểm uy tín và có thể dẫn đến khóa tài khoản.
            </p>
            <div className="accept-footer-grid">
              <div>
                <p>Thù lao</p>
                <strong>
                  {job.payment > 0
                    ? new Intl.NumberFormat('vi-VN').format(job.payment) + ' VNĐ'
                    : 'Tình nguyện'}
                </strong>
              </div>
              <div>
                <p>Hạn chót</p>
                <strong>{formatDeadline(job.deadline)}</strong>
              </div>
              <div>
                <p>Sinh viên</p>
                <strong>{worker?.displayName || 'N/A'}</strong>
              </div>
            </div>
          </section>
        </section>

        <div className="mt-4">
          <JobRating job={job} uid={uid} workerName={worker?.displayName} />
        </div>

        <a href="mailto:unijob@hcmut.edu.vn" className="accept-help-link">
          <Mail className="h-4 w-4" />
          Cần hỗ trợ? Liên hệ bộ phận hỗ trợ
        </a>
      </div>
    </div>
  );
}
