import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import {
  getApplicationsByUser,
  getJobsByUser,
  getJobById,
  getApplicationsByJob,
} from '@/services/job.service';
import { getJobCompletion } from '@/services/rating.service';
import {
  confirmCompletion,
  completionErrorMessage,
  completionSuccessMessage,
  isCompletionPreconditionFailed,
} from '@/services/completion.service';
import {
  cancelJob,
  cancelErrorMessage,
  cancelSuccessMessage,
  isCancelPreconditionFailed,
  CANCEL_REASONS,
  type CancelReason,
} from '@/services/cancel.service';
import { formatDeadline } from '@/lib/deadline';
import { ratingTarget } from '@/lib/rating';
import { postedActionLabel, postedSubtitle, receivedActionLabel, workStatus, type WorkStatus } from '@/lib/workStatus';

import toast from 'react-hot-toast';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock3,
  Loader,
  Plus,
  X,
} from 'lucide-react';
import './my-jobs.css';

type WorkTab = 'received' | 'posted';

type ReceivedJob = {
  id: string;
  title: string;
  postedBy: string;
  deadlineLabel: string;
  paymentLabel: string;
  status: WorkStatus;
  actionLabel?: string;
  dangerActionLabel?: string;
};

type PostedJob = {
  id: string;
  title: string;
  subtitle: string;
  paymentLabel: string;
  status: WorkStatus;
  primaryActionLabel?: string;
  secondaryActionLabel?: string;
  notificationCount?: number;
};

const statusConfig: Record<WorkStatus, { label: string; className: string }> = {
  cancelled: {
    label: 'Đã hủy',
    className: 'myjobs-badge-cancelled',
  },
  'in-progress': {
    label: 'Đang thực hiện',
    className: 'myjobs-badge-in-progress',
  },
  pending: {
    label: 'Chờ xác nhận',
    className: 'myjobs-badge-pending',
  },
  completed: {
    label: 'Đã hoàn thành',
    className: 'myjobs-badge-completed',
  },
  finding: {
    label: 'Đang tìm người',
    className: 'myjobs-badge-finding',
  },
};

function StatCard({ icon, value, label, accent }: { icon: ReactNode; value: string; label: string; accent: string }) {
  return (
    <article className="myjobs-stat-card">
      <div className="myjobs-stat-content">
        <div className={`myjobs-stat-icon ${accent}`}>{icon}</div>
        <div>
          <p className="myjobs-stat-value">{value}</p>
          <p className="myjobs-stat-label">{label}</p>
        </div>
      </div>
    </article>
  );
}

function ReportModal({ job, onClose, onSubmitted }: {
  job: ReceivedJob;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const result = await confirmCompletion(job.id);
      toast.success(completionSuccessMessage(result, 'worker'));
      onSubmitted();
      onClose();
    } catch (err) {
      console.error(err);
      toast.error(completionErrorMessage(err));
      if (isCompletionPreconditionFailed(err)) {
        onSubmitted(); // job cancelled/completed elsewhere: refresh the list and close
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="myjobs-modal-backdrop">
      <div className="myjobs-modal myjobs-modal-report">
        <div className="myjobs-modal-header">
          <h2 className="myjobs-modal-title">Báo cáo hoàn thành công việc</h2>
          <button onClick={onClose} className="myjobs-icon-btn" type="button" aria-label="Close">
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="myjobs-modal-body">
          <section className="myjobs-info-card">
            <h3 className="myjobs-info-title">{job.title}</h3>
            <p className="myjobs-muted">Người đăng: {job.postedBy}</p>
            <p className="myjobs-price-green">{job.paymentLabel}</p>
            <p className="myjobs-muted">{job.deadlineLabel}</p>
          </section>

          <p className="myjobs-muted">
            Người đăng sẽ nhận được thông báo và cần xác nhận để hoàn tất công việc. Báo cáo chưa hỗ trợ kèm lời nhắn
            hoặc tệp, hãy gửi kết quả trực tiếp cho người đăng.
          </p>
        </div>

        <div className="myjobs-modal-footer">
          <button
            className="myjobs-btn myjobs-btn-primary"
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? 'Đang gửi...' : 'Gửi báo cáo & Hoàn tất'}
          </button>
          <button onClick={onClose} className="myjobs-btn-link" type="button">
            Hủy bỏ
          </button>
        </div>
      </div>
    </div>
  );
}

