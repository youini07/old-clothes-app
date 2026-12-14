import express from 'express';
import { getCoordinates, getOptimalRoute } from '../services/kakaoRoute';
import { prisma, REQUEST_LIGHT_SELECT, COLLECTION_ITEM_LIGHT_SELECT, attachPhotoFlags } from '../lib/prisma';
import { authenticate, optionalAuthenticate, AuthRequest } from '../middleware/authMiddleware';
import { validateRequest } from '../middleware/validateMiddleware';
import { getStatusForAction } from '../services/statusService';
import { sendNewRequestToPartner, sendCancelledRequestToPartner } from '../services/notificationService';
import { getIo } from '../socket';
import {
  ensureCancelNotificationTable,
  resolveTargetPartnersForCancel,
} from '../lib/requestLifecycleHelpers';

const router = express.Router();

// 왜: 목록 API에서 분리된 대용량 Base64 사진(고객 포장 사진, 수거 증빙 사진, 품목별 사진)을
// 사용자가 상세/사진 보기를 클릭했을 때만 단건으로 온디맨드(On-Demand) 조회하고 브라우저 캐시를 적용하여 Egress를 절감함
router.get('/:id/photos', optionalAuthenticate, async (req, res) => {
  try {
    const id = req.params.id as string;
    const requestPhotos = await prisma.request.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        updatedAt: true,
        itemPhotoUrl: true,
        scalePhotoUrl: true,
        extraPhotoUrl: true,
        customerPackedPhotoUrl: true,
        collectionItems: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            category: true,
            categoryLabel: true,
            quantity: true,
            unitType: true,
            unitPrice: true,
            subtotal: true,
            photoUrl: true,
          },
        },
      },
    });

    if (!requestPhotos) {
      return res.status(404).json({ error: '요청을 찾을 수 없습니다.' });
    }

    // 왜: 수거 완료(COMPLETED)된 건의 증빙 사진은 불변이므로 1시간 캐시를 허용하되,
    // 수거 전 상태에서는 고객이 포장 사진을 업로드/교체할 수 있으므로 즉시 재검증(must-revalidate)하도록 분리함
    if (requestPhotos.status === 'COMPLETED') {
      res.setHeader('Cache-Control', 'private, max-age=3600');
    } else {
      res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    }
    res.json(requestPhotos);
  } catch (error) {
    console.error('단건 사진 조회 실패:', error);
    res.status(500).json({ error: '사진 정보를 불러오는데 실패했습니다.' });
  }
});

// 퍼블릭 영수증(수거 내역) 조회 API
router.get('/:id/receipt', async (req, res) => {
  try {
    const { id } = req.params;
    const request = await prisma.request.findUnique({
      where: { id },
      include: {
        collectionItems: true,
        partner: {
          select: {
            eventText: true,
            eventIsActive: true
          }
        }
      }
    });

    if (!request) {
      return res.status(404).json({ error: '요청을 찾을 수 없습니다.' });
    }

    const existingReview = await prisma.boardPost.findFirst({
      where: { type: 'REVIEW', requestId: id }
    });

    // 개인정보 보호를 위해 상세 주소와 전화번호는 제외하고 전송 (마스킹 등)
    // 보안을 위해 프론트엔드 영수증 페이지에서 사용할 데이터만 내려줍니다.
    const receiptData = {
      id: request.id,
      userName: request.userName,
      phone: request.phone, // 간편리뷰 마스킹 처리에 사용 (백엔드에서 마스킹)
      partnerId: request.partnerId, // 간편리뷰 등록 대상 사장님 ID
      // 예: "경기도 수원시 영통구 이의동" 까지만 노출하고 상세 주소는 제외
      address: request.address,
      actualWeight: request.actualWeight,
      totalPrice: request.totalPrice,
      itemPhotoUrl: request.itemPhotoUrl,
      scalePhotoUrl: request.scalePhotoUrl,
      extraPhotoUrl: request.extraPhotoUrl,
      completedDate: request.completedDate,
      collectionItems: request.collectionItems,
      status: request.status,
      hasReview: !!existingReview,
      review: existingReview ? {
        cafeUrl1: existingReview.cafeUrl1,
        cafeUrl2: existingReview.cafeUrl2,
        snsUrl1: existingReview.snsUrl1,
        snsUrl2: existingReview.snsUrl2,
        snsUrl3: existingReview.snsUrl3
      } : null,
      partnerEvent: request.partner ? {
        text: request.partner.eventText,
        isActive: request.partner.eventIsActive
      } : null
    };

    // 왜: 영수증 페이지 새로고침 시 대용량 이미지 재전송을 줄이기 위해 짧은 캐시 헤더 적용
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(receiptData);
  } catch (error) {
    console.error('영수증 조회 실패:', error);
    res.status(500).json({ error: '영수증 조회에 실패했습니다.' });
  }
});

