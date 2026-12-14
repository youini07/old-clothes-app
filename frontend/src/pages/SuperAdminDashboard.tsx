import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import * as XLSX from 'xlsx';
import MapRegionSelector from '../components/MapRegionSelector';
import Spinner from '../components/Spinner';
import SuperAdminSmsAiModal from '../components/SuperAdminSmsAiModal';
import {
  LucianCopyButton,
  LucianSkeletonCard,
  LucianSlidingTabs,
  useLucianToast,
} from '../components/lucian';

interface Partner {
  id: string;
  businessName: string;
  ownerName: string;
  phone: string;
  isApproved: boolean;
  regions: { regionId: string; province: string; city: string; town?: string }[];
  useBizMessage: boolean;
  useChat?: boolean;
}

export default function SuperAdminDashboard() {
  const navigate = useNavigate();
  const toast = useLucianToast();
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(!!localStorage.getItem('superadmin_token'));
  const [authToken, setAuthToken] = useState<string | null>(localStorage.getItem('superadmin_token'));
  const [deletingRegionId, setDeletingRegionId] = useState<string | null>(null);

  // 파트너 등록 모달 상태
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    businessName: '',
    province: '',
    city: '',
    dong: ''
  });

  // 권역 관리 모달 상태
  const [selectedPartnerForRegion, setSelectedPartnerForRegion] = useState<Partner | null>(null);
  const [newRegionData, setNewRegionData] = useState({ province: '', city: '', dong: '' });

  // 모니터링 탭 상태
  const [activeView, setActiveView] = useState<'partners' | 'monitoring' | 'accounts' | 'customers'>('partners');
  const [monitoring, setMonitoring] = useState<any>(null);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  
  // 계정 관리(생성/삭제) 상태
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [accountFormData, setAccountFormData] = useState({
    name: '',
    phone: '',
    email: '',
    role: 'PARTNER', // PARTNER or DRIVER
    businessName: '',
    password: '',
    partnerId: '' // 기사 생성 시 선택
  });

  // 계정 관리 탭 상태 (partner vs driver vs trash)
  const [accountTab, setAccountTab] = useState<'partner' | 'driver' | 'trash'>('partner');
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isSmsAiModalOpen, setIsSmsAiModalOpen] = useState(false);
  const [currentDeletePassword, setCurrentDeletePassword] = useState('');
  const [newDeletePassword, setNewDeletePassword] = useState('');
  
  // 고객 DB 탭 상태
  const [customers, setCustomers] = useState<any[]>([]);
  const [selectedCustomerRequests, setSelectedCustomerRequests] = useState<any[]>([]);
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');

  const filteredCustomers = customers.filter(c => {
    const term = customerSearchTerm.toLowerCase();
    const cleanTerm = term.replace(/-/g, '');
    const matchName = c.name && c.name.toLowerCase().includes(term);
    const cleanPhone = c.phone ? c.phone.replace(/-/g, '') : '';
    const matchPhone = cleanPhone && cleanPhone.includes(cleanTerm);
    const matchAddress = c.address && c.address.includes(term);
    return matchName || matchPhone || matchAddress;
  });

  useEffect(() => {
    if (authToken) {
      fetchPartners();
      fetchMonitoring();
      fetchAccounts();
      fetchCustomers();
    } else {
      navigate('/login');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken, navigate]);

  async function fetchMonitoring() {
    try {
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/monitoring`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setMonitoring(res.data);
    } catch (error) {
      console.error('모니터링 데이터 조회 실패:', error);
    }
  }

  async function fetchAccounts() {
    try {
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/super/accounts`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setAccounts(res.data);
    } catch (error) {
      console.error('계정 목록 조회 실패:', error);
    }
  }

  async function fetchCustomers() {
    setLoadingCustomers(true);
    try {
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/super/customers`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setCustomers(res.data);
    } catch (error) {
      console.error('고객 목록 조회 실패:', error);
    } finally {
      setLoadingCustomers(false);
    }
  }

  const handleExportExcel = () => {
    if (filteredCustomers.length === 0) return alert('다운로드할 데이터가 없습니다.');
    
    // 엑셀에 들어갈 데이터 형태로 변환
    const excelData = filteredCustomers.map(c => ({
      '구분': c.isAppUser ? '앱 신청' : '직접 입력',
      '고객명': c.name || '-',
      '전화번호': c.phone || '-',
      '주소': `${c.address || ''} ${c.detailAddress || ''}`.trim(),
      '가입/최초신청': c.firstRequestDate ? new Date(c.firstRequestDate).toLocaleDateString() : '-',
      '최근 수거일': c.recentCompletedDate ? new Date(c.recentCompletedDate).toLocaleDateString() : '-',
      '수거 횟수': `${c.requestCount || 0}회`
    }));

    const worksheet = XLSX.utils.json_to_sheet(excelData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '고객DB');
    
    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `고객DB_${dateStr}.xlsx`);
  };

  async function handleViewCustomerRequests(phone: string) {
    if (!phone) return alert('전화번호 정보가 없어 조회할 수 없습니다.');
    try {
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/super/customers/${phone}/requests`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setSelectedCustomerRequests(res.data);
      setIsCustomerModalOpen(true);
    } catch (error) {
      console.error('고객 수거 내역 조회 실패:', error);
      alert('상세 내역을 불러오는데 실패했습니다.');
    }
  }

  const handleImpersonate = async (userId: string) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    try {
      const res = await axios.post(`${import.meta.env.VITE_API_URL}/admin/super/impersonate`, { userId }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const { token, role, user } = res.data;
      
      // 대상 사용자의 범용 인증 토큰과 정보를 덮어씌움 (슈퍼관리자 세션은 superadmin_token으로 유지됨)
      localStorage.setItem('auth_token', token);
      localStorage.setItem('user_info', JSON.stringify(user));
      
      if (role === 'PARTNER') {
        localStorage.setItem('admin_token', token);
        window.open('/admin', '_blank'); // 새 탭으로 여는 것이 편함
      } else if (role === 'DRIVER') {
        localStorage.setItem('driver_token', token);
        if (user.isCoBoss) {
          localStorage.setItem('admin_token', token);
        }
        window.open('/driver', '_blank');
      }
    } catch (error) {
      console.error(error);
      alert('간편 로그인 중 오류가 발생했습니다.');
    }
  }

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return alert('로그인이 필요합니다.');
    
    try {
      setIsCreatingAccount(true);
      await axios.post(`${import.meta.env.VITE_API_URL}/admin/super/accounts`, accountFormData, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('계정이 성공적으로 생성되었습니다.');
      setIsAccountModalOpen(false);
      setAccountFormData({ name: '', phone: '', email: '', role: 'PARTNER', businessName: '', password: '', partnerId: '' });
      fetchAccounts();
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.error || '계정 생성 중 오류가 발생했습니다.');
    } finally {
      setIsCreatingAccount(false);
    }
  };

  const handleDeleteAccount = async (id: string, name: string) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    
    const pw = window.prompt(`[${name}] 계정을 삭제(휴지통 이동)하시겠습니까?\n삭제 비밀번호를 입력해주세요.`);
    if (pw === null) return; // 취소 버튼
    if (!pw) return alert('비밀번호를 입력해야 합니다.');

    try {
      await axios.delete(`${import.meta.env.VITE_API_URL}/admin/super/accounts/${id}?deletePassword=${pw}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('계정이 성공적으로 휴지통으로 이동되었습니다.');
      fetchAccounts();
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.error || '계정 삭제 중 오류가 발생했습니다.');
    }
  };

  const handleRestoreAccount = async (id: string, name: string) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    if (!window.confirm(`[${name}] 계정을 정상 상태로 복구하시겠습니까?`)) return;

    try {
      await axios.post(`${import.meta.env.VITE_API_URL}/admin/super/accounts/${id}/restore`, {}, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('계정이 성공적으로 복구되었습니다.');
      fetchAccounts();
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.error || '계정 복구 중 오류가 발생했습니다.');
    }
  };

  const fetchSettings = async () => {
    try {
      await axios.get(`${import.meta.env.VITE_API_URL}/admin/super/settings`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setCurrentDeletePassword('');
      setNewDeletePassword('');
      setIsSettingsModalOpen(true);
    } catch (error) {
      console.error(error);
      alert('설정 정보를 불러오는데 실패했습니다.');
    }
  };

  const handleSaveSettings = async () => {
    if (!currentDeletePassword || !newDeletePassword) return alert('비밀번호를 모두 입력해주세요.');
    try {
      await axios.put(`${import.meta.env.VITE_API_URL}/admin/super/settings`, { 
        currentPassword: currentDeletePassword, 
        newPassword: newDeletePassword 
      }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('비밀번호 설정이 저장되었습니다.');
      setIsSettingsModalOpen(false);
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.error || '설정 저장 중 오류가 발생했습니다.');
    }
  };

  const handleToggleCoBoss = async (userId: string, currentStatus: boolean) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    const confirmMessage = currentStatus 
      ? '이 기사의 공동 사장 권한을 해제하시겠습니까?' 
      : '이 기사에게 사장님 페이지 접근 권한(공동 사장)을 부여하시겠습니까?';
    if (!window.confirm(confirmMessage)) return;

    try {
      await axios.patch(`${import.meta.env.VITE_API_URL}/admin/super/accounts/${userId}/coboss`, {
        isCoBoss: !currentStatus
      }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('공동 사장 권한이 변경되었습니다.');
      fetchAccounts();
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.error || '권한 변경 중 오류가 발생했습니다.');
    }
  };

  const handleRegisterPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return alert('로그인이 필요합니다.');
    
    try {
      await axios.post(`${import.meta.env.VITE_API_URL}/admin/partners`, formData, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('파트너 등록이 완료되었습니다.');
      setIsModalOpen(false);
      setFormData({ name: '', email: '', phone: '', businessName: '', province: '', city: '', dong: '' });
      fetchPartners();
    } catch (error) {
      console.error(error);
      alert('파트너 등록 중 오류가 발생했습니다.');
    }
  };

  const handleAddRegion = async () => {
    if (!authToken || !selectedPartnerForRegion) return;
    if (!newRegionData.province || !newRegionData.city) {
      return alert('추가할 권역을 선택해주세요.');
    }

    try {
      await axios.post(`${import.meta.env.VITE_API_URL}/admin/partners/${selectedPartnerForRegion.id}/coverage`, newRegionData, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('권역이 추가되었습니다.');
      setNewRegionData({ province: '', city: '', dong: '' });
      // 낙관적 업데이트 생략 후 바로 fetch
      fetchPartners();
      
      // 모달에 보여줄 파트너 정보 갱신 (선택된 파트너를 업데이트된 정보로 변경)
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/partners`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const updatedPartners = res.data.partners;
      setPartners(updatedPartners);
      const updatedCurrent = updatedPartners.find((p: Partner) => p.id === selectedPartnerForRegion.id);
      if (updatedCurrent) setSelectedPartnerForRegion(updatedCurrent);

    } catch (error) {
      console.error(error);
      alert('권역 추가 중 오류가 발생했습니다.');
    }
  };

  const handleDeleteRegion = async (regionId: string) => {
    if (!authToken || !selectedPartnerForRegion) return;
    if (!window.confirm('해당 권역을 삭제하시겠습니까?')) return;
    setDeletingRegionId(regionId);

    try {
      await axios.delete(`${import.meta.env.VITE_API_URL}/admin/partners/${selectedPartnerForRegion.id}/coverage/${regionId}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('권역이 삭제되었습니다.');
      fetchPartners();

      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/partners`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      const updatedPartners = res.data.partners;
      setPartners(updatedPartners);
      const updatedCurrent = updatedPartners.find((p: Partner) => p.id === selectedPartnerForRegion.id);
      if (updatedCurrent) setSelectedPartnerForRegion(updatedCurrent);

    } catch (error) {
      console.error(error);
      alert('권역 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingRegionId(null);
    }
  };

  const handleDeletePartner = async (partnerId: string) => {
    if (!authToken) return;
    if (!window.confirm('정말 이 파트너를 강제 해제(삭제)하시겠습니까?\n관련된 소속 기사와 할당된 권역이 모두 함께 삭제되며, 기존 배정된 수거 건들은 미배정 상태로 돌아갑니다.')) return;
    try {
      await axios.delete(`${import.meta.env.VITE_API_URL}/admin/partners/${partnerId}`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('파트너가 성공적으로 삭제되었습니다.');
      fetchPartners();
      fetchMonitoring();
    } catch (error) {
      console.error(error);
      alert('파트너 삭제 중 오류가 발생했습니다.');
    }
  };

  async function fetchPartners() {
    try {
      setLoading(true);
      const res = await axios.get(`${import.meta.env.VITE_API_URL}/admin/partners`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      setPartners(res.data.partners || []);
    } catch (error) {
      console.error('파트너 목록 조회 실패:', error);
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        setAuthToken(null);
        localStorage.removeItem('superadmin_token');
      }
      setPartners([]);
    } finally {
      setLoading(false);
    }
  }

  const approvePartner = async (partnerId: string) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    try {
      await axios.patch(`${import.meta.env.VITE_API_URL}/admin/partners/${partnerId}/approve`, {}, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      alert('승인 완료되었습니다.');
      fetchPartners();
    } catch (error) {
      alert('승인 처리 중 오류가 발생했습니다.');
    }
  };

  const toggleBizMessage = async (partnerId: string, currentState: boolean) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    // Optimistic update for UI speed
    setPartners(prev => prev.map(p => p.id === partnerId ? { ...p, useBizMessage: !currentState } : p));
    
    try {
      await axios.patch(`${import.meta.env.VITE_API_URL}/admin/partners/${partnerId}/biz-message`, {
        useBizMessage: !currentState
      }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
    } catch (error) {
      alert('설정 변경 중 오류가 발생했습니다.');
      fetchPartners(); // rollback
    }
  };

  const toggleChat = async (partnerId: string, currentState: boolean) => {
    if (!authToken) return alert('로그인이 필요합니다.');
    // Optimistic update
    setPartners(prev => prev.map(p => p.id === partnerId ? { ...p, useChat: !currentState } : p));
    
    try {
      await axios.patch(`${import.meta.env.VITE_API_URL}/admin/partners/${partnerId}/chat`, {
        useChat: !currentState
      }, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
    } catch (error) {
      alert('설정 변경 중 오류가 발생했습니다.');
      fetchPartners(); // rollback
    }
  };

  return (
    <div className="min-h-screen app-bg p-6 md:p-12">
      <div className="max-w-7xl 2xl:max-w-[1400px] mx-auto space-y-8">
        
        {/* Header Section */}
        <div className="glass p-8 rounded-3xl flex justify-between items-center flex-wrap gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">
              슈퍼 관리자 <span className="text-gradient">컨트롤 타워</span>
            </h1>
            <p className="text-gray-500 mt-2 font-medium">전국 가맹점(파트너) 승인 및 권역 할당 현황을 관리합니다.</p>
          </div>
          <div className="flex flex-wrap gap-3 items-center">
            {authToken && (
              <button
                type="button"
                onClick={() => setIsSmsAiModalOpen(true)}
                className="flex items-center px-4 py-2 text-sm text-indigo-700 bg-indigo-50 border border-indigo-200 font-bold rounded-xl hover:bg-indigo-100 transition-all cursor-pointer"
              >
                📩 문자 AI · 전용앱 관제
              </button>
            )}
            <button 
              onClick={() => {
                localStorage.clear();
                window.location.href = '/';
              }}
              className="flex items-center px-4 py-2 text-sm text-gray-500 bg-gray-100 font-bold rounded-xl hover:bg-gray-200 transition-all"
            >
              <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7"></path></svg>
              로그아웃
            </button>
            {authToken && (
              <button 
                onClick={() => setIsModalOpen(true)}
                className="px-4 py-2 bg-gray-900 text-white font-bold rounded-xl shadow-md hover:bg-gray-800 transition-all active:scale-95"
              >
                파트너 등록하기
              </button>
            )}

            <div className="hidden md:block bg-blue-50 text-blue-700 px-4 py-2 rounded-xl font-bold">
              총 가맹점: {partners.length}개
            </div>
          </div>
        </div>
        {/* 탭 전환 (#039) */}
        <div className="mb-6 flex justify-start">
          <LucianSlidingTabs
            variant="pill"
            ariaLabel="슈퍼 관리자 메뉴"
            value={activeView}
            onChange={setActiveView}
            className="w-full sm:w-auto"
            items={[
              { id: 'partners', label: '파트너 관리', count: partners.length },
              { id: 'monitoring', label: '통합 모니터링' },
              { id: 'accounts', label: '전체 계정 로그인' },
              { id: 'customers', label: '고객 DB' },
            ]}
          />
        </div>

        {/* 모니터링 뷰 */}
        {activeView === 'monitoring' && monitoring && (
          <div className="space-y-6">
            {/* 기간별 현황 (통일된 슬레이트·블루 카드) */}
            <div className="grid grid-cols-3 gap-4">
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <p className="text-xs font-bold text-slate-500">오늘 접수</p>
                <p className="text-3xl font-black text-blue-600 mt-1 ux-num">{monitoring.period.today}<span className="text-base ml-0.5 font-bold text-slate-500">건</span></p>
              </div>
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <p className="text-xs font-bold text-slate-500">이번 주</p>
                <p className="text-3xl font-black text-slate-900 mt-1 ux-num">{monitoring.period.thisWeek}<span className="text-base ml-0.5 font-bold text-slate-500">건</span></p>
              </div>
              <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
                <p className="text-xs font-bold text-slate-500">이번 달</p>
                <p className="text-3xl font-black text-emerald-600 mt-1 ux-num">{monitoring.period.thisMonth}<span className="text-base ml-0.5 font-bold text-slate-500">건</span></p>
              </div>
            </div>

            {/* 전국 요약 */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="glass-card rounded-2xl p-5">
                <p className="text-sm text-gray-500 font-medium">전체 수거 건수</p>
                <p className="text-3xl font-extrabold text-gray-900 mt-1">{monitoring.overview.totalRequests}</p>
              </div>
              <div className="glass-card rounded-2xl p-5">
                <p className="text-sm text-gray-500 font-medium">완료 건수</p>
                <p className="text-3xl font-extrabold text-green-600 mt-1">{monitoring.overview.completedCount}</p>
              </div>
              <div className="glass-card rounded-2xl p-5">
                <p className="text-sm text-gray-500 font-medium">총 수거량</p>
                <p className="text-3xl font-extrabold text-blue-600 mt-1">{monitoring.overview.totalWeight}<span className="text-lg">kg</span></p>
              </div>
              <div className="glass-card rounded-2xl p-5">
                <p className="text-sm text-gray-500 font-medium">파트너 수</p>
                <p className="text-3xl font-extrabold text-purple-600 mt-1">{monitoring.overview.partnerCount}<span className="text-lg">개</span></p>
              </div>
            </div>

            {/* 항목별 수거 내역 (전국) */}
            {monitoring.overview.categoryStats && (
              <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
                <h3 className="text-lg font-bold text-gray-900 mb-4">📦 항목별 수거 내역 (전국 통합)</h3>
                {monitoring.overview.categoryStats.length > 0 ? (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {monitoring.overview.categoryStats.map((cat: any, i: number) => (
                      <div key={i} className="border border-gray-200 rounded-xl p-4 flex justify-between items-center bg-gray-50">
                        <div>
                          <p className="font-bold text-gray-900">{cat.categoryLabel}</p>
                          <p className="text-xs text-gray-500 mt-1">{cat.quantity}{cat.unitType === 'KG' ? 'kg' : '대'}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-extrabold text-blue-600">{cat.subtotal.toLocaleString()}원</p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 bg-gray-50 rounded-xl text-center text-gray-500 text-sm font-medium">
                    항목별 통계 기능 도입 전의 과거 데이터는 세부 내역이 표시되지 않습니다.
                  </div>
                )}
              </div>
            )}

            {/* 파트너별 성과 테이블 */}
            <div className="glass-card rounded-2xl overflow-hidden">
              <div className="p-5 border-b border-gray-100 bg-gray-50/50 flex justify-between items-center">
                <h3 className="text-lg font-bold text-gray-900">파트너별 성과 현황</h3>
                <select 
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="all">전체 기간</option>
                  {Array.from({ length: 6 }).map((_, i) => {
                    const d = new Date();
                    d.setMonth(d.getMonth() - i);
                    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                    return <option key={val} value={val}>{val}월</option>;
                  })}
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-5 py-3 text-left text-xs font-bold text-gray-500">파트너</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">총 접수(건)</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">수거량(kg)</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">수동 등록(건)</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">고객앱 신청(건)</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">완료(건)</th>
                      <th className="px-5 py-3 text-center text-xs font-bold text-gray-500">완료율</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {monitoring.partnerStats.map((p: any) => {
                      const stats = selectedMonth === 'all' 
                        ? {
                            requests: p.totalRequests,
                            weight: p.totalWeight,
                            manual: p.manualCount || 0,
                            customer: p.customerCount || 0,
                            completed: p.completedCount,
                            rate: p.completionRate
                          }
                        : {
                            requests: p.statsByMonth?.[selectedMonth]?.requests || 0,
                            weight: p.statsByMonth?.[selectedMonth]?.weight || 0,
                            manual: p.statsByMonth?.[selectedMonth]?.manual || 0,
                            customer: p.statsByMonth?.[selectedMonth]?.customer || 0,
                            completed: p.statsByMonth?.[selectedMonth]?.completed || 0,
                            rate: p.statsByMonth?.[selectedMonth]?.requests > 0 
                              ? Math.round((p.statsByMonth[selectedMonth].completed / p.statsByMonth[selectedMonth].requests) * 100) 
                              : 0
                          };

                      return (
                        <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-5 py-4 text-sm font-bold text-gray-900">{p.name}</td>
                          <td className="px-5 py-4 text-sm text-center text-gray-600">{stats.requests}</td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-blue-600">{Math.round(stats.weight * 10) / 10}</td>
                          <td className="px-5 py-4 text-sm text-center text-gray-500">{stats.manual}</td>
                          <td className="px-5 py-4 text-sm text-center text-indigo-600">{stats.customer}</td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-green-600">{stats.completed}</td>
                          <td className="px-5 py-4 text-center">
                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${stats.rate >= 80 ? 'bg-green-100 text-green-700' : stats.rate >= 50 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>{stats.rate}%</span>
                          </td>
                        </tr>
                      );
                    })}
                    {monitoring.partnerStats.length === 0 && (
                      <tr><td colSpan={7} className="px-5 py-8 text-center text-gray-400">등록된 파트너가 없습니다.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 월별 트렌드 차트 */}
            <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100">
              <h3 className="text-lg font-bold text-gray-900 mb-4">월별 수거 트렌드 (최근 6개월)</h3>
              <div className="space-y-3">
                {monitoring.monthlyTrend.map((m: any) => {
                  const maxCount = Math.max(...monitoring.monthlyTrend.map((s: any) => s.count), 1);
                  const barWidth = (m.count / maxCount) * 100;
                  return (
                    <div key={m.month} className="flex items-center gap-3">
                      <span className="text-sm font-bold text-gray-500 w-16 shrink-0">{m.month}</span>
                      <div className="flex-1 bg-gray-100 rounded-full h-8 relative overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-500 flex items-center" style={{ width: `${Math.max(barWidth, 2)}%` }}>
                          {m.count > 0 && <span className="text-[10px] font-bold text-white ml-2 whitespace-nowrap">{m.count}건 / {m.weight}kg</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 파트너 관리 뷰 */}
        {activeView === 'partners' && <>
        {/* Partners List */}
        <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100 bg-gray-50/50">
            <h2 className="text-xl font-bold text-gray-800">파트너 승인 대기 목록</h2>
          </div>
          
          {loading ? (
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <LucianSkeletonCard count={3} />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 p-6">
              {partners.map(partner => (
                <div key={partner.id} className="p-6 border border-slate-100 rounded-2xl card-hover bg-white relative overflow-hidden">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h3 className="font-bold text-lg text-slate-900">{partner.businessName}</h3>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <p className="text-sm text-slate-500 ux-num">대표: {partner.ownerName} · {partner.phone}</p>
                        {partner.phone && (
                          <LucianCopyButton
                            text={partner.phone}
                            label="번호복사"
                            ariaLabel="파트너 전화번호 복사"
                            onCopied={() => toast.success(`${partner.businessName} 연락처 복사됨`)}
                          />
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      {partner.isApproved ? (
                        <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">승인 완료</span>
                      ) : (
                        <span className="px-3 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-bold">승인 대기</span>
                      )}
                      <button 
                        onClick={() => handleDeletePartner(partner.id)}
                        className="px-3 py-1 bg-red-50 text-red-600 rounded-full text-xs font-bold border border-red-100 hover:bg-red-100 transition-colors"
                      >
                        강제해제
                      </button>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="flex justify-between items-center mb-2">
                      <p className="text-xs font-semibold text-gray-500 uppercase">할당된 권역</p>
                      <button 
                        onClick={() => setSelectedPartnerForRegion(partner)}
                        className="text-xs font-bold text-primary-600 hover:text-primary-800 bg-primary-50 px-2 py-1 rounded-md"
                      >
                        권역 관리 ⚙️
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {partner.regions.length > 0 ? (
                        partner.regions.map((r, i) => (
                          <span key={i} className="px-3 py-1 bg-gray-100 text-gray-600 rounded-lg text-xs font-medium">
                            {r.province} {r.city !== '전체' && r.city} {r.town && r.town !== '전체' && r.town}
                          </span>
                        ))
                      ) : (
                        <span className="text-sm text-gray-400 italic">아직 할당된 권역이 없습니다.</span>
                      )}
                    </div>
                  </div>

                  {!partner.isApproved ? (
                    <button 
                      onClick={() => approvePartner(partner.id)}
                      className="mt-6 w-full py-3 bg-gray-900 text-white font-bold rounded-xl hover:bg-gray-800 transition-colors"
                    >
                      승인 및 권역 할당하기
                    </button>
                  ) : (
                    <div className="mt-6 pt-4 border-t border-gray-100 flex flex-col gap-4 bg-gray-50 -mx-6 -mb-6 p-6 rounded-b-2xl">
                      <div className="flex justify-between items-center">
                        <div>
                          <p className="text-sm font-bold text-gray-800">알림톡 발송 <span className="text-primary-600 text-xs">(유료옵션)</span></p>
                          <p className="text-xs text-gray-500 mt-0.5">기사 출발 시 자동 전송</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            className="sr-only peer" 
                            checked={partner.useBizMessage}
                            onChange={() => toggleBizMessage(partner.id, partner.useBizMessage)}
                          />
                          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary-600"></div>
                        </label>
                      </div>

                      <div className="flex justify-between items-center">
                        <div>
                          <p className="text-sm font-bold text-gray-800">실시간 고객문의</p>
                          <p className="text-xs text-gray-500 mt-0.5">고객이 1:1 채팅 문의 가능</p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input 
                            type="checkbox" 
                            className="sr-only peer" 
                            checked={partner.useChat ?? true}
                            onChange={() => toggleChat(partner.id, partner.useChat ?? true)}
                          />
                          <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary-600"></div>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </>}

      {/* 계정 관리 뷰 (accounts) */}
      {activeView === 'accounts' && (() => {
        const partnerAccounts = accounts.filter(a => !a.deletedAt && a.role === 'PARTNER');
        const driverAccounts = accounts.filter(a => !a.deletedAt && a.role === 'DRIVER');
        const trashedAccounts = accounts.filter(a => !!a.deletedAt);
        
        let displayAccounts = trashedAccounts;
        if (accountTab === 'partner') displayAccounts = partnerAccounts;
        else if (accountTab === 'driver') displayAccounts = driverAccounts;

        return (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-6 border-b border-gray-100 bg-gray-50/50 flex justify-between items-center flex-wrap gap-4">
              <div>
                <h3 className="text-xl font-bold text-gray-900">계정 관리 (생성/삭제/로그인)</h3>
                <p className="text-sm text-gray-500 mt-1">계정을 강제로 생성하거나 휴지통으로 이동시킵니다.</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={fetchSettings}
                  className="px-4 py-2 bg-gray-200 text-gray-700 font-bold rounded-lg hover:bg-gray-300 transition-colors shadow-sm"
                >
                  환경설정 ⚙️
                </button>
                <button
                  onClick={() => setIsAccountModalOpen(true)}
                  className="px-4 py-2 bg-primary-600 text-white font-bold rounded-lg hover:bg-primary-700 transition-colors shadow-sm"
                >
                  + 새 계정 생성
                </button>
              </div>
            </div>

            {/* 서브 탭 */}
            <div className="flex border-b border-gray-100 bg-white">
              <button 
                onClick={() => setAccountTab('partner')}
                className={`flex-1 py-3 text-sm font-bold text-center border-b-2 transition-colors ${accountTab === 'partner' ? 'border-purple-600 text-purple-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
              >
                🏢 사장님 ({partnerAccounts.length})
              </button>
              <button 
                onClick={() => setAccountTab('driver')}
                className={`flex-1 py-3 text-sm font-bold text-center border-b-2 transition-colors ${accountTab === 'driver' ? 'border-green-600 text-green-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
              >
                🚚 기사님 ({driverAccounts.length})
              </button>
              <button 
                onClick={() => setAccountTab('trash')}
                className={`flex-1 py-3 text-sm font-bold text-center border-b-2 transition-colors ${accountTab === 'trash' ? 'border-red-500 text-red-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
              >
                🗑️ 휴지통 ({trashedAccounts.length})
              </button>
            </div>
            
            <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {displayAccounts.map(acc => (
                <div key={acc.id} className="border border-gray-200 rounded-2xl p-5 hover:shadow-md transition-all bg-white flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between items-start mb-2">
                      <span className={`px-2.5 py-1 text-xs font-bold rounded-lg ${
                        acc.role === 'PARTNER' ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'
                      }`}>
                        {acc.role === 'PARTNER' ? '🏢 사장님' : '🚚 기사님'}
                      </span>
                      <span className="text-xs text-gray-400">
                        {accountTab === 'trash' 
                          ? `삭제일: ${new Date(acc.deletedAt).toLocaleDateString()}` 
                          : `가입일: ${new Date(acc.createdAt).toLocaleDateString()}`
                        }
                      </span>
                    </div>
                    
                    <h4 className="text-lg font-extrabold text-gray-900 mt-2">
                      {acc.name} <span className="text-sm font-medium text-gray-500">({acc.businessName || '이름/상호명 없음'})</span>
                    </h4>
                    
                    <div className="mt-3 space-y-1">
                      <p className="text-sm text-gray-600 flex items-center gap-2">
                        <span className="opacity-70">📧</span> {acc.email || '이메일 없음'}
                      </p>
                      <p className="text-sm text-gray-600 flex items-center gap-2">
                        <span className="opacity-70">📞</span> {acc.phone || '연락처 없음'}
                      </p>
                      
                      {acc.role === 'DRIVER' && acc.driverProfile?.partner && (
                        <p className="text-sm text-blue-600 flex items-center gap-2 mt-2 bg-blue-50 p-2 rounded-lg font-medium">
                          <span className="opacity-70">🏢</span> 소속: {acc.driverProfile.partner.businessName} ({acc.driverProfile.partner.name})
                        </p>
                      )}
                    </div>
                  </div>
                  
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    {accountTab !== 'trash' ? (
                      <>
                        <button
                          onClick={() => handleImpersonate(acc.id)}
                          className={`${acc.role === 'DRIVER' ? 'col-span-1' : 'col-span-2 w-full'} py-2.5 bg-gray-900 text-white font-bold rounded-xl hover:bg-gray-800 transition-colors flex items-center justify-center gap-2`}
                        >
                          🚀 로그인
                        </button>
                        {acc.role === 'DRIVER' && (
                          <button
                            onClick={() => handleToggleCoBoss(acc.id, acc.driverProfile?.isCoBoss || false)}
                            className={`col-span-1 py-2.5 font-bold rounded-xl transition-colors flex items-center justify-center gap-2 ${
                              acc.driverProfile?.isCoBoss 
                                ? 'bg-purple-100 text-purple-700 hover:bg-purple-200 border border-purple-200' 
                                : 'bg-gray-100 text-gray-700 hover:bg-gray-200 border border-gray-200'
                            }`}
                          >
                            {acc.driverProfile?.isCoBoss ? '👑 공동사장 해제' : '👑 공동사장 지정'}
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteAccount(acc.id, acc.name)}
                          className="col-span-2 w-full py-2.5 bg-red-50 text-red-600 font-bold rounded-xl hover:bg-red-100 transition-colors flex items-center justify-center gap-2 mt-1"
                        >
                          🗑️ 계정 삭제
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => handleRestoreAccount(acc.id, acc.name)}
                        className="col-span-2 w-full py-2.5 bg-green-50 text-green-600 font-bold rounded-xl hover:bg-green-100 transition-colors flex items-center justify-center gap-2"
                      >
                        ♻️ 복구하기
                      </button>
                    )}
                  </div>
                </div>
              ))}
              
              {displayAccounts.length === 0 && (
                <div className="col-span-full py-12 text-center text-gray-400">
                  {accountTab === 'trash' ? '휴지통이 비어있습니다.' : '등록된 계정이 없습니다.'}
                </div>
              )}
            </div>
          </div>
        </div>
      );})()}

      {/* 고객 DB 뷰 */}
      {activeView === 'customers' && (
        <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100 bg-gray-50/50 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <h2 className="text-xl font-bold text-gray-800">고객 DB 목록 (총 {filteredCustomers.length}명)</h2>
            <div className="flex items-center gap-2 w-full md:w-auto">
              <input
                type="text"
                placeholder="고객명, 주소, 연락처(뒷4자리가능) 검색..."
                value={customerSearchTerm}
                onChange={(e) => setCustomerSearchTerm(e.target.value)}
                className="w-full md:w-64 px-4 py-2 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary-500 text-sm shadow-sm"
              />
              <button onClick={handleExportExcel} className="text-sm px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 transition-colors font-semibold shadow-sm whitespace-nowrap">엑셀 다운로드</button>
              <button onClick={fetchCustomers} className="text-sm px-4 py-2 bg-gray-200 rounded-xl hover:bg-gray-300 transition-colors font-semibold shadow-sm whitespace-nowrap">새로고침</button>
            </div>
          </div>
          
          {loadingCustomers ? (
            <div className="p-12 text-center text-gray-400 font-medium">데이터 불러오는 중...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-gray-50/80 border-b border-gray-100">
                  <tr>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 whitespace-nowrap">구분</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 whitespace-nowrap">고객명</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 whitespace-nowrap">전화번호</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500">주소</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 whitespace-nowrap">가입/최초신청</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 text-center whitespace-nowrap">최근 수거일</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 text-center whitespace-nowrap">수거 횟수</th>
                    <th className="px-5 py-4 text-sm font-semibold text-gray-500 text-center whitespace-nowrap">상세보기</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-12 text-center text-gray-400 font-medium">검색 결과가 없습니다.</td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c, i) => (
                      <tr key={i} className="hover:bg-gray-50/50 transition-colors">
                      <td className="px-5 py-4 whitespace-nowrap">
                        {c.isAppUser ? (
                          <span className="px-2 py-1 bg-green-100 text-green-700 rounded-md text-xs font-bold">앱 신청</span>
                        ) : (
                          <span className="px-2 py-1 bg-gray-100 text-gray-600 rounded-md text-xs font-bold">직접 입력</span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-sm font-bold text-gray-900 whitespace-nowrap">{c.name || '-'}</td>
                      <td className="px-5 py-4 text-sm text-gray-600 whitespace-nowrap">{c.phone || '-'}</td>
                      <td className="px-5 py-4 text-sm text-gray-600 truncate max-w-[250px]" title={`${c.address || ''} ${c.detailAddress || ''}`}>
                        {c.address} {c.detailAddress}
                      </td>
                      <td className="px-5 py-4 text-sm text-gray-500 whitespace-nowrap">
                        {c.firstRequestDate ? new Date(c.firstRequestDate).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-5 py-4 text-sm text-center text-gray-600 whitespace-nowrap">
                        {c.recentCompletedDate ? new Date(c.recentCompletedDate).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-5 py-4 text-sm text-center font-bold text-blue-600 whitespace-nowrap">
                        {c.requestCount}회
                      </td>
                      <td className="px-5 py-4 text-center whitespace-nowrap">
                        <button 
                          onClick={() => handleViewCustomerRequests(c.phone)}
                          className="px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md text-xs font-bold transition-colors shadow-sm"
                        >
                          상세보기
                        </button>
                      </td>
                    </tr>
                  )))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      </div>

      {/* Partner Registration Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
            <button 
              onClick={() => setIsModalOpen(false)}
              className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors"
            >
              ✕
            </button>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">신규 파트너 등록</h2>
            
            <form onSubmit={handleRegisterPartner} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">상호명</label>
                  <input required type="text" value={formData.businessName} onChange={e => setFormData({...formData, businessName: e.target.value})} className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="예: 강남 헌옷수거" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">대표자명</label>
                  <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="예: 홍길동" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">이메일 (로그인 ID 겸용)</label>
                <input required type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="example@email.com" />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">연락처</label>
                <input required type="tel" value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="010-0000-0000" />
              </div>

              <div className="pt-4 border-t border-gray-100">
                <p className="text-sm font-bold text-gray-800 mb-3">할당 권역 설정 (지도에서 선택)</p>
                <MapRegionSelector 
                  onRegionSelect={(info) => setFormData({...formData, province: info.province, city: info.city, dong: info.town})}
                />
                
                {/* 선택 결과 요약 표시 */}
                {formData.province && (
                  <div className="mt-4 p-3 bg-blue-50 text-blue-800 rounded-xl text-sm font-semibold flex justify-between items-center">
                    <span>
                      선택됨: {formData.province} {formData.city && formData.city !== '전체' ? `> ${formData.city}` : ''} {formData.dong && formData.dong !== '전체' ? `> ${formData.dong}` : ''}
                    </span>
                    {(formData.province && formData.city && formData.dong) && (
                      <span className="text-xs bg-blue-600 text-white px-2 py-1 rounded-md">선택 완료</span>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-6">
                <button 
                  type="submit" 
                  disabled={!formData.province || !formData.city}
                  className={`w-full py-4 font-bold rounded-xl shadow-lg transition-colors
                    ${(!formData.province || !formData.city) 
                      ? 'bg-gray-300 text-gray-500 cursor-not-allowed shadow-none' 
                      : 'bg-primary-600 text-white hover:bg-primary-700 shadow-primary-500/30'
                    }
                  `}
                >
                  파트너 등록 완료하기
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 고객 상세 수거 내역 모달 */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-4xl w-full shadow-2xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
            <button 
              onClick={() => setIsCustomerModalOpen(false)}
              className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors text-2xl font-bold"
            >
              ✕
            </button>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">고객 상세 수거 내역</h2>
            
            {selectedCustomerRequests.length === 0 ? (
              <div className="text-center text-gray-500 py-10">수거 내역이 없습니다.</div>
            ) : (
              <div className="space-y-4">
                {selectedCustomerRequests.map((req, i) => (
                  <div key={i} className="border border-gray-100 rounded-2xl p-5 shadow-sm hover:shadow-md transition-shadow bg-white">
                    <div className="flex flex-wrap justify-between items-center mb-4 gap-2">
                      <div className="flex items-center">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold mr-3 shadow-sm
                          ${req.status === 'COMPLETED' ? 'bg-green-100 text-green-700 border border-green-200' :
                            req.status === 'PENDING' ? 'bg-yellow-100 text-yellow-700 border border-yellow-200' :
                            req.status === 'ASSIGNED' ? 'bg-blue-100 text-blue-700 border border-blue-200' :
                            req.status === 'DRIVER_ASSIGNED' ? 'bg-indigo-100 text-indigo-700 border border-indigo-200' :
                            req.status === 'CANCELLED' ? 'bg-red-100 text-red-700 border border-red-200' :
                            'bg-gray-100 text-gray-700 border border-gray-200'}`}
                        >
                          {req.status === 'COMPLETED' ? '수거완료' : 
                           req.status === 'PENDING' ? '대기중' : 
                           req.status === 'ASSIGNED' ? '배정됨' : 
                           req.status === 'DRIVER_ASSIGNED' ? '기사 배정' : 
                           req.status === 'CANCELLED' ? '취소됨' : req.status}
                        </span>
                        <span className="text-sm font-semibold text-gray-500">신청일: {new Date(req.createdAt).toLocaleString()}</span>
                      </div>
                      <div className="text-lg font-extrabold text-blue-600 bg-blue-50 px-4 py-1 rounded-xl border border-blue-100">
                        총 {req.totalPrice ? req.totalPrice.toLocaleString() : 0}원
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm mb-4 bg-gray-50/80 p-4 rounded-xl border border-gray-100">
                      <div>
                        <span className="text-gray-400 font-semibold block text-xs mb-1">수거지</span>
                        <span className="font-bold text-gray-800">{req.address} <span className="font-medium text-gray-600">{req.detailAddress}</span></span>
                      </div>
                      <div>
                        <span className="text-gray-400 font-semibold block text-xs mb-1">담당 파트너</span>
                        <span className="font-bold text-gray-800">{req.partner ? req.partner.businessName : <span className="text-red-400 font-medium">미배정</span>}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 font-semibold block text-xs mb-1">담당 기사</span>
                        <span className="font-bold text-gray-800">{req.driver?.user?.name || <span className="text-gray-400 font-medium">미배정</span>}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 font-semibold block text-xs mb-1">완료 일시</span>
                        <span className="font-bold text-gray-800">{req.completedDate ? new Date(req.completedDate).toLocaleString() : <span className="text-gray-400 font-medium">-</span>}</span>
                      </div>
                    </div>
                    
                    {req.collectionItems && req.collectionItems.length > 0 && (
                      <div className="pt-2 border-t border-gray-100">
                        <p className="text-xs font-bold text-gray-400 mb-2 uppercase tracking-wider">상세 품목 및 정산내역</p>
                        <div className="flex flex-wrap gap-2">
                          {req.collectionItems.map((item: any, idx: number) => (
                            <div key={idx} className="bg-white border border-gray-200 px-3 py-2 rounded-lg text-sm text-gray-700 shadow-sm flex items-center">
                              <span className="font-bold mr-3">{item.categoryLabel}</span>
                              <span className="text-gray-500 text-xs mr-3 font-medium bg-gray-100 px-2 py-0.5 rounded-md">{item.quantity}{item.unitType === 'KG' ? 'kg' : '대'}</span>
                              <span className="font-bold text-blue-600 ml-auto">{item.subtotal.toLocaleString()}원</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Partner Region Management Modal */}
      {selectedPartnerForRegion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-2xl w-full shadow-2xl relative max-h-[90vh] overflow-y-auto custom-scrollbar">
            <button 
              onClick={() => {
                setSelectedPartnerForRegion(null);
                setNewRegionData({ province: '', city: '', dong: '' });
              }}
              className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors"
            >
              ✕
            </button>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{selectedPartnerForRegion.businessName} 권역 관리</h2>
            <p className="text-sm text-gray-500 mb-6">현재 할당된 권역을 삭제하거나, 새로운 권역을 추가할 수 있습니다.</p>

            <div className="mb-8">
              <h3 className="text-sm font-bold text-gray-800 mb-3 border-b pb-2">현재 할당된 권역 리스트</h3>
              <div className="flex flex-wrap gap-2">
                {selectedPartnerForRegion.regions.length > 0 ? (
                  selectedPartnerForRegion.regions.map((r, i) => (
                    <div key={i} className="flex items-center bg-blue-50 text-blue-800 rounded-lg overflow-hidden border border-blue-100">
                      <span className="px-3 py-2 text-sm font-medium">
                        {r.province} {r.city !== '전체' && r.city} {r.town && r.town !== '전체' && r.town}
                      </span>
                      <button 
                        onClick={() => handleDeleteRegion(r.regionId)}
                        disabled={deletingRegionId === r.regionId}
                        className="text-red-500 hover:text-red-700 text-sm font-bold flex items-center gap-1 disabled:opacity-50 px-3 py-2 bg-blue-100 transition-colors"
                      >
                        {deletingRegionId === r.regionId && <Spinner className="w-3 h-3 text-red-500" />}
                        {deletingRegionId === r.regionId ? '삭제중' : '✕'}
                      </button>
                    </div>
                  ))
                ) : (
                  <span className="text-sm text-gray-400 italic">할당된 권역이 없습니다.</span>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-bold text-gray-800 mb-3 border-b pb-2">새로운 권역 추가하기</h3>
              <MapRegionSelector 
                onRegionSelect={(info) => setNewRegionData({ province: info.province, city: info.city, dong: info.town })}
              />
              
              {newRegionData.province && (
                <div className="mt-4 p-4 bg-gray-50 rounded-xl border border-gray-200 flex justify-between items-center">
                  <span className="text-sm font-bold text-gray-700">
                    추가할 지역: <span className="text-primary-600">{newRegionData.province} {newRegionData.city !== '전체' && newRegionData.city} {newRegionData.dong !== '전체' && newRegionData.dong}</span>
                  </span>
                  <button 
                    onClick={handleAddRegion}
                    disabled={!newRegionData.province || !newRegionData.city}
                    className={`px-4 py-2 font-bold rounded-lg transition-colors
                      ${(!newRegionData.province || !newRegionData.city) 
                        ? 'bg-gray-300 text-gray-500 cursor-not-allowed' 
                        : 'bg-primary-600 text-white hover:bg-primary-700 shadow-md'
                      }
                    `}
                  >
                    추가하기
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 계정 생성 모달 */}
      {isAccountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative">
            <button 
              onClick={() => setIsAccountModalOpen(false)}
              className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors"
            >
              ✕
            </button>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">새 계정 강제 생성</h2>
            
            <form onSubmit={handleCreateAccount} className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">이름 <span className="text-red-500">*</span></label>
                <input required type="text" value={accountFormData.name} onChange={e => setAccountFormData({...accountFormData, name: e.target.value})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="홍길동" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">연락처 <span className="text-red-500">*</span></label>
                <input required type="text" value={accountFormData.phone} onChange={e => setAccountFormData({...accountFormData, phone: e.target.value})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="010-0000-0000" />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">역할 <span className="text-red-500">*</span></label>
                <select value={accountFormData.role} onChange={e => setAccountFormData({...accountFormData, role: e.target.value, partnerId: ''})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500">
                  <option value="PARTNER">사장님 (파트너)</option>
                  <option value="DRIVER">기사님 (드라이버)</option>
                </select>
              </div>
              
              {accountFormData.role === 'PARTNER' && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">상호명</label>
                  <input type="text" value={accountFormData.businessName} onChange={e => setAccountFormData({...accountFormData, businessName: e.target.value})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="상호명 입력" />
                </div>
              )}

              {accountFormData.role === 'DRIVER' && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1">소속 파트너 선택 <span className="text-red-500">*</span></label>
                  <select required value={accountFormData.partnerId} onChange={e => setAccountFormData({...accountFormData, partnerId: e.target.value})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500">
                    <option value="">소속될 파트너를 선택하세요</option>
                    {partners.map(p => (
                      <option key={p.id} value={p.id}>{p.businessName} ({p.ownerName})</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">비밀번호 (선택)</label>
                <input type="text" value={accountFormData.password} onChange={e => setAccountFormData({...accountFormData, password: e.target.value})} className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" placeholder="미입력 시 연락처로 기본설정" />
              </div>

              <div className="pt-4">
                <button 
                  type="submit" 
                  disabled={isCreatingAccount}
                  className="w-full py-4 bg-primary-600 text-white font-bold rounded-xl hover:bg-primary-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {isCreatingAccount ? '생성 중...' : '계정 생성 완료하기'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 환경설정 모달 */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/50 backdrop-blur-sm">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-sm w-full shadow-2xl relative">
            <button 
              onClick={() => setIsSettingsModalOpen(false)}
              className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors"
            >
              ✕
            </button>
            <h2 className="text-2xl font-bold text-gray-900 mb-6">환경설정 ⚙️</h2>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">현재 삭제 비밀번호</label>
                <input 
                  type="password" 
                  value={currentDeletePassword} 
                  onChange={e => setCurrentDeletePassword(e.target.value)} 
                  className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" 
                  placeholder="현재 비밀번호 입력" 
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1">새 삭제 비밀번호</label>
                <input 
                  type="password" 
                  value={newDeletePassword} 
                  onChange={e => setNewDeletePassword(e.target.value)} 
                  className="w-full px-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary-500" 
                  placeholder="새 비밀번호 입력" 
                />
                <p className="text-xs text-gray-500 mt-2">
                  계정 삭제 시 입력해야 하는 마스터 비밀번호입니다. 유출되지 않도록 주의하세요.
                </p>
              </div>
              
              <div className="pt-4">
                <button 
                  onClick={handleSaveSettings}
                  className="w-full py-3 bg-gray-900 text-white font-bold rounded-xl hover:bg-gray-800 transition-colors flex items-center justify-center gap-2"
                >
                  저장하기
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <SuperAdminSmsAiModal
        isOpen={isSmsAiModalOpen}
        onClose={() => setIsSmsAiModalOpen(false)}
        authToken={authToken}
      />
    </div>
  );
}
