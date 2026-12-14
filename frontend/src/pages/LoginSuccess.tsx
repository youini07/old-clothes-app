import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useLucianToast } from '../components/lucian';

export default function LoginSuccess() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useLucianToast();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const token = params.get('token');
    const name = params.get('name');
    const role = params.get('role');

    if (token) {
      localStorage.setItem('auth_token', token);
      if (name && role) {
        localStorage.setItem('user_info', JSON.stringify({ name, role }));
      }
      const timer = setTimeout(() => {
        navigate('/status');
      }, 1500);
      return () => clearTimeout(timer);
    }

    toast.error('로그인 처리에 실패했습니다. 다시 시도해주세요.');
    navigate('/');
    return undefined;
  }, [location, navigate, toast]);

  return (
    <div className="ux min-h-screen app-bg flex items-center justify-center p-6">
      <div className="bg-white p-10 rounded-3xl shadow-xl border border-slate-200/80 text-center max-w-sm w-full">
        <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-2xl grid place-items-center mx-auto mb-4">
          <CheckCircle2 size={32} />
        </div>
        <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight mb-2">로그인 완료</h2>
        <p className="text-slate-500 font-medium text-sm leading-relaxed">
          안전하게 인증되었습니다.<br />수거 현황 화면으로 이동합니다...
        </p>
      </div>
    </div>
  );
}