function CancelModal({
  jobTitle,
  role,
  onClose,
  onNext,
}: {
  jobTitle: string;
  role: 'worker' | 'poster';
  onClose: () => void;
  onNext: (reason: CancelReason) => Promise<void>;
}) {
  const [selectedReason, setSelectedReason] = useState<CancelReason | ''>('');
  const [submitting, setSubmitting] = useState(false);

  const warnings =
    role === 'worker'
      ? [
          'Hủy khi còn dưới 12 tiếng đến hạn chót: -20 điểm uy tín.',
          'Còn dưới 24 tiếng: -10 điểm uy tín. Còn lâu hơn hoặc không có hạn chót: -5 điểm uy tín.',
          'Không thể hủy sau khi bạn đã báo hoàn thành.',
        ]
      : [
          'Hủy khi đã có người nhận việc: -5 điểm uy tín; khoản ký quỹ được ghi nhận là hoàn lại.',
          'Không thể hủy sau khi người làm đã báo hoàn thành; hãy xác nhận hoặc báo tranh chấp.',
        ];

  const submit = async () => {
    if (!selectedReason || submitting) return;
    setSubmitting(true);
    try {
      await onNext(selectedReason);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="myjobs-modal-backdrop">
      <div className="myjobs-modal myjobs-modal-cancel">
        <div className="myjobs-modal-header">
          <div>
            <h2 className="myjobs-modal-title">Xác nhận hủy công việc</h2>
            <p className="myjobs-modal-subtitle">Vui lòng cho biết lý do bạn muốn hủy công việc này.</p>
          </div>
          <button onClick={onClose} className="myjobs-icon-btn" type="button" aria-label="Close" disabled={submitting}>
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="myjobs-modal-body">
          <section className="myjobs-info-card">
            <p className="myjobs-muted">Công việc:</p>
            <p className="myjobs-info-title">{jobTitle}</p>
          </section>

          <section>
            <label className="myjobs-label">Lý do hủy bỏ:</label>
            <select
              className="myjobs-select"
              value={selectedReason}
              onChange={(e) => setSelectedReason(e.target.value as CancelReason | '')}
            >
              <option value="">Chọn lý do hủy...</option>
              {CANCEL_REASONS.map((reason) => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
          </section>

          <section className="myjobs-alert">
            <div className="myjobs-alert-title-wrap">
              <AlertCircle className="h-6 w-6" />
              <h3 className="myjobs-alert-title">Cảnh báo vi phạm chính sách:</h3>
            </div>
            <ul className="myjobs-alert-list">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </section>
        </div>

        <div className="myjobs-cancel-actions">
          <button onClick={onClose} className="myjobs-btn myjobs-btn-primary" type="button" disabled={submitting}>
            Quay lại (Không hủy)
          </button>
          <button
            onClick={submit}
            type="button"
            disabled={!selectedReason || submitting}
            className={`myjobs-btn myjobs-btn-danger ${
              !selectedReason || submitting ? 'myjobs-btn-danger-disabled' : ''
            }`}
          >
            {submitting ? 'Đang hủy...' : 'Xác nhận Hủy'}
          </button>
        </div>
      </div>
    </div>
  );
}

async function fetchMyJobs(uid: string): Promise<{ received: ReceivedJob[]; posted: PostedJob[] }> {
  // --- Việc tôi nhận (applications) ---
  const applications = await getApplicationsByUser(uid);
  const receivedList = await Promise.all(
    applications
      .filter((app) => app.status === 'accepted')
      .map(async (app) => {
        const job = await getJobById(app.jobId);
        if (!job) return null;

        const status = workStatus(job.status, await getJobCompletion(job.id));

        const deadline = formatDeadline(job.deadline);

        return {
          id: job.id,
          title: job.title,
          postedBy: job.isAnonymous ? 'Ẩn danh' : job.postedByName,
          deadlineLabel: `Hạn chót: ${deadline}`,
          paymentLabel: job.payment > 0
            ? new Intl.NumberFormat('vi-VN').format(job.payment) + 'đ'
            : 'Tình nguyện',
          status,
          actionLabel: receivedActionLabel(status, ratingTarget(job, uid) !== null),
          dangerActionLabel: status === 'in-progress' ? 'Hủy việc' : undefined,
        } as ReceivedJob;
      })
  );

  // --- Việc tôi đăng ---
  const myPostedJobs = await getJobsByUser(uid);
  const postedList: PostedJob[] = await Promise.all(
    myPostedJobs.map(async (job) => {
      // Đếm ứng viên chờ duyệt
      const apps = await getApplicationsByJob(job.id);
      const pendingApps = apps.filter((a) => a.status === 'pending');

      const status = workStatus(
        job.status,
        job.status === 'in-progress' ? await getJobCompletion(job.id) : null
      );

      const assignedName = job.assignedTo?.[0]
        ? apps.find((a) => a.applicantId === job.assignedTo[0])?.applicantName || 'Sinh viên'
        : null;

      return {
        id: job.id,
        title: job.title,
        subtitle: postedSubtitle(assignedName, job.createdAt),
        paymentLabel: job.payment > 0
          ? new Intl.NumberFormat('vi-VN').format(job.payment) + 'đ'
          : 'Tình nguyện',
        status,
        primaryActionLabel: postedActionLabel(status, pendingApps.length, ratingTarget(job, uid) !== null),
        // the server refuses a cancel once the worker has reported completion
        secondaryActionLabel: status === 'finding' || status === 'in-progress' ? 'Hủy công việc' : undefined,
        notificationCount: status !== 'completed' && pendingApps.length > 0 ? pendingApps.length : undefined,
      } as PostedJob;
    })
  );
  return { received: receivedList.filter(Boolean) as ReceivedJob[], posted: postedList };
}

export default function MyJobs() {
  const navigate = useNavigate();
  const { userProfile } = useAuthStore();
  const [receivedJobs, setReceivedJobs] = useState<ReceivedJob[]>([]);
  const [postedJobs, setPostedJobs] = useState<PostedJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<WorkTab>('received');
  const [reportJobTarget, setReportJobTarget] = useState<ReceivedJob | null>(null);
  const [cancelJobTarget, setCancelJobTarget] = useState<{ type: 'worker' | 'poster', job: ReceivedJob | PostedJob } | null>(null);

  const [loadError, setLoadError] = useState(false);

  const uid = userProfile?.uid;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    fetchMyJobs(uid)
      .then(({ received, posted }) => {
        if (cancelled) return;
        setReceivedJobs(received);
        setPostedJobs(posted);
        setLoadError(false);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        setLoadError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [uid, attempt]);

  const reload = () => {
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const stats = useMemo(() => {
    const inProgress = receivedJobs.filter((j) => j.status === 'in-progress').length;
    const pending = receivedJobs.filter((j) => j.status === 'pending').length;
    const completed = receivedJobs.filter((j) => j.status === 'completed').length;
    return [
      { value: String(inProgress), label: 'Đang thực hiện', icon: <Loader className="h-6 w-6 text-blue-500" />, accent: 'myjobs-accent-blue' },
      { value: String(pending), label: 'Chờ xác nhận', icon: <Clock3 className="h-6 w-6 text-orange-500" />, accent: 'myjobs-accent-orange' },
      { value: String(completed), label: 'Đã hoàn thành', icon: <CheckCircle2 className="h-6 w-6 text-green-500" />, accent: 'myjobs-accent-green' },
    ];
  }, [receivedJobs]);

  if (!uid || (loadError && !loading)) {
    return (
      <div className="myjobs-page">
        <div className="myjobs-container py-20 text-center">
          <p className="mb-4 text-sm text-gray-500">
            {uid ? 'Không tải được danh sách công việc.' : 'Không tải được hồ sơ của bạn. Vui lòng đăng nhập lại.'}
          </p>
          {uid && (
            <button onClick={reload} type="button" className="myjobs-btn myjobs-btn-primary">
              Thử lại
            </button>
          )}
        </div>
      </div>
    );
  }

  // counted from the jobs just loaded: the counter in the stored profile is only read at sign-in
  const activeCount = receivedJobs.filter((j) => j.status === 'in-progress' || j.status === 'pending').length;

  if (loading) {
    return (
      <div className="myjobs-page">
        <div className="myjobs-container">
          <div className="flex justify-center py-20">
            <Loader className="h-8 w-8 animate-spin text-emerald-500" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="myjobs-page">
      <div className="myjobs-container">
        <h1 className="myjobs-title">Quản lý công việc</h1>

        <div className="myjobs-stats-grid">
          {stats.map((stat) => (
            <StatCard
              key={stat.label}
              icon={stat.icon}
              value={stat.value}
              label={stat.label}
              accent={stat.accent}
            />
          ))}
        </div>

        <div className="myjobs-tabs-row">
          <div className="myjobs-tabs-left">
            <button
              onClick={() => setActiveTab('received')}
              type="button"
              className={`myjobs-tab-btn ${
                activeTab === 'received'
                  ? 'myjobs-tab-btn-active'
                  : 'myjobs-tab-btn-inactive'
              }`}
            >
              Việc tôi nhận
            </button>
            <button
              onClick={() => setActiveTab('posted')}
              type="button"
              className={`myjobs-tab-btn ${
                activeTab === 'posted'
                  ? 'myjobs-tab-btn-active'
                  : 'myjobs-tab-btn-inactive'
              }`}
            >
              Việc tôi đăng
            </button>
          </div>

          {activeTab === 'received' ? (
            <div className="myjobs-limit-wrap">
              <span>
                Giới hạn nhận việc: {activeCount}/{userProfile?.maxJobLimit ?? 2} job đang chạy
              </span>
              <div className="myjobs-progress-track">
                <div
                  className="myjobs-progress-bar"
                  style={{ width: `${Math.min(100, (activeCount / (userProfile?.maxJobLimit ?? 2)) * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              onClick={() => navigate('/create-job')}
              className="myjobs-btn myjobs-btn-primary myjobs-post-btn"
              type="button"
            >
              <Plus className="h-4 w-4" />
              Đăng công việc mới
            </button>
          )}
        </div>

        <div className="myjobs-list">
          {activeTab === 'received'
            ? receivedJobs.map((job) => (
                <article key={job.id} className="myjobs-item-card">
                  <div className="myjobs-item-main">
                    <div>
                      <h3 className="myjobs-item-title">{job.title}</h3>
                      <p className="myjobs-item-sub">Người đăng: {job.postedBy}</p>
                    </div>

                    <div className="myjobs-item-meta">
                      <span className="myjobs-inline-meta">
                        <Calendar className="h-5 w-5" />
                        {job.deadlineLabel}
                      </span>
                      <span className="myjobs-item-price">{job.paymentLabel}</span>
                      <span className={`myjobs-badge ${statusConfig[job.status].className}`}>
                        {statusConfig[job.status].label}
                      </span>
                    </div>
                  </div>

                  <div className="myjobs-item-actions">
                    {job.actionLabel && (
                      <button
                        onClick={() => {
                          if (job.status === 'in-progress') {
                            setReportJobTarget(job);
                            return;
                          }
                          if (job.status === 'completed') navigate(`/jobs/${job.id}`);
                        }}
                        type="button"
                        className={`myjobs-action-link ${
                          job.status === 'in-progress'
                            ? 'myjobs-action-outline'
                            : ''
                        }`}
                      >
                        {job.actionLabel}
                      </button>
                    )}
                    {job.dangerActionLabel && (
                      <button
                        onClick={() => {
                          setCancelJobTarget({ type: 'worker', job });
                        }}
                        className="myjobs-action-danger"
                        type="button"
                      >
                        {job.dangerActionLabel}
                      </button>
                    )}
                  </div>
                </article>
              ))
            : postedJobs.map((job) => (
                <article key={job.id} className="myjobs-item-card">
                  <div className="myjobs-item-main">
                    <div>
                      <h3 className="myjobs-item-title">{job.title}</h3>
                      <p className="myjobs-item-sub">{job.subtitle}</p>
                    </div>

                    <div className="myjobs-item-meta">
                      <span className="myjobs-item-price">{job.paymentLabel}</span>
                      <span className={`myjobs-badge ${statusConfig[job.status].className}`}>
                        {statusConfig[job.status].label}
                      </span>
                      {job.primaryActionLabel && (
                      <button
                        onClick={() => {
                          if (job.status === 'finding') {
                            navigate(`/my-jobs/candidates?jobId=${job.id}`);
                          } else if (job.status === 'pending') {
                            navigate(`/my-jobs/acceptance?jobId=${job.id}`);
                          } else if (job.status === 'completed') {
                            navigate(`/jobs/${job.id}`);
                          }
                        }}
                        type="button"
                        className={`myjobs-btn myjobs-item-primary ${
                          job.status === 'pending'
                            ? 'myjobs-btn-warning'
                            : 'myjobs-btn-primary'
                        }`}
                      >
                        {job.primaryActionLabel}
                        {job.notificationCount ? (
                          <span className="myjobs-noti-dot">
                            {job.notificationCount}
                          </span>
                        ) : null}
                      </button>
                      )}
                    </div>
                  </div>

                  {job.secondaryActionLabel ? (
                    <div className="myjobs-item-actions align-right">
                      <button
                        onClick={() => {
                          if (job.secondaryActionLabel === 'Hủy công việc') {
                            setCancelJobTarget({ type: 'poster', job });
                          }
                        }}
                        type="button"
                        className={`myjobs-action-link ${
                          job.secondaryActionLabel === 'Hủy công việc'
                            ? 'myjobs-action-danger'
                            : ''
                        }`}
                      >
                        {job.secondaryActionLabel}
                      </button>
                    </div>
                  ) : null}
                </article>
              ))}
        </div>
      </div>

      {reportJobTarget && (
        <ReportModal
          job={reportJobTarget}
          onClose={() => setReportJobTarget(null)}
          onSubmitted={reload}
        />
      )}
      
      {cancelJobTarget ? (
        <CancelModal
          jobTitle={cancelJobTarget.job.title}
          role={cancelJobTarget.type}
          onClose={() => setCancelJobTarget(null)}
          onNext={async (reason) => {
            // the in-flight target stays in the parent; close() ignores a target that is no longer the current one
            const targetId = cancelJobTarget.job.id;
            const close = () => setCancelJobTarget((cur) => (cur?.job.id === targetId ? null : cur));
            try {
              const result = await cancelJob(targetId, reason);
              toast.success(cancelSuccessMessage(result));
              close();
              reload();
            } catch (err) {
              console.error(err);
              toast.error(cancelErrorMessage(err));
              if (isCancelPreconditionFailed(err)) {
                close();
                reload();
              }
            }
          }}
        />
      ) : null}
    </div>
  );
}
