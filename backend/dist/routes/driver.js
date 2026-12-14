"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRICE_TABLE = void 0;
const express_1 = __importDefault(require("express"));
const prisma_1 = require("../lib/prisma");
const authMiddleware_1 = require("../middleware/authMiddleware");
const kakaoRoute_1 = require("../services/kakaoRoute");
const notificationService_1 = require("../services/notificationService");
const statusService_1 = require("../services/statusService");
const socket_1 = require("../socket");
// 왜 별도 안전 헬퍼로 분리하는가:
// 기사 앱에서 수거 완료·출발·동선 변경 시 사장님 대시보드 화면도 즉시 갱신되도록 브로드캐스트하되,
// 소켓 미초기화 등 예외 상황에서도 본연의 API 응답이 절대 실패하지 않도록 방어함
function emitRequestsUpdatedSafely() {
    try {
        (0, socket_1.getIo)().emit('requests_reordered');
    }
    catch (_a) {
        // 소켓 초기화 전 호출 시 안전 무시
    }
}
// ==========================================
// 항목별 수거 단가표 (카테고리별 단가 정의)
// 왜 코드에 정의하는가: 현재 모든 파트너가 동일 단가를 사용.
// 향후 파트너별 커스텀 단가가 필요하면 DB 테이블로 분리 예정.
// ==========================================
exports.PRICE_TABLE = [
    { category: 'CLOTHES', label: '헌옷 (신발, 가방 포함)', unitPrice: 400, unitType: 'KG', icon: '👕' },
    { category: 'BOOKS', label: '헌책', unitPrice: 30, unitType: 'KG', icon: '📚' },
    { category: 'COOKWARE', label: '후라이팬, 냄비류', unitPrice: 300, unitType: 'KG', icon: '🍳' },
    { category: 'PHONE', label: '핸드폰', unitPrice: 500, unitType: 'UNIT', icon: '📱' },
    { category: 'COMPUTER', label: '컴퓨터, 노트북', unitPrice: 2000, unitType: 'UNIT', icon: '💻' },
    { category: 'CD_TAPE', label: '음악 CD/음악 테이프', unitPrice: 500, unitType: 'KG', icon: '💿' },
    { category: 'LP', label: '음악 LP판', unitPrice: 1000, unitType: 'KG', icon: '🎵' },
    { category: 'AC_STAND', label: '스탠드 에어컨 (실외기 포함)', unitPrice: 20000, unitType: 'UNIT', icon: '❄️' },
    { category: 'AC_WALL', label: '벽걸이 에어컨 (실외기 포함)', unitPrice: 10000, unitType: 'UNIT', icon: '🌀' },
];
// 유클리드 거리 계산 헬퍼
function getDistance(x1, y1, x2, y2) {
    const dx = x1 - x2;
    const dy = y1 - y2;
    return Math.sqrt(dx * dx + dy * dy);
}
// 용량 제한 기반 지리적 클러스터 생성 함수
function createClusters(destinations, startX, startY, maxPerCluster) {
    let unvisited = [...destinations];
    let clusters = [];
    let currentX = startX;
    let currentY = startY;
    while (unvisited.length > 0) {
        let cluster = [];
        let cx = currentX;
        let cy = currentY;
        for (let i = 0; i < maxPerCluster && unvisited.length > 0; i++) {
            let minDist = Infinity;
            let nextIdx = 0;
            for (let j = 0; j < unvisited.length; j++) {
                let dist = getDistance(unvisited[j].x, unvisited[j].y, cx, cy);
                if (dist < minDist) {
                    minDist = dist;
                    nextIdx = j;
                }
            }
            let target = unvisited.splice(nextIdx, 1)[0];
            cluster.push(target);
            cx = target.x;
            cy = target.y;
        }
        clusters.push(cluster);
        currentX = cx;
        currentY = cy;
    }
    return clusters;
}
const router = express_1.default.Router();
const demoExcludeFilter = {
    NOT: [
        {
            userName: {
                in: ['김민준', '이서연', '박도윤', '최서윤', '정하준', '강지우', '조서진', '윤하은', '장지호', '임지아',
                    '한은우', '오민서', '서윤우', '신채원', '권우진', '황수아', '안건우', '송지율', '유연우', '홍다은']
            },
            customerId: null
        },
        { userName: { contains: '테스트' } }
    ]
};
// ==========================================
// [DRIVER 전용] 수거 기사 앱 기능
// ==========================================
// 서버 OS 타임존(UTC/KST)에 무관하게 한국 시간(KST) 기준 오늘 00:00:00 ~ 23:59:59 범위를 반환
function getKstTodayRange() {
    const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
    const yyyy = kstNow.getUTCFullYear();
    const mm = String(kstNow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kstNow.getUTCDate()).padStart(2, '0');
    return {
        startOfDay: new Date(`${yyyy}-${mm}-${dd}T00:00:00.000+09:00`),
        endOfDay: new Date(`${yyyy}-${mm}-${dd}T23:59:59.999+09:00`),
    };
}
// 1. 배정된 오늘의 수거 동선 목록 조회
router.get('/requests', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const page = parseInt(req.query.page) || 1;
        const completedScope = req.query.completedScope;
        const parsedCompletedLimit = parseInt(req.query.completedLimit);
        // 왜 완료 건만 최근 300건(또는 당일 건만)으로 제한하는가:
        // 과거 완료(COMPLETED) 건이 수천 건 누적되더라도 오늘/예정된 미완료(수거 대기) 동선은 단 1건도 잘리지 않도록 전량 조회하고,
        // 완료 건은 당일 완료(completedScope=today) 또는 최신 완료순 상한을 두어 서버 메모리 및 트래픽(Egress) 낭비를 방지하기 위함
        const completedLimit = !Number.isNaN(parsedCompletedLimit) && parsedCompletedLimit > 0
            ? Math.min(parsedCompletedLimit, 1000)
            : 300;
        // 기사 프로필 찾기
        const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId }
        });
        if (!driverProfile) {
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        }
        const baseDriverWhere = Object.assign({ driverId: driverProfile.id }, demoExcludeFilter);
        const completedWhere = Object.assign(Object.assign({}, baseDriverWhere), { status: 'COMPLETED' });
        if (completedScope === 'today') {
            const { startOfDay, endOfDay } = getKstTodayRange();
            completedWhere.completedDate = { gte: startOfDay, lte: endOfDay };
        }
        // 왜 경량 필드만 select하는가:
        // 목록 조회 시 대용량 Base64 사진(포장사진, 증빙사진, 품목사진)을 모두 불러오면 수십 MB의 Egress와 메모리 스파이크가 발생하므로
        // 텍스트·정산 필드만 조회하고 사진 유무 플래그만 별도로 첨부함
        const lightSelect = Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { collectionItems: { select: prisma_1.COLLECTION_ITEM_LIGHT_SELECT } });
        // 왜 미완료 건과 완료 건 쿼리를 반드시 분리해야 하는가:
        // 기존에는 완료 여부를 구분하지 않고 orderIndex ASC, createdAt ASC + take(1000) 단일 쿼리로 조회했기 때문에,
        // 과거 완료된 수거 건(orderIndex 0~9 유지, 과거 createdAt)이 1,000건 이상 누적되자 오늘 새로 배정된 뒷번호 동선(최신 createdAt)이
        // 1,001번째 밖으로 밀려 잘려 나가는 누락 버그가 발생했음.
        // 따라서 미완료(수거 대기) 건은 개수 제한 없이 100% 전량 조회하고, 완료 건만 당일 또는 최신 완료순으로 별도 조회함.
        const [pendingRawRequests, completedRawRequests, totalCount] = yield Promise.all([
            prisma_1.prisma.request.findMany({
                where: Object.assign(Object.assign({}, baseDriverWhere), { status: { notIn: ['COMPLETED', 'CANCELLED'] } }),
                orderBy: [
                    { orderIndex: 'asc' },
                    { createdAt: 'asc' }
                ],
                select: lightSelect
            }),
            prisma_1.prisma.request.findMany({
                where: completedWhere,
                orderBy: [
                    { completedDate: 'desc' },
                    { createdAt: 'desc' }
                ],
                take: completedScope === 'today' ? 1000 : completedLimit,
                select: lightSelect
            }),
            prisma_1.prisma.request.count({ where: baseDriverWhere })
        ]);
        const requests = yield (0, prisma_1.attachPhotoFlags)([...pendingRawRequests, ...completedRawRequests]);
        res.json({
            requests,
            totalPages: 1,
            currentPage: page,
            totalCount,
            pendingCount: pendingRawRequests.length
        });
    }
    catch (error) {
        console.error('기사 수거 일정 조회 에러:', error);
        res.status(500).json({ error: '수거 일정 조회 실패' });
    }
}));
// 1-1. 기사 앱 캘린더용 월 단위 수거 조회 (과거 완료 건 포함, 해당 월 데이터만 경량 반환)
router.get('/requests/calendar', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const year = parseInt(req.query.year);
        const month = parseInt(req.query.month); // 1~12
        if (!year || !month || month < 1 || month > 12) {
            return res.status(400).json({ error: 'year와 month(1~12) 파라미터가 필요합니다.' });
        }
        const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId }
        });
        if (!driverProfile) {
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        }
        // 서버/클라이언트 타임존 차이(KST 등)로 인한 경계일 누락 방지를 위해 ±2일 여유를 둠
        const startDate = new Date(year, month - 1, -1);
        const endDate = new Date(year, month, 3);
        const lightSelect = Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { collectionItems: { select: prisma_1.COLLECTION_ITEM_LIGHT_SELECT } });
        const rawRequests = yield prisma_1.prisma.request.findMany({
            where: Object.assign(Object.assign({ driverId: driverProfile.id, status: { not: 'CANCELLED' } }, demoExcludeFilter), { OR: [
                    { desiredDate: { gte: startDate, lt: endDate } },
                    { confirmedDate: { gte: startDate, lt: endDate } },
                    { completedDate: { gte: startDate, lt: endDate } }
                ] }),
            orderBy: [
                { completedDate: 'desc' },
                { createdAt: 'desc' }
            ],
            select: lightSelect
        });
        const requests = yield (0, prisma_1.attachPhotoFlags)(rawRequests);
        res.json({ requests });
    }
    catch (error) {
        console.error('기사 캘린더 수거 조회 에러:', error);
        res.status(500).json({ error: '캘린더 수거 조회 실패' });
    }
}));
// 2. 동선 순서 수동 변경 (Drag & Drop 결과)
router.put('/reorder', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { reorderedRequests } = req.body;
    // reorderedRequests: [{ id: 'req_1', orderIndex: 0 }, { id: 'req_2', orderIndex: 1 }, ...]
    try {
        // 왜: 트랜잭션 업데이트 시 RETURNING *로 인해 Base64 사진들이 메모리에 읽히는 것을 방지하기 위해 select: { id: true } 지정
        yield prisma_1.prisma.$transaction(reorderedRequests.map((reqItem) => prisma_1.prisma.request.update({
            where: { id: reqItem.id },
            data: { orderIndex: reqItem.orderIndex },
            select: { id: true }
        })));
        emitRequestsUpdatedSafely();
        res.json({ message: '동선 순서가 업데이트 되었습니다.' });
    }
    catch (error) {
        res.status(500).json({ error: '동선 순서 변경 실패' });
    }
}));
// 3. 수거 완료 처리 (다단계 사진 및 무게 입력)
// 향후 multer & aws-sdk 를 이용한 R2 업로드 연동 필요
router.post('/complete/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    // 변경: 기존의 단일 무게 입력 대신 항목별 배열을 수신
    const { items, driverNote } = req.body;
    try {
        // 1. 기존 수거 요청 및 배정된 파트너(사장님) 정보 조회 (Base64 사진 제외)
        const existingRequest = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: {
                id: true,
                phone: true,
                userName: true,
                partner: { select: { useBizMessage: true } }
            }
        });
        if (!existingRequest) {
            return res.status(404).json({ error: '수거 요청을 찾을 수 없습니다.' });
        }
        // 2. 항목이 없으면 에러 반환
        if (!items || items.length === 0) {
            return res.status(400).json({ error: '최소 1개 이상의 수거 항목을 입력해주세요.' });
        }
        // 3. 항목별 합산 계산
        // - actualWeight: kg 단위 항목들의 무게 합산 (호환용)
        // - totalPrice: 모든 항목의 subtotal 합산
        const totalWeight = items
            .filter(item => item.unitType === 'KG')
            .reduce((sum, item) => sum + item.quantity, 0);
        const totalPrice = items.reduce((sum, item) => sum + item.subtotal, 0);
        // 4. 트랜잭션으로 수거 완료 처리 + 항목 일괄 생성
        const request = yield prisma_1.prisma.$transaction((tx) => __awaiter(void 0, void 0, void 0, function* () {
            var _a;
            // 4-1. Request 상태 업데이트 (응답에 Base64 사진을 다시 에코하지 않도록 경량 select 적용)
            const firstPhotoUrl = typeof ((_a = items[0]) === null || _a === void 0 ? void 0 : _a.photoUrl) === 'string' && items[0].photoUrl.trim().length > 0
                ? items[0].photoUrl
                : null;
            const updatedRequest = yield tx.request.update({
                where: { id },
                data: {
                    actualWeight: totalWeight || null,
                    totalPrice,
                    driverNote: driverNote || '수거 완료',
                    itemPhotoUrl: firstPhotoUrl, // 기존 호환: 첫 번째 항목 사진
                    status: statusService_1.getStatusForAction.onCompleted(),
                    completedDate: new Date()
                },
                select: Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { partner: { select: { useBizMessage: true } } })
            });
            // 4-2. CollectionItem 일괄 생성
            yield tx.collectionItem.createMany({
                data: items.map(item => ({
                    requestId: id,
                    category: item.category,
                    categoryLabel: item.categoryLabel,
                    quantity: item.quantity,
                    unitType: item.unitType,
                    unitPrice: item.unitPrice,
                    subtotal: item.subtotal,
                    photoUrl: typeof item.photoUrl === 'string' && item.photoUrl.trim().length > 0 ? item.photoUrl : null
                }))
            });
            return updatedRequest;
        }));
        // 5. 수거 완료 및 정산 알림톡 발송 (영수증 형태)
        if (request.partner && request.partner.useBizMessage) {
            (0, notificationService_1.sendCompletionToCustomer)(request.phone, request.userName, items, // 변경: 항목 배열을 전달하여 영수증 형태 메시지 생성
            totalPrice, request.partner.useBizMessage).catch(err => console.error('완료 안내 알림톡 전송 실패:', err));
        }
        // 6. 구글 시트 연동 제거됨
        emitRequestsUpdatedSafely();
        res.json({ message: '수거가 완료되었습니다!', request });
    }
    catch (error) {
        console.error('수거 완료 처리 에러:', error);
        res.status(500).json({ error: '수거 완료 처리 실패' });
    }
}));
// 4. 수거 출발 처리 및 ETA 계산
router.post('/depart/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { currentLat, currentLng } = req.body;
    try {
        // 1. 요청 정보 가져오기 (Base64 사진 제외)
        const request = yield prisma_1.prisma.request.findUnique({
            where: { id: id },
            select: { id: true, address: true, partnerId: true, phone: true, userName: true }
        });
        if (!request) {
            return res.status(404).json({ error: '수거 신청 건을 찾을 수 없습니다.' });
        }
        let etaMinutes = null;
        // 2. 카카오 API로 ETA 계산 (현재 위치가 제공된 경우)
        if (currentLat && currentLng && request.address) {
            try {
                etaMinutes = yield (0, kakaoRoute_1.getSingleRouteETA)(currentLng.toString(), currentLat.toString(), request.address);
            }
            catch (etaError) {
                console.error('ETA 계산 실패 (API키 미설정 등), 출발 처리는 계속 진행합니다.', etaError);
                // ETA 계산에 실패해도 출발 처리는 진행해야 하므로 에러를 무시합니다.
            }
        }
        // 3. 상태 업데이트
        const updatedRequest = yield prisma_1.prisma.request.update({
            where: { id: id },
            data: {
                status: statusService_1.getStatusForAction.onDriverDeparted(),
                etaMinutes
            },
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        // 5. 파트너(사장님)의 비즈메시지 설정 확인
        let useBizMessage = false;
        if (request.partnerId) {
            const partner = yield prisma_1.prisma.user.findUnique({ where: { id: request.partnerId }, select: { useBizMessage: true } });
            if (partner) {
                useBizMessage = partner.useBizMessage;
            }
        }
        // 6. 기사 전화번호 조회
        let driverPhone = undefined;
        const driver = yield prisma_1.prisma.user.findUnique({ where: { id: req.user.userId }, select: { phone: true } });
        if (driver && driver.phone) {
            driverPhone = driver.phone;
        }
        // 7. 고객에게 알림톡/문자 발송 (비동기로 실행하여 응답 속도 최적화)
        (0, notificationService_1.sendDepartureNotification)(request.phone, request.userName, etaMinutes, useBizMessage, driverPhone)
            .catch(err => console.error('출발 알림톡 전송 실패:', err));
        emitRequestsUpdatedSafely();
        res.json({ message: '출발 처리가 완료되었습니다.', request: updatedRequest });
    }
    catch (error) {
        console.error('출발 처리 에러:', error);
        res.status(500).json({ error: '출발 처리 중 문제가 발생했습니다.' });
    }
}));
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
// 5. 기사 본인 정보(프로필) 조회
router.get('/me', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g;
    try {
        const userId = req.user.userId;
        const user = yield prisma_1.prisma.user.findUnique({
            where: { id: userId },
            include: {
                driverProfile: {
                    include: { partner: true }
                }
            }
        });
        if (!user)
            return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
        res.json({
            name: user.name,
            phone: user.phone || '',
            email: user.email || '',
            vehicleInfo: ((_a = user.driverProfile) === null || _a === void 0 ? void 0 : _a.vehicleInfo) || '',
            partnerAddress: ((_c = (_b = user.driverProfile) === null || _b === void 0 ? void 0 : _b.partner) === null || _c === void 0 ? void 0 : _c.address) || '',
            partnerBusinessName: ((_e = (_d = user.driverProfile) === null || _d === void 0 ? void 0 : _d.partner) === null || _e === void 0 ? void 0 : _e.businessName) || ((_g = (_f = user.driverProfile) === null || _f === void 0 ? void 0 : _f.partner) === null || _g === void 0 ? void 0 : _g.name) || ''
        });
    }
    catch (error) {
        const errStr = error.message || String(error);
        fs_1.default.writeFileSync(path_1.default.join(__dirname, '../../error_log_get.txt'), errStr);
        console.error('프로필 조회 에러 상세내역:', errStr);
        res.status(500).json({ error: '프로필 조회 실패', details: errStr });
    }
}));
// 6. 기사 프로필 수정
router.patch('/me', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const { name, phone, vehicleInfo } = req.body;
        yield prisma_1.prisma.user.update({
            where: { id: userId },
            data: { name, phone }
        });
        // driverProfile이 없을 수도 있는 예외 상황을 방지하기 위해 updateMany 사용
        yield prisma_1.prisma.driverProfile.updateMany({
            where: { userId },
            data: { vehicleInfo }
        });
        res.json({ message: '프로필이 업데이트되었습니다.' });
    }
    catch (error) {
        const errStr = error.message || String(error);
        fs_1.default.writeFileSync(path_1.default.join(__dirname, '../../error_log_patch.txt'), errStr);
        console.error('프로필 수정 에러 상세내역:', errStr);
        res.status(500).json({ error: '프로필 수정 실패', details: errStr });
    }
}));
// 7. 기사별 동선 최적화 (카카오/T맵 좌표 API 기반 현위치 출발 정렬)
router.post('/optimize-route', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const userId = req.user.userId;
    const { currentLat, currentLng, returnToStart, returnAddress } = req.body;
    try {
        // 기사 프로필 확인
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId }
        });
        if (!driver) {
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        }
        if (!currentLat || !currentLng) {
            return res.status(400).json({ error: '현재 위치 좌표가 필요합니다.' });
        }
        // 기사에게 배정된 미완료 수거 건 조회 (Base64 사진 제외, 주소/이름/ID만 조회)
        const requests = yield prisma_1.prisma.request.findMany({
            where: { driverId: driver.id, status: { not: 'COMPLETED' } },
            select: { id: true, userName: true, address: true }
        });
        if (requests.length <= 1) {
            return res.json({ message: '수거 건수가 적어 동선 최적화가 필요하지 않습니다.', requests });
        }
        // 각 수거지의 좌표 변환
        const destinations = [];
        for (const r of requests) {
            const coords = yield (0, kakaoRoute_1.getCoordinates)(r.address);
            if (coords) {
                destinations.push({
                    request: r,
                    x: parseFloat(coords.x),
                    y: parseFloat(coords.y)
                });
            }
            else {
                // 좌표 변환 실패 시 기사 현위치로 임시 매핑
                destinations.push({
                    request: r,
                    x: parseFloat(currentLng),
                    y: parseFloat(currentLat)
                });
            }
        }
        let optimizedList = [];
        let totalTimeSec = 0;
        let totalDistanceMeter = 0;
        let usedTmap = false;
        // T맵 API가 없거나 실패한 경우, 또는 경유지가 20개를 초과하는 경우: Nearest Neighbor + 2-Opt 폴백
        if (optimizedList.length === 0) {
            const startX = parseFloat(currentLng);
            const startY = parseFloat(currentLat);
            let endX = startX;
            let endY = startY;
            // 마지막 복귀 주소가 명시적으로 있는 경우 좌표 변환
            if (returnToStart && returnAddress && returnAddress.trim() !== '') {
                const coords = yield (0, kakaoRoute_1.getCoordinates)(returnAddress);
                if (coords) {
                    endX = parseFloat(coords.x);
                    endY = parseFloat(coords.y);
                }
            }
            const unvisited = [...destinations];
            let route = [];
            let cx = startX;
            let cy = startY;
            // 1. Initial Route with Nearest Neighbor
            while (unvisited.length > 0) {
                let minDistance = Infinity;
                let nextIndex = 0;
                for (let i = 0; i < unvisited.length; i++) {
                    const dx = unvisited[i].x - cx;
                    const dy = unvisited[i].y - cy;
                    const distance = Math.sqrt(dx * dx + dy * dy);
                    if (distance < minDistance) {
                        minDistance = distance;
                        nextIndex = i;
                    }
                }
                const nextTarget = unvisited.splice(nextIndex, 1)[0];
                route.push(nextTarget);
                cx = nextTarget.x;
                cy = nextTarget.y;
            }
            // 2. 2-Opt Algorithm to resolve crossings and optimize (True TSP)
            let improved = true;
            let iterations = 0;
            while (improved && iterations < 1000) { // Safety limit
                improved = false;
                iterations++;
                for (let i = 0; i < route.length - 1; i++) {
                    for (let k = i + 1; k < route.length; k++) {
                        const node_i_minus_1 = i === 0 ? { x: startX, y: startY } : route[i - 1];
                        const node_i = route[i];
                        const node_k = route[k];
                        const node_k_plus_1 = k === route.length - 1
                            ? (returnToStart ? { x: endX, y: endY } : null)
                            : route[k + 1];
                        const d1 = Math.sqrt(Math.pow(node_i_minus_1.x - node_i.x, 2) + Math.pow(node_i_minus_1.y - node_i.y, 2));
                        const d2 = node_k_plus_1 ? Math.sqrt(Math.pow(node_k.x - node_k_plus_1.x, 2) + Math.pow(node_k.y - node_k_plus_1.y, 2)) : 0;
                        const new_d1 = Math.sqrt(Math.pow(node_i_minus_1.x - node_k.x, 2) + Math.pow(node_i_minus_1.y - node_k.y, 2));
                        const new_d2 = node_k_plus_1 ? Math.sqrt(Math.pow(node_i.x - node_k_plus_1.x, 2) + Math.pow(node_i.y - node_k_plus_1.y, 2)) : 0;
                        if (new_d1 + new_d2 < d1 + d2 - 0.0000001) { // EPSILON to prevent infinite loops on float math
                            const segment = route.slice(i, k + 1).reverse();
                            route.splice(i, segment.length, ...segment);
                            improved = true;
                        }
                    }
                }
            }
            optimizedList = route.map(r => r.request);
        }
        // 데이터베이스에 정렬된 orderIndex 일괄 업데이트 (RETURNING * 방지를 위해 id만 select)
        yield prisma_1.prisma.$transaction(optimizedList.map((reqItem, idx) => prisma_1.prisma.request.update({
            where: { id: reqItem.id },
            data: { orderIndex: idx },
            select: { id: true }
        })));
        // 총 주행거리 계산 (km로 변환하여 저장)
        const todayDistanceKm = usedTmap ? parseFloat((totalDistanceMeter / 1000).toFixed(1)) : null;
        if (todayDistanceKm !== null) {
            yield prisma_1.prisma.driverProfile.update({
                where: { id: driver.id },
                data: { todayDistanceKm }
            });
        }
        emitRequestsUpdatedSafely();
        res.json({
            message: '현위치 기반 동선 최적화가 완료되었습니다!',
            totalTimeSec,
            totalDistanceMeter,
            usedTmap,
            optimizedRequests: optimizedList.map((r, idx) => {
                const dest = destinations.find(d => d.request.id === r.id);
                return {
                    id: r.id,
                    userName: r.userName,
                    address: r.address,
                    orderIndex: idx,
                    x: dest ? dest.x.toString() : currentLng,
                    y: dest ? dest.y.toString() : currentLat
                };
            })
        });
    }
    catch (error) {
        console.error('현위치 기반 동선 최적화 에러:', error);
        res.status(500).json({ error: '동선 최적화 중 오류가 발생했습니다.' });
    }
}));
// ==========================================
// 단가표 조회 API — 기사 앱에서 카테고리 목록 + 단가를 가져감
// 파트너(사장님)가 커스텀 단가를 설정했으면 해당 단가를, 아니면 기본 단가표를 반환
// ==========================================
router.get('/price-table', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        // 기사의 소속 파트너 ID 조회
        const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId },
            select: { partnerId: true }
        });
        const partnerId = (driverProfile === null || driverProfile === void 0 ? void 0 : driverProfile.partnerId) || userId; // 파트너 본인이면 자기 ID 사용
        // 파트너의 커스텀 단가표 조회
        const customPriceItems = yield prisma_1.prisma.partnerPriceItem.findMany({
            where: { partnerId },
            orderBy: { createdAt: 'asc' }
        });
        if (customPriceItems.length > 0) {
            // 커스텀 단가표가 있으면 해당 단가 사용
            const priceTable = customPriceItems.map(item => ({
                category: item.category,
                label: item.label,
                unitPrice: item.unitPrice,
                unitType: item.unitType,
                icon: item.icon || ''
            }));
            return res.json({ priceTable, isCustom: true });
        }
        // 커스텀 단가표가 없으면 기본 단가표 사용
        res.json({ priceTable: exports.PRICE_TABLE, isCustom: false });
    }
    catch (error) {
        console.error('단가표 조회 에러:', error);
        res.status(500).json({ error: '단가표 조회 실패' });
    }
}));
// ============================================
// 기사 본인 하루 정산 통계 조회
// ============================================
router.get('/daily-stats', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const dateQuery = req.query.date; // YYYY-MM-DD
        // 기사 프로필 찾기
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId }
        });
        if (!driver) {
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        }
        let dateFilter = {};
        if (dateQuery) {
            const startOfDay = new Date(dateQuery + 'T00:00:00.000Z');
            const endOfDay = new Date(dateQuery + 'T23:59:59.999Z');
            // 한국 시간 기준으로 보정 (옵션에 따라 다름)
            startOfDay.setHours(startOfDay.getHours() - 9);
            endOfDay.setHours(endOfDay.getHours() - 9);
            dateFilter = {
                completedDate: {
                    gte: startOfDay,
                    lte: endOfDay
                }
            };
        }
        else {
            // 날짜가 없으면 오늘을 기준으로
            const now = new Date();
            now.setHours(now.getHours() + 9); // KST 변환
            const yyyy = now.getFullYear();
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const dd = String(now.getDate()).padStart(2, '0');
            const startOfDay = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
            const endOfDay = new Date(`${yyyy}-${mm}-${dd}T23:59:59.999Z`);
            startOfDay.setHours(startOfDay.getHours() - 9);
            endOfDay.setHours(endOfDay.getHours() - 9);
            dateFilter = {
                completedDate: {
                    gte: startOfDay,
                    lte: endOfDay
                }
            };
        }
        // 왜: 통계 집계 시 collectionItems.photoUrl(Base64)까지 함께 불러오면 메모리가 급증하므로 정산에 필요한 숫자/라벨 필드만 select함
        const completedRequests = yield prisma_1.prisma.request.findMany({
            where: Object.assign(Object.assign({ driverId: driver.id, status: 'COMPLETED' }, dateFilter), demoExcludeFilter),
            select: {
                actualWeight: true,
                totalPrice: true,
                collectionItems: {
                    select: {
                        categoryLabel: true,
                        quantity: true,
                        subtotal: true,
                        unitType: true
                    }
                }
            }
        });
        const categoryStatsMap = completedRequests.reduce((acc, r) => {
            var _a;
            (_a = r.collectionItems) === null || _a === void 0 ? void 0 : _a.forEach((item) => {
                if (!acc[item.categoryLabel]) {
                    acc[item.categoryLabel] = { categoryLabel: item.categoryLabel, quantity: 0, subtotal: 0, unitType: item.unitType };
                }
                acc[item.categoryLabel].quantity += item.quantity;
                acc[item.categoryLabel].subtotal += item.subtotal;
            });
            return acc;
        }, {});
        const stats = {
            count: completedRequests.length,
            totalWeight: completedRequests.reduce((acc, req) => acc + (req.actualWeight || 0), 0),
            totalPrice: completedRequests.reduce((acc, req) => acc + (req.totalPrice || 0), 0),
            categoryStats: Object.values(categoryStatsMap)
        };
        res.json(stats);
    }
    catch (error) {
        console.error('일일 정산 조회 실패:', error);
        res.status(500).json({ error: '일일 정산 내역을 가져오는데 실패했습니다.' });
    }
}));
// ============================================
// 커스텀 문자 템플릿 저장 및 조회
// ============================================
router.get('/sms-template', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId },
            include: {
                partner: {
                    select: { eventText: true, eventIsActive: true }
                }
            }
        });
        if (!driver)
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        res.json({
            smsTemplates: driver.smsTemplates || null,
            partnerEvent: driver.partner ? {
                text: driver.partner.eventText,
                isActive: driver.partner.eventIsActive
            } : null
        });
    }
    catch (error) {
        res.status(500).json({ error: '템플릿 조회 실패' });
    }
}));
router.put('/sms-template', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['DRIVER', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.userId;
        const { smsTemplates } = req.body;
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { userId }
        });
        if (!driver)
            return res.status(404).json({ error: '기사 프로필을 찾을 수 없습니다.' });
        yield prisma_1.prisma.driverProfile.update({
            where: { id: driver.id },
            data: { smsTemplates }
        });
        res.json({ success: true, message: '저장되었습니다.' });
    }
    catch (error) {
        res.status(500).json({ error: '템플릿 저장 실패' });
    }
}));
exports.default = router;