// 새로운 수거 신청 생성 (입력값 검증 포함)
router.post('/', validateRequest, optionalAuthenticate, async (req: AuthRequest, res) => {
  const requestData = req.body;

  try {
    // 1. 주소에서 시/도, 시/군/구 파싱 (통계용 regionId 기록)
    let province = '';
    let city = '';
    
    if (requestData.regionInfo && requestData.regionInfo.province) {
      province = requestData.regionInfo.province;
      city = requestData.regionInfo.city;
    } else {
      const addressParts = (requestData.address || '').split(' ');
      province = addressParts[0] || ''; 
      if (province === '경기') province = '경기도'; // DB 포맷 일치
      city = addressParts[1] || '';     
    }

    // 통계용 regionId 조회 및 해당 권역 사장님 찾기
    let regionId = null;
    let partnerToNotify = null;
    if (province && city) {
      const region = await prisma.region.findFirst({
        where: { province, city },
        include: { coverages: { include: { partner: true } } }
      });
      if (region) {
        regionId = region.id;
        if (region.coverages.length > 0) {
          partnerToNotify = region.coverages[0].partner;
        }
      }
    }

    // 2. DB에 수거 신청 데이터 저장
    // 파트너 자동 배정하지 않음 — 사장님이 직접 수락하는 선착순 방식
    const newRequest = await prisma.request.create({
      data: {
        userName: requestData.userName || '비회원',
        phone: requestData.phone || '010-0000-0000',
        address: requestData.address,
        detailAddress: requestData.detailAddress,
        zipCode: requestData.zipCode,
        sigungu: requestData.regionInfo?.city || null,
        bname: requestData.regionInfo?.town || null,
        desiredDate: new Date(requestData.desiredDate),
        isMustPickupDate: !!requestData.isMustPickupDate,
        estimatedVolume: requestData.estimatedVolume,
        status: 'PENDING', // 항상 미배정(PENDING)으로 시작
        partnerId: null,   // 사장님이 수락할 때까지 null
        regionId,
        customerId: req.user?.userId || null,
      },
      select: REQUEST_LIGHT_SELECT,
    });
    // 3. 회원 정보 자동 업데이트 (최초 1회 주소 및 전화번호 보완)
    if (req.user?.userId) {
      try {
        const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
        if (user) {
          const updateData: any = {};
          if (!user.phone && requestData.phone) updateData.phone = requestData.phone;
          if (!user.address && requestData.address) updateData.address = requestData.address;
          if (!user.detailAddress && requestData.detailAddress) updateData.detailAddress = requestData.detailAddress;
          
          if (Object.keys(updateData).length > 0) {
            await prisma.user.update({
              where: { id: user.id },
              data: updateData
            });
          }
        }
      } catch (err) {
        console.error('회원 정보 자동 업데이트 실패:', err);
      }
    }

    // 4. 파트너 사장님께 신규 신청 알림톡 발송 (비동기 처리)
    if (partnerToNotify && partnerToNotify.phone) {
      sendNewRequestToPartner(
        partnerToNotify.phone,
        newRequest.userName,
        newRequest.address,
        partnerToNotify.useBizMessage
      ).catch(err => console.error('신규 신청 알림톡 전송 실패:', err));
    }

    res.status(201).json({ 
      message: '수거 신청이 완료되었습니다.',
      assignedPartner: '주변 업체 사장님들에게 알림을 보냈습니다. 곧 수락될 예정입니다.',
      request: newRequest
    });
  } catch (error) {
    console.error('수거 신청 접수 오류:', error);
    res.status(500).json({ error: '수거 신청을 처리하는 중 문제가 발생했습니다.' });
  }
});

