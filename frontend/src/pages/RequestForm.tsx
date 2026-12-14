import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import axios from 'axios';
import { ChevronLeft, MapPin, Search } from 'lucide-react';
import { loadPostcodeConstructor } from '../utils/postcode';
import {
  LucianActionButton,
  LucianFloatingField,
  LucianSmartHeader,
  LucianSwitch,
  useLucianToast,
} from '../components/lucian';

export default function RequestForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useLucianToast();
  const editMode = location.state?.editMode || false;
  const requestData = location.state?.requestData || null;
  const [userName, setUserName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [detailAddress, setDetailAddress] = useState('');
  const [zipCode, setZipCode] = useState('');
  const [estimatedWeight, setEstimatedWeight] = useState('');
  const [estimatedVolume, setEstimatedVolume] = useState('');
  const [desiredDate, setDesiredDate] = useState('');
  const [isMustPickupDate, setIsMustPickupDate] = useState(false);
  const [regionInfo, setRegionInfo] = useState({ province: '', city: '', town: '' });
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (editMode && requestData) {
      setUserName(requestData.userName || '');
      setPhone(requestData.phone || '');
      setAddress(requestData.address || '');
      setDetailAddress(requestData.detailAddress || '');
      setZipCode(requestData.zipCode || '');
      if (requestData.desiredDate) {
        setDesiredDate(requestData.desiredDate.split('T')[0]);
      }
      setIsMustPickupDate(!!requestData.isMustPickupDate);
      
      const volParts = (requestData.estimatedVolume || '').split('kg - ');
      if (volParts.length === 2) {
        setEstimatedWeight(volParts[0]);
        setEstimatedVolume(volParts[1]);
      } else {
        setEstimatedVolume(requestData.estimatedVolume || '');
      }
    } else {
      const token = localStorage.getItem('auth_token');
      if (token) {
        axios.get(`${import.meta.env.VITE_API_URL}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        })
        .then(res => {
          if (res.data.user.name) setUserName(res.data.user.name);
          if (res.data.user.phone) setPhone(res.data.user.phone);
          if (res.data.user.address) setAddress(res.data.user.address);
          if (res.data.user.detailAddress) setDetailAddress(res.data.user.detailAddress);
          if (res.data.user.zipCode) setZipCode(res.data.user.zipCode);
        })
        .catch(err => console.error('사용자 정보 불러오기 실패:', err));
      }
    }
  }, [editMode, requestData]);

  const handleAddressSearch = async () => {
    try {
      const Postcode = await loadPostcodeConstructor();
      new Postcode({
        oncomplete: function(data: any) {
          if (!data.address.startsWith('경기')) {
            toast.warn('현재 수거 가능 지역은 경기도 수원, 화성(만세구 제외), 용인, 오산, 성남, 광주입니다.');
            return;
          }
          // 왜 만세구를 체크하는가: 화성시 중 만세구 권역은 수거 제외 구역이므로 주소 선택 단계에서 사전 안내합니다.
          if (data.address.includes('만세구') || (data.sigungu && data.sigungu.includes('만세구'))) {
            toast.warn('죄송합니다. 화성시 만세구 지역은 현재 수거 제외 구역입니다.');
            return;
          }
          setAddress(data.address);
          setZipCode(data.zonecode);
          
          let provinceName = data.sido;
          if (provinceName === '경기') provinceName = '경기도';
          
          setRegionInfo({
            province: provinceName,
            city: data.sigungu,
            town: data.bname || data.bname1 || ''
          });
        }
      }).open();
    } catch (error) {
      console.error('주소 검색 호출 실패:', error);
      toast.error('주소 검색 서비스를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setIsLoading(true);

    try {
      const token = localStorage.getItem('auth_token');
      const payload = {
        userName,
        phone,
        address,
        detailAddress,
        zipCode: zipCode || '00000',
        desiredDate,
        isMustPickupDate,
        estimatedVolume: estimatedWeight ? `${estimatedWeight}kg - ${estimatedVolume}` : estimatedVolume,
        regionInfo
      };

      let response;
      if (editMode && requestData) {
        response = await axios.patch(`${import.meta.env.VITE_API_URL}/requests/${requestData.id}`, payload, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
      } else {
        response = await axios.post(`${import.meta.env.VITE_API_URL}/requests`, payload, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
      }
      toast.success(response.data.message || (editMode ? '수거 신청이 수정되었습니다.' : '수거 신청이 완료되었습니다.'));
      navigate('/status');
    } catch (error) {
      console.error(error);
      toast.error(editMode ? '수정 중 오류가 발생했습니다. 다시 시도해주세요.' : '신청 중 오류가 발생했습니다. 다시 시도해주세요.');
      setIsLoading(false);
    }
  };

  return (
    <div className="ux min-h-screen app-bg pb-20">
      <LucianSmartHeader>
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/status')}
            className="inline-flex items-center gap-1 text-sm font-bold text-slate-600 hover:text-slate-900"
          >
            <ChevronLeft size={18} />
            돌아가기
          </button>
          <span className="text-sm font-extrabold text-slate-900">
            {editMode ? '수거 신청 수정' : '헌옷 수거 신청'}
          </span>
          <span className="w-14" aria-hidden="true" />
        </div>
      </LucianSmartHeader>

      <div className="max-w-lg mx-auto px-4 pt-6">
        <div className="bg-white rounded-3xl shadow-sm border border-slate-200/80 p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">
              {editMode ? '수거 신청 정보 수정' : '간편 헌옷 수거 신청'}
            </h1>
            <p className="text-sm text-slate-500 mt-1">방문하실 주소와 희망 일정을 입력해 주세요.</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <LucianFloatingField
              label="이름"
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              required
            />

            <LucianFloatingField
              label="연락처 (010-0000-0000)"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
            />

            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-blue-50 px-3 py-2.5 rounded-xl border border-blue-100">
                <MapPin size={14} className="shrink-0" />
                <span>수거 가능 지역: 수원 · 화성(만세구 제외) · 용인 · 오산 · 성남 · 광주</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={zipCode}
                  placeholder="우편번호"
                  className="w-1/3 px-4 py-3.5 bg-slate-100 border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 ux-num focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddressSearch}
                  className="w-2/3 px-4 py-3.5 text-sm font-bold text-white bg-slate-900 rounded-xl hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Search size={15} />
                  주소 찾기
                </button>
              </div>
              <input
                type="text"
                readOnly
                value={address}
                placeholder="기본 주소"
                className="w-full px-4 py-3.5 bg-slate-100 border border-slate-200 rounded-xl text-sm font-medium text-slate-800 focus:outline-none"
              />
              <LucianFloatingField
                label="상세 주소 (동·호수 등)"
                type="text"
                value={detailAddress}
                onChange={(e) => setDetailAddress(e.target.value)}
                required
              />
            </div>

            <div className="space-y-3 pt-1">
              <LucianFloatingField
                label="예상 무게 (옷·가방·신발 합산 kg)"
                type="number"
                value={estimatedWeight}
                onChange={(e) => setEstimatedWeight(e.target.value)}
                error={estimatedWeight !== '' && Number(estimatedWeight) < 20 ? '헌옷 + 가방 + 신발 합산 20kg 이상부터 수거 가능합니다.' : undefined}
                valid={estimatedWeight !== '' && Number(estimatedWeight) >= 20}
                required
              />
              <div className="bg-slate-50 border border-slate-200/80 text-slate-700 px-4 py-3 rounded-xl text-xs font-medium space-y-1 leading-relaxed">
                <p className="font-bold text-slate-800">최소 수거 기준: 헌옷 + 가방 + 신발 합산 20kg 이상</p>
                <p>• 책·후라이팬·냄비류는 별도 품목으로 20kg 합산에서 제외됩니다.</p>
                <p className="text-rose-600 font-semibold">• 겨울부츠는 수거 불가 품목입니다.</p>
              </div>
              <textarea
                value={estimatedVolume}
                onChange={(e) => setEstimatedVolume(e.target.value)}
                placeholder="상세 품목 메모 (예: 옷·신발·가방 20kg 외 헌책 1박스, 후라이팬 2개)"
                className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none h-20 resize-none text-sm"
              />
            </div>

            <div className="space-y-3 pt-1">
              <LucianFloatingField
                label="수거 희망일"
                type="date"
                value={desiredDate}
                onChange={(e) => setDesiredDate(e.target.value)}
                required
              />
              <div className="flex items-start justify-between gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                <label htmlFor="must-pickup-switch" className="text-xs leading-relaxed flex-1 cursor-pointer select-none">
                  <span className="font-bold text-slate-800 block mb-0.5">이삿날 등 지정일 필수 수거</span>
                  <span className="text-slate-500">해당 날짜 방문이 꼭 필요한 경우에만 켜주세요.</span>
                </label>
                <LucianSwitch id="must-pickup-switch" checked={isMustPickupDate} onChange={setIsMustPickupDate} />
              </div>
              {isMustPickupDate && (
                <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-xl text-xs font-medium leading-relaxed">
                  필수 수거 선택 시 배차 일정을 위해 접수 후 <b>카카오톡 채널 또는 앱 메시지</b>로도 안내를 남겨주세요.
                </div>
              )}
            </div>

            <LucianActionButton
              type="submit"
              loading={isLoading}
              loadingText="수거 접수 중..."
              disabled={isLoading || (estimatedWeight !== '' && Number(estimatedWeight) < 20)}
              className="w-full"
            >
              {editMode ? '신청 수정 저장하기' : '수거 신청 완료하기'}
            </LucianActionButton>
          </form>
        </div>
      </div>
    </div>
  );
}
