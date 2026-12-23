import { useEffect, useState, type ReactNode } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { getPaymentForJob } from '@/services/payment.service';
import {
  DISPUTE_REASON_MAX,
  canDisputePayment,
  disputeErrorMessage,
  disputePayment,
  validateDisputeReason,
} from '@/services/dispute.service';
import toast from 'react-hot-toast';
import { getJobById } from '@/services/job.service';
import type { Payment } from '@/types';
import type { Job } from '@/types';
import {
  ArrowLeft,
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Banknote,
  Receipt,
  Info,
} from 'lucide-react';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: ReactNode; description: string }> = {
  pending: {
    label: 'Chờ xử lý',
    color: 'text-yellow-600 bg-yellow-50 border-yellow-200',
    icon: <Clock className="h-5 w-5" />,
    description: 'Giao dịch đang được khởi tạo.',
  },
  held: {
    label: 'Đang ký quỹ',
    color: 'text-blue-600 bg-blue-50 border-blue-200',
    icon: <ShieldCheck className="h-5 w-5" />,
    description: 'Khoản ký quỹ đã được ghi nhận, chờ cả hai bên xác nhận hoàn thành. UniJob chưa thu hay giữ tiền thật.',
  },
  released: {
    label: 'Đã giải ngân (ghi nhận)',
    color: 'text-green-600 bg-green-50 border-green-200',
    icon: <CheckCircle2 className="h-5 w-5" />,
    description: 'Công việc đã hoàn thành và khoản ký quỹ được ghi nhận là giải ngân. UniJob chưa chuyển tiền thật; hai bên tự thanh toán với nhau.',
  },
  refunded: {
    label: 'Đã hoàn ký quỹ (ghi nhận)',
    color: 'text-gray-600 bg-gray-50 border-gray-200',
    icon: <XCircle className="h-5 w-5" />,
    description: 'Công việc đã bị hủy và khoản ký quỹ được ghi nhận là hoàn lại cho người đăng việc. Không có tiền thật được chuyển.',
  },
  disputed: {
    label: 'Đang tranh chấp',
    color: 'text-red-600 bg-red-50 border-red-200',
    icon: <AlertTriangle className="h-5 w-5" />,
    description: 'Giao dịch đang được xem xét do có tranh chấp giữa hai bên.',
  },
};

function formatVND(amount: number) {
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
}

function formatTs(ts: { toDate?: () => Date; seconds?: number } | null | undefined): string {
  if (!ts) return '—';
  const date = ts?.toDate ? ts.toDate() : new Date((ts.seconds ?? 0) * 1000);
  return format(date, 'HH:mm — dd/MM/yyyy', { locale: vi });
}