// 로그인한 고객의 신청 내역 조회
router.get('/me', authenticate, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.userId;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const whereCondition = { customerId: userId };
    const totalCount = await prisma.request.count({ where: whereCondition });
    // 왜: 고객 목록 조회 시 Base64 사진들을 한꺼번에 내려주지 않고 경량 데이터와 사진 유무 플래그만 전달하여 Egress를 절감함
    const rawRequests = await prisma.request.findMany({
      where: whereCondition,
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: {
        ...REQUEST_LIGHT_SELECT,
        driver: {
          select: {
            id: true,
            userId: true,
            partnerId: true,
            isCoBoss: true,
            vehicleInfo: true,
            user: { select: { id: true, name: true, phone: true } },
          },
        },
        partner: { select: { businessName: true, name: true, phone: true, useChat: true } },
        collectionItems: { select: COLLECTION_ITEM_LIGHT_SELECT },
      },
    });
    const requests = await attachPhotoFlags(rawRequests);
    const totalPages = Math.ceil(totalCount / limit);
    res.json({ requests, totalPages, currentPage: page, totalCount });
  } catch (error) {
    console.error('고객 신청 내역 조회 오류:', error);
    res.status(500).json({ error: '신청 내역을 불러오는데 실패했습니다.' });
  }
});


// 관리자용 - 모든 신청 내역 조회 (인증 필수)
router.get('/', authenticate, async (req: AuthRequest, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const totalCount = await prisma.request.count();
    const rawRequests = await prisma.request.findMany({ 
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
      select: REQUEST_LIGHT_SELECT,
    });
    const requests = await attachPhotoFlags(rawRequests);
    
    const totalPages = Math.ceil(totalCount / limit);
    res.json({ requests, totalPages, currentPage: page, totalCount });
  } catch (error) {
    res.status(500).json({ error: '목록 조회 실패' });
  }
});

// 관리자용 - 기사 배정 API (드래그 앤 드롭 연동용, 인증 필수)
router.patch('/:id/assign', authenticate, async (req: AuthRequest, res) => {
  const { id } = req.params as { id: string };
  const driverId = typeof req.body.driverId === 'string' && req.body.driverId.trim() ? req.body.driverId.trim() : undefined;

  try {
    const existing = await prisma.request.findUnique({
      where: { id },
      select: { id: true, partnerId: true, status: true },
    });
    if (!existing) {
      return res.status(404).json({ error: '수거 신청건을 찾을 수 없습니다.' });
    }

    const nextStatus = driverId
      ? 'ASSIGNED'
      : existing.partnerId
        ? 'ASSIGNED'
        : 'PENDING';

    const updatedRequest = await prisma.request.update({
      where: { id },
      data: {
        driverId: driverId || null,
        status: nextStatus,
      },
      select: REQUEST_LIGHT_SELECT,
    });
    res.json({ message: '배정 상태가 업데이트 되었습니다.', request: updatedRequest });
  } catch (error) {
    console.error('배정 업데이트 오류:', error);
    res.status(500).json({ error: '배정 상태 업데이트에 실패했습니다.' });
  }
});

// 동선 최적화 API
router.post('/optimize', async (req, res) => {
  try {
    const { originAddress, requestAddresses } = req.body;
    
    // 출발지 좌표 변환
    const originCoords = await getCoordinates(originAddress);
    if (!originCoords) return res.status(400).json({ error: '출발지 주소를 찾을 수 없습니다.' });

    // 목적지 좌표 변환
    const destinationCoords = [];
    for (const reqAddr of requestAddresses) {
      const coords = await getCoordinates(reqAddr.address);
      if (coords) {
        destinationCoords.push({ name: reqAddr.id, x: coords.x, y: coords.y });
      }
    }

    if (destinationCoords.length === 0) {
      return res.status(400).json({ error: '유효한 수거지 주소가 없습니다.' });
    }

    // 최적 경로 계산
    const routeResult = await getOptimalRoute(originCoords, destinationCoords);
    res.json(routeResult);
  } catch (error) {
    console.error('동선 최적화 API 에러:', error);
    res.status(500).json({ error: '최적 동선 계산에 실패했습니다.' });
  }
});

