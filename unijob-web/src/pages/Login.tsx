import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '@/store/authStore';
import { loginErrorMessage } from '@/lib/loginError';
import { Briefcase, LogIn } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';

export default function Login() {
  const { login, isLoading } = useAuthStore();
  const navigate = useNavigate();

  const handleLogin = async () => {
    try {
      await login();
      toast.success('Đăng nhập thành công!');
      navigate('/dashboard');
    } catch (error: unknown) {
      console.error('Login failed:', error);
      const message = loginErrorMessage(error);
      if (message) toast.error(message);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center bg-[#f5f7fb] px-4 py-8 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-[#dfe5f0] bg-white shadow-[0_20px_60px_rgba(31,48,87,0.12)] md:grid-cols-[1.1fr_1fr]"
      >
        <div className="relative min-h-[280px] bg-slate-800 md:min-h-[560px]">
          <img
            src="https://images.unsplash.com/photo-1562774053-701939374585?auto=format&fit=crop&w=1400&q=80"
            alt="University campus"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10203f]/70 via-[#0d1f47]/35 to-transparent" />

          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-white sm:p-8">
            <div>
              <h2 className="text-3xl font-bold leading-tight">Kết nối việc làm Sinh viên</h2>
              <p className="mx-auto mt-3 max-w-md text-sm text-white/85">
                Nền tảng uy tín dành cho sinh viên Bách Khoa và doanh nghiệp.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-sm">
            <div className="mb-8 text-center">
              <div className="mb-4 inline-flex flex-col items-center gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-sm">
                  <Briefcase className="h-5 w-5" />
                </div>
                
              </div>
              <h1 className="text-xl font-semibold text-slate-900">Chào mừng trở lại!</h1>
              <p className="mt-1 text-xs text-slate-500">Vui lòng đăng nhập để tiếp tục.</p>
            </div>

            <button
              type="button"
              onClick={handleLogin}
              disabled={isLoading}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {isLoading ? 'Đang đăng nhập...' : 'Đăng nhập bằng Google'}
            </button>

            <p className="mt-6 text-center text-[11px] text-slate-400">
              Dùng tài khoản Google của trường (@hcmut.edu.vn)
            </p>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