export default function Payment() {
  const { id: jobId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { userProfile } = useAuthStore();

  const [payment, setPayment] = useState<Payment | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const uid = userProfile?.uid ?? '';
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!jobId) return;
    let cancelled = false;
    const load = async () => {
      const j = await getJobById(jobId);
      return { job: j, payment: j ? await getPaymentForJob(j, uid) : null };
    };
    load()
      .then((data) => {
        if (cancelled) return;
        setJob(data.job);
        setPayment(data.payment);
        setLoadError(false);
      })
      .catch((err) => {
        console.error('Error loading payment:', err);
        if (cancelled) return;
        setPayment(null);
        setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [jobId, uid, attempt]);

  const reasonError = validateDisputeReason(reason);

  const handleDispute = async () => {
    if (!job || reasonError !== null) return;
    setSubmitting(true);
    try {
      await disputePayment(job.id, reason);
      toast.success('Đã gửi báo cáo tranh chấp. Bên kia sẽ được thông báo.');
      setShowDispute(false);
      setReason('');
      setAttempt((n) => n + 1);
    } catch (err) {
      toast.error(disputeErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-[var(--color-primary)]" />
        <p className="text-sm text-[var(--color-muted-foreground)]">Đang tải...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <AlertTriangle className="mx-auto mb-4 h-12 w-12 text-gray-300" />
        <p className="mb-4 text-sm text-[var(--color-muted-foreground)]">Không tải được thông tin thanh toán.</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setAttempt((n) => n + 1);
          }}
          className="rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (!payment || !job) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <Banknote className="mx-auto mb-4 h-12 w-12 text-gray-300" />
        <h2 className="mb-2 text-xl font-bold">Chưa có thông tin thanh toán</h2>
        <p className="mb-6 text-sm text-[var(--color-muted-foreground)]">
          Bản ghi ký quỹ sẽ được tạo khi công việc chuyển sang 'đang làm' (có thể mất vài giây).
        </p>
        <Link to={`/jobs/${jobId}`} className="text-sm text-[var(--color-primary)] hover:underline">
          ← Quay lại chi tiết công việc
        </Link>
      </div>
    );
  }

  const statusInfo = STATUS_CONFIG[payment.status] ?? STATUS_CONFIG.pending;
  const isPayer = userProfile?.uid === payment.payerId;
  const isPayee = userProfile?.uid === payment.payeeId;

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      {/* Back */}
      <button
        onClick={() => navigate(-1)}
        className="mb-6 flex items-center gap-1 text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Quay lại
      </button>

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Chi tiết thanh toán</h1>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
          Công việc:{' '}
          <Link to={`/jobs/${jobId}`} className="font-medium text-[var(--color-primary)] hover:underline">
            {job.title}
          </Link>
        </p>
      </div>

      {/* Status Card */}
      <div className={`mb-6 flex items-start gap-3 rounded-xl border p-4 ${statusInfo.color}`}>
        {statusInfo.icon}
        <div>
          <p className="font-semibold">{statusInfo.label}</p>
          <p className="mt-0.5 text-sm">{statusInfo.description}</p>
          {payment.status === 'disputed' && payment.disputeReason && (
            <p className="mt-1 text-sm">Lý do: {payment.disputeReason}</p>
          )}
        </div>
      </div>

      {/* Amount breakdown */}
      <div className="mb-4 rounded-2xl border border-[var(--color-border)] bg-white p-6">
        <div className="mb-4 flex items-center gap-2 text-[var(--color-muted-foreground)]">
          <Receipt className="h-4 w-4" />
          <span className="text-sm font-semibold uppercase tracking-wide">Chi tiết giao dịch</span>
        </div>

        <div className="space-y-3">
          <div className="flex justify-between">
            <span className="text-sm text-[var(--color-muted-foreground)]">Giá trị công việc</span>
            <span className="font-semibold">{formatVND(payment.amount)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-sm text-[var(--color-muted-foreground)]">Phí nền tảng</span>
            <span className="text-sm font-medium text-red-500">−{formatVND(payment.platformFee)}</span>
          </div>
          <hr className="border-[var(--color-border)]" />
          <div className="flex justify-between">
            <span className="font-semibold">Người nhận thực nhận</span>
            <span className="text-lg font-bold text-[var(--color-primary)]">{formatVND(payment.netAmount)}</span>
          </div>
        </div>

        {payment.note && (
          <p className="mt-4 text-sm text-[var(--color-muted-foreground)] italic">Ghi chú: {payment.note}</p>
        )}
      </div>

      {/* Role info */}
      {(isPayer || isPayee) && (
        <div className="mb-4 rounded-xl border border-[var(--color-border)] bg-gray-50 p-4">
          <div className="flex items-center gap-2 text-sm">
            <Info className="h-4 w-4 text-[var(--color-muted-foreground)]" />
            <span className="text-[var(--color-muted-foreground)]">
              {isPayer
                ? 'Bạn là người đăng việc (người trả tiền). Bạn thanh toán trực tiếp cho người thực hiện; trang này chỉ ghi nhận.'
                : 'Bạn là người thực hiện (người nhận tiền). Người đăng thanh toán trực tiếp cho bạn; trang này chỉ ghi nhận.'}
            </span>
          </div>
        </div>
      )}

      {canDisputePayment(payment, userProfile?.uid) && (
        <div className="mb-4">
          {!showDispute ? (
            <button
              type="button"
              onClick={() => setShowDispute(true)}
              className="flex items-center gap-2 rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              <AlertTriangle className="h-4 w-4" />
              Báo tranh chấp
            </button>
          ) : (
            <div className="rounded-xl border border-red-200 bg-white p-4">
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={DISPUTE_REASON_MAX + 50}
                rows={4}
                placeholder="Mô tả vấn đề (10–500 ký tự)…"
                className="w-full rounded-lg border border-[var(--color-border)] p-3 text-sm"
              />
              <div className="mt-1 flex justify-between text-xs">
                <span className="text-red-600">{reason !== '' && reasonError ? reasonError : ''}</span>
                <span className="text-[var(--color-muted-foreground)]">{Array.from(reason.trim()).length}/500</span>
              </div>
              <p className="mt-2 text-xs text-[var(--color-muted-foreground)]">
                Bên kia sẽ nhận được thông báo. Bản ghi ký quỹ sẽ ở trạng thái tranh chấp cho đến khi được xử lý.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDispute(false);
                    setReason('');
                  }}
                  className="rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={submitting || reasonError !== null}
                  onClick={() => void handleDispute()}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                >
                  Gửi báo cáo
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {payment.source !== 'server' && (
        <p className="mb-4 text-sm text-[var(--color-muted-foreground)]">
          Bản ghi cũ, chưa được hệ thống xác nhận. Giao dịch tạo trước khi nâng cấp hệ thống — vui lòng liên hệ quản trị viên nếu có tranh chấp.
        </p>
      )}

      {/* Timeline */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-white p-6">
        <div className="mb-4 flex items-center gap-2 text-[var(--color-muted-foreground)]">
          <Clock className="h-4 w-4" />
          <span className="text-sm font-semibold uppercase tracking-wide">Lịch sử giao dịch</span>
        </div>

        <div className="space-y-3 text-sm">
          <div className="flex justify-between">
            <span className="text-[var(--color-muted-foreground)]">Tạo giao dịch</span>
            <span>{formatTs(payment.createdAt)}</span>
          </div>
          {payment.heldAt && (
            <div className="flex justify-between">
              <span className="text-[var(--color-muted-foreground)]">Tiền ký quỹ</span>
              <span>{formatTs(payment.heldAt)}</span>
            </div>
          )}
          {payment.releasedAt && (
            <div className="flex justify-between">
              <span className="text-[var(--color-muted-foreground)]">Tiền giải ngân</span>
              <span className="text-green-600 font-medium">{formatTs(payment.releasedAt)}</span>
            </div>
          )}
          {payment.disputedAt && (
            <div className="flex justify-between">
              <span className="text-[var(--color-muted-foreground)]">Báo tranh chấp</span>
              <span>{formatTs(payment.disputedAt)}</span>
            </div>
          )}
          {payment.refundedAt && (
            <div className="flex justify-between">
              <span className="text-[var(--color-muted-foreground)]">Tiền hoàn trả</span>
              <span>{formatTs(payment.refundedAt)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Escrow explanation */}
      <div className="mt-6 rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-700">
        <p className="font-semibold mb-1">🔒 Cơ chế Ký quỹ (Escrow)</p>
        <p>
          Hiện tại đây chỉ là sổ ghi nhận: UniJob chưa kết nối cổng thanh toán nên không thu, giữ hay
          chuyển tiền. Bản ghi được tạo khi người đăng chấp nhận ứng viên và chuyển sang giải ngân khi
          cả hai bên xác nhận hoàn thành công việc.
        </p>
      </div>
    </div>
  );
}