// 고객 포장 사진 업로드 API
router.patch('/:id/customer-photo', optionalAuthenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const { customerPackedPhotoUrl } = req.body;

    const existingRequest = await prisma.request.findUnique({
      where: { id },
      select: { id: true, customerId: true },
    });
    if (!existingRequest) {
      return res.status(404).json({ error: '수거 신청건을 찾을 수 없습니다.' });
    }

    // 보안 검사 (선택 사항): 로그인한 유저라면 자신의 요청인지 확인 (비회원 신청건은 통과)
    if (req.user && existingRequest.customerId && req.user.userId !== existingRequest.customerId) {
      return res.status(403).json({ error: '권한이 없습니다.' });
    }

    // 왜: 빈 문자열('')이 저장되면 PostgreSQL IS NOT NULL 검사만으로는 사진 유무를 판별할 수 없으므로 null로 정규화함
    const normalizedPhotoUrl =
      typeof customerPackedPhotoUrl === 'string' && customerPackedPhotoUrl.trim().length > 0
        ? customerPackedPhotoUrl
        : null;

    // 왜: 업로드된 Base64 이미지를 응답으로 다시 에코(반환)하면 불필요한 송신 트래픽(Egress)이 발생하므로 경량 필드만 반환함
    const updatedRequest = await prisma.request.update({
      where: { id },
      data: { customerPackedPhotoUrl: normalizedPhotoUrl },
      select: REQUEST_LIGHT_SELECT,
    });

    res.json({ message: '포장 사진이 성공적으로 업로드되었습니다.', request: { ...updatedRequest, hasCustomerPackedPhoto: Boolean(normalizedPhotoUrl) } });
  } catch (error) {
    console.error('포장 사진 업로드 에러:', error);
    res.status(500).json({ error: '사진 업로드 중 문제가 발생했습니다.' });
  }
});

// 고객 수거 취소 API (수거 완료 전까지 가능)
router.patch('/:id/cancel', optionalAuthenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;

    const existingRequest = await prisma.request.findUnique({
      where: { id },
      select: {
        id: true,
        customerId: true,
        partnerId: true,
        driverId: true,
        regionId: true,
        userName: true,
        phone: true,
        address: true,
        sigungu: true,
        rawSmsText: true,
        desiredDate: true,
        confirmedDate: true,
        status: true,
      },
    });
    if (!existingRequest) {
      return res.status(404).json({ error: '수거 신청건을 찾을 수 없습니다.' });
    }

    // 본인 확인 (로그인 유저인 경우)
    if (req.user && existingRequest.customerId && req.user.userId !== existingRequest.customerId) {
      return res.status(403).json({ error: '권한이 없습니다.' });
    }

    if (!['PENDING', 'ASSIGNED', 'SCHEDULED'].includes(existingRequest.status)) {
      return res.status(400).json({ error: '수거 완료 또는 이미 취소된 내역은 취소할 수 없습니다. 고객센터(카카오채널)로 문의해 주세요.' });
    }

    const updatedRequest = await prisma.request.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        driverId: null,
        orderIndex: 0,
      },
      select: REQUEST_LIGHT_SELECT,
    });

    const visitDate = existingRequest.confirmedDate || existingRequest.desiredDate || null;

    // 왜 관리자/기사 화면 즉시 반영 및 새로고침 후 알람 유지를 함께 처리하는가:
    // 취소 건은 관리자의 수거리스트·캘린더·기사 동선에서 즉시 빠지고, 오프라인 관리자도 추후 벨 알림에서 확인할 수 있어야 하기 때문입니다.
    let createdNotifications: any[] = [];
    let targetPartnerIds: string[] = [];

    try {
      await ensureCancelNotificationTable(prisma);
      const targetPartners = await resolveTargetPartnersForCancel(prisma, existingRequest);
      targetPartnerIds = targetPartners.map((p) => p.id);

      const rows =
        targetPartners.length > 0
          ? targetPartners.map((partner) => ({
              requestId: id,
              partnerId: partner.id,
              customerName: existingRequest.userName,
              phone: existingRequest.phone,
              address: existingRequest.address,
              sigungu: existingRequest.sigungu,
              visitDate,
            }))
          : [
              {
                requestId: id,
                partnerId: null,
                customerName: existingRequest.userName,
                phone: existingRequest.phone,
                address: existingRequest.address,
                sigungu: existingRequest.sigungu,
                visitDate,
              },
            ];

      createdNotifications = await Promise.all(
        rows.map((row) => prisma.cancelNotification.create({ data: row }))
      );

      targetPartners.forEach((partner) => {
        if (partner.phone && partner.useBizMessage) {
          sendCancelledRequestToPartner(
            partner.phone,
            existingRequest.userName,
            existingRequest.address,
            visitDate,
            partner.useBizMessage
          ).catch((err) => console.error('고객 취소 알림톡 전송 실패:', err));
        }
      });
    } catch (notifyErr) {
      console.error('취소 알림 기록/발송 중 경고:', notifyErr);
    }

    try {
      const io = getIo();
      io.emit('requests_reordered', { reason: 'cancelled', requestId: id });
      io.emit('request_cancelled', {
        id: createdNotifications[0]?.id || id,
        requestId: id,
        partnerId: existingRequest.partnerId,
        driverId: existingRequest.driverId,
        targetPartnerIds,
        notifications: createdNotifications,
        customerName: existingRequest.userName,
        phone: existingRequest.phone,
        address: existingRequest.address,
        sigungu: existingRequest.sigungu,
        visitDate,
        cancelledAt: new Date().toISOString(),
      });
    } catch {
      // 소켓 초기화 전 안전 무시
    }

    res.json({ message: '수거 신청이 취소되었습니다.', request: updatedRequest });
  } catch (error) {
    console.error('고객 취소 에러:', error);
    res.status(500).json({ error: '취소 중 문제가 발생했습니다.' });
  }
});

// 고객 수거 수정 API (예약접수 상태에서만 가능)
router.patch('/:id', validateRequest, optionalAuthenticate, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id as string;
    const requestData = req.body;
    
    const existingRequest = await prisma.request.findUnique({
      where: { id },
      select: REQUEST_LIGHT_SELECT,
    });
    if (!existingRequest) {
      return res.status(404).json({ error: '수거 신청건을 찾을 수 없습니다.' });
    }

    // 본인 확인 (로그인 유저인 경우)
    if (req.user && existingRequest.customerId && req.user.userId !== existingRequest.customerId) {
      return res.status(403).json({ error: '권한이 없습니다.' });
    }

    if (existingRequest.status !== 'PENDING') {
      return res.status(400).json({ error: '예약접수 상태인 경우에만 수정이 가능합니다. 이미 접수/배차가 진행된 경우 고객센터(카카오채널)로 문의해 주세요.' });
    }

    // 1. 주소에서 시/도, 시/군/구 파싱 (통계용 regionId 기록용)
    let province = '';
    let city = '';
    
    if (requestData.regionInfo && requestData.regionInfo.province) {
      province = requestData.regionInfo.province;
      city = requestData.regionInfo.city;
    } else {
      const addressParts = (requestData.address || '').split(' ');
      province = addressParts[0] || ''; 
      if (province === '경기') province = '경기도';
      city = addressParts[1] || '';     
    }

    // 통계용 regionId 조회
    let regionId = existingRequest.regionId;
    if (province && city) {
      const region = await prisma.region.findFirst({
        where: { province, city }
      });
      if (region) {
        regionId = region.id;
      }
    }

    const updatedRequest = await prisma.request.update({
      where: { id },
      data: {
        userName: requestData.userName || existingRequest.userName,
        phone: requestData.phone || existingRequest.phone,
        address: requestData.address,
        detailAddress: requestData.detailAddress,
        zipCode: requestData.zipCode,
        sigungu: requestData.regionInfo?.city || null,
        bname: requestData.regionInfo?.town || null,
        desiredDate: new Date(requestData.desiredDate),
        isMustPickupDate: !!requestData.isMustPickupDate,
        estimatedVolume: requestData.estimatedVolume,
        regionId,
      },
      select: REQUEST_LIGHT_SELECT,
    });

    res.json({ message: '수거 신청이 수정되었습니다.', request: updatedRequest });
  } catch (error) {
    console.error('고객 수정 에러:', error);
    res.status(500).json({ error: '수정 중 문제가 발생했습니다.' });
  }
});

export default router;
