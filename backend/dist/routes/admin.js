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
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const prisma_1 = require("../lib/prisma");
const authMiddleware_1 = require("../middleware/authMiddleware");
const validateMiddleware_1 = require("../middleware/validateMiddleware");
const statusService_1 = require("../services/statusService");
const kakaoRoute_1 = require("../services/kakaoRoute");
const notificationService_1 = require("../services/notificationService");
const socket_1 = require("../socket");
const eventProofUtils_1 = require("../lib/eventProofUtils");
const representativePhoneService_1 = require("../services/representativePhoneService");
const requestLifecycleHelpers_1 = require("../lib/requestLifecycleHelpers");
const router = express_1.default.Router();
// 왜 별도 안전 헬퍼로 감싸는가:
// 사장님이 기사 배정·해제·순서 변경·일정/주소 수정을 수행할 때 켜져 있는 기사님 앱(PWA) 화면도 새로고침 없이 즉시 자동 갱신되도록 브로드캐스트하되,
// 소켓 미초기화 등 예외 상황에서도 배차 API 응답이 절대 실패하지 않도록 방어함
function emitRequestsUpdatedSafely() {
    try {
        (0, socket_1.getIo)().emit('requests_reordered');
    }
    catch (_a) {
        // 소켓 초기화 전 호출 시 안전 무시
    }
}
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
// ==========================================
// [SUPER_ADMIN 전용] 플랫폼 관리 기능
// ==========================================
// 고객 DB 목록 조회 (앱 회원 + 수동 입력 비회원 병합)
router.get('/super/customers', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // 1. 앱 가입 고객 (Role = 'CUSTOMER')
        const appCustomers = yield prisma_1.prisma.user.findMany({
            where: { role: 'CUSTOMER' },
            select: {
                id: true,
                name: true,
                phone: true,
                email: true,
                address: true,
                detailAddress: true,
                createdAt: true,
            }
        });
        // 2. 수거 신청서(Request)를 통해 비회원/수동입력 정보 및 통계 추출
        const requests = yield prisma_1.prisma.request.findMany({
            select: {
                id: true,
                customerId: true,
                userName: true,
                phone: true,
                address: true,
                detailAddress: true,
                completedDate: true,
                createdAt: true,
                status: true
            }
        });
        // 병합을 위한 Map 선언
        const userMap = new Map(); // 키: userId
        const phoneMap = new Map(); // 키: phone
        // 1. 앱 고객 먼저 Map에 등록
        appCustomers.forEach(customer => {
            const custData = {
                isAppUser: true,
                userId: customer.id,
                name: customer.name,
                phone: customer.phone, // 카카오 로그인 등에서 안 넘어올 경우 null일 수 있음
                email: customer.email,
                address: customer.address,
                detailAddress: customer.detailAddress,
                firstRequestDate: customer.createdAt,
                recentCompletedDate: null,
                requestCount: 0
            };
            userMap.set(customer.id, custData);
            // 전화번호가 존재하면 phoneMap에도 등록하여 비회원 내역과 연동 준비
            if (customer.phone) {
                phoneMap.set(customer.phone, custData);
            }
        });
        // 2. Request 데이터를 돌면서 정보 병합
        requests.forEach(req => {
            let cust = null;
            // 1) 회원이 신청한 내역인 경우 (customerId를 통해 회원 정보 찾기 우선)
            if (req.customerId && userMap.has(req.customerId)) {
                cust = userMap.get(req.customerId);
                // 기존 앱 회원 정보에 전화번호가 없었는데 신청서에 입력한 번호가 있다면 채워줌
                if (!cust.phone && req.phone) {
                    cust.phone = req.phone;
                    phoneMap.set(req.phone, cust); // 이제부터 이 번호는 앱 회원과 매칭됨
                }
            }
            // 2) 비회원(수동입력)이거나 회원이지만 customerId가 없는 경우 (전화번호로 매칭)
            else if (req.phone) {
                if (phoneMap.has(req.phone)) {
                    // 전화번호가 일치하면 기존 회원 정보이거나 이미 등록된 비회원 정보임
                    cust = phoneMap.get(req.phone);
                }
                else {
                    // 맵에 없는 완전 새로운 수동 입력(비회원) 고객
                    cust = {
                        isAppUser: false,
                        userId: null,
                        name: req.userName,
                        phone: req.phone,
                        email: null,
                        address: req.address,
                        detailAddress: req.detailAddress,
                        firstRequestDate: req.createdAt,
                        recentCompletedDate: null,
                        requestCount: 0
                    };
                    phoneMap.set(req.phone, cust);
                }
            }
            // 전화번호도 없고 customerId도 없는 예외 신청건은 제외
            if (!cust)
                return;
            // 주소 정보가 비어있다면 Request의 정보로 보완 (주로 카카오가입 앱 유저)
            if (!cust.address && req.address) {
                cust.address = req.address;
                cust.detailAddress = req.detailAddress;
            }
            // 수거 완료된 건에 대해서만 통계 누적
            if (req.status === 'COMPLETED') {
                cust.requestCount += 1;
            }
            // 최초 신청일 비교 (앱 가입일보다 이전에 사장님이 수동으로 입력한 내역이 있을 수 있으므로 갱신)
            if (new Date(req.createdAt) < new Date(cust.firstRequestDate)) {
                cust.firstRequestDate = req.createdAt;
            }
            // 최근 수거 완료 날짜 갱신
            if (req.completedDate) {
                if (!cust.recentCompletedDate || new Date(req.completedDate) > new Date(cust.recentCompletedDate)) {
                    cust.recentCompletedDate = req.completedDate;
                }
            }
        });
        // 3. 최종 데이터 추출 (중복 제거를 위해 Set 활용)
        const mergedSet = new Set();
        userMap.forEach(cust => mergedSet.add(cust));
        phoneMap.forEach(cust => mergedSet.add(cust));
        // 정렬 (최근 활동 순 혹은 가입/최초신청 순)
        const mergedCustomers = Array.from(mergedSet).sort((a, b) => {
            const dateA = a.recentCompletedDate || a.firstRequestDate;
            const dateB = b.recentCompletedDate || b.firstRequestDate;
            return new Date(dateB).getTime() - new Date(dateA).getTime();
        });
        res.json(mergedCustomers);
    }
    catch (error) {
        console.error('고객 목록 조회 실패:', error);
        res.status(500).json({ error: '고객 목록을 조회하는 데 실패했습니다.' });
    }
}));
// 특정 고객(전화번호 기준)의 수거 내역 상세 조회
router.get('/super/customers/:phone/requests', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { phone } = req.params;
        // 왜: 고객별 수거 내역 목록 조회 시 Base64 사진을 제외하여 메모리 및 트래픽 낭비를 방지함
        const rawRequests = yield prisma_1.prisma.request.findMany({
            where: {
                OR: [
                    { phone: phone },
                    { customer: { phone: phone } }
                ]
            },
            select: Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { partner: { select: { businessName: true } }, driver: { select: { user: { select: { name: true } } } }, collectionItems: { select: prisma_1.COLLECTION_ITEM_LIGHT_SELECT } }),
            orderBy: { createdAt: 'desc' }
        });
        const requests = yield (0, prisma_1.attachPhotoFlags)(rawRequests);
        res.json(requests);
    }
    catch (error) {
        console.error('고객 수거 내역 조회 실패:', error);
        res.status(500).json({ error: '고객 수거 내역을 조회하는 데 실패했습니다.' });
    }
}));
// 0. 전체 계정(파트너/기사) 조회 및 간편 로그인 (Impersonation)
router.get('/super/accounts', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const users = yield prisma_1.prisma.user.findMany({
            where: {
                role: { in: ['PARTNER', 'DRIVER'] }
            },
            include: {
                driverProfile: {
                    include: {
                        partner: {
                            select: { businessName: true, name: true }
                        }
                    }
                }
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(users);
    }
    catch (error) {
        console.error('계정 목록 조회 실패:', error);
        res.status(500).json({ error: '계정 목록을 조회하는 데 실패했습니다.' });
    }
}));
// 0-1. 슈퍼관리자 강제 계정 생성
router.post('/super/accounts', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { name, phone, email, role, businessName, password, partnerId } = req.body;
        if (!name || !phone || !role) {
            return res.status(400).json({ error: '필수 정보(이름, 전화번호, 역할)가 누락되었습니다.' });
        }
        if (role === 'DRIVER' && !partnerId) {
            return res.status(400).json({ error: '기사 생성 시 소속 파트너를 반드시 선택해야 합니다.' });
        }
        const hashedPassword = password ? yield bcryptjs_1.default.hash(password, 10) : yield bcryptjs_1.default.hash(phone, 10);
        const newUser = yield prisma_1.prisma.user.create({
            data: {
                name,
                phone,
                email: email || undefined,
                role,
                businessName: role === 'PARTNER' ? businessName : undefined,
                password: hashedPassword,
                isApproved: role === 'PARTNER' ? true : false,
            }
        });
        if (role === 'DRIVER' && partnerId) {
            yield prisma_1.prisma.driverProfile.create({
                data: {
                    userId: newUser.id,
                    partnerId,
                }
            });
        }
        res.json({ message: '계정이 성공적으로 생성되었습니다.', user: newUser });
    }
    catch (error) {
        console.error('계정 생성 실패:', error);
        res.status(500).json({ error: '계정 생성에 실패했습니다.' });
    }
}));
// 0-2. 슈퍼관리자 강제 계정 삭제 (Soft Delete 및 비밀번호 검증)
router.delete('/super/accounts/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const { deletePassword } = req.query;
        let settings = yield prisma_1.prisma.globalSettings.findUnique({ where: { id: 'global' } });
        if (!settings) {
            settings = yield prisma_1.prisma.globalSettings.create({ data: { id: 'global' } });
        }
        if (settings.deletePassword !== deletePassword) {
            return res.status(401).json({ error: '삭제 비밀번호가 일치하지 않습니다.' });
        }
        const targetUser = yield prisma_1.prisma.user.findUnique({ where: { id }, include: { driverProfile: true } });
        if (!targetUser)
            return res.status(404).json({ error: '계정을 찾을 수 없습니다.' });
        if (targetUser.role === 'PARTNER') {
            const drivers = yield prisma_1.prisma.driverProfile.findMany({ where: { partnerId: id } });
            for (const d of drivers) {
                yield prisma_1.prisma.user.update({ where: { id: d.userId }, data: { deletedAt: new Date() } });
            }
            yield prisma_1.prisma.request.updateMany({
                where: Object.assign({ partnerId: id }, requestLifecycleHelpers_1.ACTIVE_DRIVER_WHERE),
                data: { partnerId: null, driverId: null, status: 'PENDING' }
            });
            yield prisma_1.prisma.request.updateMany({
                where: { partnerId: id, status: { in: ['COMPLETED', 'CANCELLED'] } },
                data: { partnerId: null, driverId: null }
            });
            yield prisma_1.prisma.user.update({ where: { id }, data: { deletedAt: new Date() } });
        }
        else if (targetUser.role === 'DRIVER') {
            if (targetUser.driverProfile) {
                yield prisma_1.prisma.request.updateMany({
                    where: Object.assign({ driverId: targetUser.driverProfile.id }, requestLifecycleHelpers_1.ACTIVE_DRIVER_WHERE),
                    data: (0, requestLifecycleHelpers_1.buildUnassignData)()
                });
                yield prisma_1.prisma.request.updateMany({
                    where: { driverId: targetUser.driverProfile.id, status: 'CANCELLED' },
                    data: { driverId: null }
                });
            }
            yield prisma_1.prisma.user.update({ where: { id }, data: { deletedAt: new Date() } });
        }
        else {
            yield prisma_1.prisma.user.update({ where: { id }, data: { deletedAt: new Date() } });
        }
        res.json({ message: '계정이 휴지통으로 이동되었습니다. (30일 후 영구 삭제)' });
    }
    catch (error) {
        console.error('계정 삭제 실패:', error);
        res.status(500).json({ error: '계정 삭제에 실패했습니다.' });
    }
}));
// 0-3. 슈퍼관리자 강제 계정 복구
router.post('/super/accounts/:id/restore', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const targetUser = yield prisma_1.prisma.user.findUnique({ where: { id } });
        if (!targetUser)
            return res.status(404).json({ error: '계정을 찾을 수 없습니다.' });
        if (targetUser.role === 'PARTNER') {
            const drivers = yield prisma_1.prisma.driverProfile.findMany({ where: { partnerId: id } });
            for (const d of drivers) {
                yield prisma_1.prisma.user.update({ where: { id: d.userId }, data: { deletedAt: null } });
            }
        }
        yield prisma_1.prisma.user.update({ where: { id }, data: { deletedAt: null } });
        res.json({ message: '계정이 성공적으로 복구되었습니다.' });
    }
    catch (error) {
        console.error('계정 복구 실패:', error);
        res.status(500).json({ error: '계정 복구에 실패했습니다.' });
    }
}));
router.post('/super/impersonate', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { userId } = req.body;
        if (!userId)
            return res.status(400).json({ error: 'userId가 필요합니다.' });
        const targetUser = yield prisma_1.prisma.user.findUnique({
            where: { id: userId }
        });
        if (!targetUser)
            return res.status(404).json({ error: '사용자를 찾을 수 없습니다.' });
        if (!['PARTNER', 'DRIVER'].includes(targetUser.role)) {
            return res.status(400).json({ error: '사장님 또는 기사님 계정으로만 로그인할 수 있습니다.' });
        }
        const token = jsonwebtoken_1.default.sign({ userId: targetUser.id, role: targetUser.role }, process.env.JWT_SECRET || 'secret', { expiresIn: '7d' });
        const { password } = targetUser, userWithoutPassword = __rest(targetUser, ["password"]);
        res.json({ token, role: targetUser.role, user: userWithoutPassword });
    }
    catch (error) {
        console.error('간편 로그인 처리 실패:', error);
        res.status(500).json({ error: '간편 로그인을 처리하는 데 실패했습니다.' });
    }
}));
// 0-4. 기사 계정 공동 사장 지정/해제
router.patch('/super/accounts/:id/coboss', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const { isCoBoss } = req.body;
        yield prisma_1.prisma.driverProfile.update({
            where: { userId: id },
            data: { isCoBoss }
        });
        res.json({ message: '공동 사장 권한이 변경되었습니다.' });
    }
    catch (error) {
        console.error('공동 사장 권한 변경 실패:', error);
        res.status(500).json({ error: '공동 사장 권한 변경에 실패했습니다.' });
    }
}));
// 1. 전체 지역 파트너(업체 사장님) 목록 및 신청 내역 조회
router.get('/partners', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const users = yield prisma_1.prisma.user.findMany({
            where: {
                role: 'PARTNER',
                NOT: { name: { contains: '데모' } }
            },
            include: {
                coverageRegions: {
                    include: { region: true }
                }
            }
        });
        // UI에 맞는 형식으로 변환
        const partners = users.map(user => ({
            id: user.id,
            businessName: user.businessName || user.name + ' (상호명)', // DB 상호명 우선
            ownerName: user.name,
            phone: user.phone || '연락처 없음',
            isApproved: user.isApproved,
            useCrmAutomation: user.useCrmAutomation,
            useChat: user.useChat,
            useBizMessage: user.useBizMessage,
            regions: user.coverageRegions.map((cr) => ({
                regionId: cr.region.id,
                province: cr.region.province,
                city: cr.region.city,
                town: cr.region.town || ''
            }))
        }));
        res.json({ partners });
    }
    catch (error) {
        res.status(500).json({ error: '파트너 목록 조회 실패' });
    }
}));
// 파트너 권역 추가 (시 단위로 통일 — 동(dong) 값은 무시)
router.post('/partners/:id/coverage', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { province, city } = req.body;
    // 동(dong) 값은 무시하고 항상 시(city) 단위로 저장
    const town = null;
    try {
        // 같은 province+city 조합이 이미 있으면 재사용, 없으면 생성
        let region = yield prisma_1.prisma.region.findFirst({
            where: { province, city, town: null }
        });
        if (!region) {
            region = yield prisma_1.prisma.region.create({
                data: { province, city, town: null }
            });
        }
        // 이미 동일한 권역이 할당되어 있는지 확인
        const existingCoverage = yield prisma_1.prisma.coverage.findFirst({
            where: { partnerId: id, regionId: region.id }
        });
        if (existingCoverage) {
            return res.json({ message: '이미 해당 권역이 설정되어 있습니다.', coverage: existingCoverage });
        }
        const coverage = yield prisma_1.prisma.coverage.create({
            data: {
                partnerId: id,
                regionId: region.id
            }
        });
        res.json({ message: `${city} 전역이 권역으로 추가되었습니다.`, coverage });
    }
    catch (error) {
        console.error('권역 추가 에러:', error);
        res.status(500).json({ error: '권역 추가 중 오류가 발생했습니다.' });
    }
}));
// 파트너 권역 삭제 (새로운 라우트)
router.delete('/partners/:id/coverage/:regionId', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id, regionId } = req.params;
    try {
        // coverage의 고유 복합키를 찾거나, 직접 삭제
        // Prisma에서 deleteMany를 사용하거나 고유 제약조건을 이용해 삭제합니다.
        yield prisma_1.prisma.coverage.deleteMany({
            where: {
                partnerId: id,
                regionId: regionId
            }
        });
        res.json({ message: '권역이 성공적으로 삭제되었습니다.' });
    }
    catch (error) {
        console.error('권역 삭제 에러:', error);
        res.status(500).json({ error: '권역 삭제 중 오류가 발생했습니다.' });
    }
}));
// 파트너 사장님 수동 등록 (입력값 검증 포함)
router.post('/partners', validateMiddleware_1.validatePartner, authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { name, phone, email, businessName, province, city } = req.body;
    // 동(dong) 값은 무시하고 항상 시(city) 단위로 저장
    const town = null;
    try {
        // 1. 파트너 계정 찾거나 생성 (초기 비밀번호는 연락처로 설정 후 암호화)
        const initialPassword = phone || '12345678';
        const hashedPassword = yield bcryptjs_1.default.hash(initialPassword, 10);
        // 이미 가입된 이메일이 있다면 역할만 업데이트, 없으면 새로 생성
        const newPartner = yield prisma_1.prisma.user.upsert({
            where: { email },
            update: {
                name,
                phone,
                password: hashedPassword,
                businessName,
                role: 'PARTNER',
                isApproved: true
            },
            create: {
                name,
                phone,
                email,
                password: hashedPassword,
                businessName,
                role: 'PARTNER',
                isApproved: true
            }
        });
        // 2. 권역 찾기 또는 생성 (시 단위로 통일)
        let region = yield prisma_1.prisma.region.findFirst({
            where: { province, city, town: null }
        });
        if (!region) {
            region = yield prisma_1.prisma.region.create({
                data: { province, city, town: null }
            });
        }
        // 3. 파트너에게 권역 할당
        yield prisma_1.prisma.coverage.create({
            data: {
                partnerId: newPartner.id,
                regionId: region.id
            }
        });
        res.json({ message: '파트너가 성공적으로 등록되었습니다.', partner: newPartner });
    }
    catch (error) {
        console.error('파트너 등록 에러:', error);
        res.status(500).json({ error: '파트너 등록 중 오류가 발생했습니다.' });
    }
}));
// 2. 파트너 승인 처리 (새로운 라우트)
router.patch('/partners/:id/approve', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    try {
        const updatedPartner = yield prisma_1.prisma.user.update({
            where: { id, role: 'PARTNER' },
            data: { isApproved: true }
        });
        res.json({ message: '파트너가 승인되었습니다.', partner: updatedPartner });
    }
    catch (error) {
        res.status(500).json({ error: '파트너 승인 처리 실패' });
    }
}));
// 기존 coverage approve 삭제 또는 유지
// router.post('/coverage/approve', ...) -> 주석 처리 또는 제거
// 3. 파트너 알림톡 사용 여부 토글 (ON/OFF)
router.patch('/partners/:id/biz-message', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { useBizMessage } = req.body;
    try {
        const updatedPartner = yield prisma_1.prisma.user.update({
            where: { id, role: 'PARTNER' },
            data: { useBizMessage }
        });
        res.json({ message: '알림톡 설정이 변경되었습니다.', partner: updatedPartner });
    }
    catch (error) {
        res.status(500).json({ error: '알림톡 설정 변경 실패' });
    }
}));
// 3-1. 파트너 실시간 채팅 사용 여부 토글 (ON/OFF)
router.patch('/partners/:id/chat', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { useChat } = req.body;
    try {
        const updatedPartner = yield prisma_1.prisma.user.update({
            where: { id, role: 'PARTNER' },
            data: { useChat }
        });
        res.json({ message: '채팅 설정이 변경되었습니다.', partner: updatedPartner });
    }
    catch (error) {
        res.status(500).json({ error: '채팅 설정 변경 실패' });
    }
}));
// 4. 파트너 계정 강제 삭제 (관련 데이터 연쇄 삭제 및 초기화)
router.delete('/partners/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    try {
        // 1. 담당 권역(Coverage) 삭제
        yield prisma_1.prisma.coverage.deleteMany({ where: { partnerId: id } });
        // 2. 사장님이 직접 등록한 CustomRegion 삭제
        yield prisma_1.prisma.customRegion.deleteMany({ where: { partnerId: id } });
        // 3. 소속 기사들(DriverProfile 및 해당 기사의 User 계정) 삭제
        const drivers = yield prisma_1.prisma.driverProfile.findMany({ where: { partnerId: id } });
        for (const d of drivers) {
            yield prisma_1.prisma.driverProfile.delete({ where: { id: d.id } });
            yield prisma_1.prisma.user.delete({ where: { id: d.userId } });
        }
        // 4. 파트너에게 배정된 수거 요청 건 처리
        yield prisma_1.prisma.request.updateMany({
            where: { partnerId: id, status: { not: 'COMPLETED' } },
            data: { partnerId: null, driverId: null, status: 'PENDING' }
        });
        yield prisma_1.prisma.request.updateMany({
            where: { partnerId: id, status: 'COMPLETED' },
            data: { partnerId: null, driverId: null }
        });
        // 5. 채팅방 및 메시지 삭제
        const rooms = yield prisma_1.prisma.chatRoom.findMany({ where: { partnerId: id } });
        for (const r of rooms) {
            yield prisma_1.prisma.chatMessage.deleteMany({ where: { roomId: r.id } });
            yield prisma_1.prisma.chatRoom.delete({ where: { id: r.id } });
        }
        yield prisma_1.prisma.chatMessage.deleteMany({ where: { senderId: id } });
        // 5.5. 게시판 및 파트너 단가표 삭제
        // 해당 파트너의 게시글(공지, 문의, 리뷰)에 달린 댓글 먼저 삭제 (왜: ID만 조회하여 eventImage1..3 로드 방지)
        const boardPosts = yield prisma_1.prisma.boardPost.findMany({
            where: { partnerId: id },
            select: { id: true }
        });
        const postIds = boardPosts.map((p) => p.id);
        if (postIds.length > 0) {
            yield prisma_1.prisma.boardComment.deleteMany({ where: { postId: { in: postIds } } });
            yield prisma_1.prisma.boardPost.deleteMany({ where: { partnerId: id } });
        }
        // 파트너가 작성한 다른 댓글 삭제
        yield prisma_1.prisma.boardComment.deleteMany({ where: { authorId: id } });
        // 파트너의 커스텀 단가표 삭제
        yield prisma_1.prisma.partnerPriceItem.deleteMany({ where: { partnerId: id } });
        // 6. 파트너 계정 최종 삭제
        yield prisma_1.prisma.user.delete({ where: { id, role: 'PARTNER' } });
        res.json({ message: '파트너 계정이 성공적으로 삭제되었습니다.' });
    }
    catch (error) {
        console.error('파트너 삭제 에러:', error);
        res.status(500).json({ error: '파트너 삭제 중 서버 오류가 발생했습니다.' });
    }
}));
// ==========================================
// [PARTNER 전용] 파트너 업체 대시보드 기능
// ==========================================
// 1. 본인 권역에 들어온 수거 신청 목록 조회
// - 권역 미설정 사장님 → 전체 미배정 요청 노출
// - 권역 설정된 사장님 → 해당 시(city) 주소의 미배정 요청 노출
router.get('/requests', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const skip = (page - 1) * limit;
        // 파트너가 담당하는 권역 정보 가져오기
        const coverages = yield prisma_1.prisma.coverage.findMany({
            where: { partnerId },
            include: { region: true }
        });
        let rawRequests;
        let totalCount = 0;
        // 왜: 사장님 대시보드에서 limit=9999 등으로 목록을 조회할 때 Base64 사진(포장/증빙/품목)까지 모두 조회하면
        // 1회 호출당 수십 MB의 Egress와 1~2GB의 RAM 피크가 발생하므로, 목록에서는 경량 필드만 select하고 사진은 단건 모달 클릭 시 온디맨드 조회함
        const listSelect = Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { driver: {
                select: {
                    id: true,
                    userId: true,
                    partnerId: true,
                    isCoBoss: true,
                    vehicleInfo: true,
                    todayDistanceKm: true,
                    customRegionId: true,
                    user: { select: { id: true, name: true, phone: true, email: true } }
                }
            }, collectionItems: { select: prisma_1.COLLECTION_ITEM_LIGHT_SELECT } });
        if (coverages.length === 0) {
            // 권역 미설정 → 전체 지역의 미배정 요청 + 본인에게 이미 배정된 요청 (고객 취소 건 제외)
            const whereCondition = { AND: [demoExcludeFilter, requestLifecycleHelpers_1.ACTIVE_REQUEST_WHERE], OR: [{ partnerId: null, status: 'PENDING' }, { partnerId: partnerId }] };
            totalCount = yield prisma_1.prisma.request.count({ where: whereCondition });
            rawRequests = yield prisma_1.prisma.request.findMany({
                where: whereCondition,
                select: listSelect,
                orderBy: { createdAt: 'desc' },
                skip,
                take: limit
            });
        }
        else {
            // 권역 설정됨 → 해당 시(city)의 주소를 가진 미배정 요청 + 주소 확인이 필요한 문자 자동접수 건 + 본인 배정 건
            const regionIds = coverages.map((c) => c.regionId);
            const cities = coverages.map((c) => c.region.city);
            const cityFilters = cities.flatMap((city) => [
                { address: { contains: city } },
                { rawSmsText: { contains: city } },
            ]);
            const whereCondition = {
                AND: [demoExcludeFilter, requestLifecycleHelpers_1.ACTIVE_REQUEST_WHERE],
                OR: [
                    {
                        partnerId: null,
                        status: 'PENDING',
                        OR: [{ regionId: { in: regionIds } }, ...cityFilters],
                    },
                    // 왜: 고객이 도로명/시군구를 생략하고 동·아파트명만 보낸 문자('[주소확인필요]')도 유실 없이 사장님 화면에 노출함
                    {
                        partnerId: null,
                        status: 'PENDING',
                        requestSource: 'SMS',
                        OR: [{ address: { contains: '주소확인필요' } }, { regionId: null }],
                    },
                    { partnerId: partnerId },
                ],
            };
            totalCount = yield prisma_1.prisma.request.count({ where: whereCondition });
            rawRequests = yield prisma_1.prisma.request.findMany({
                where: whereCondition,
                select: listSelect,
                orderBy: { createdAt: 'desc' },
                skip,
                take: limit
            });
        }
        const requests = yield (0, prisma_1.attachPhotoFlags)(rawRequests);
        const totalPages = Math.ceil(totalCount / limit);
        res.json({ requests, totalPages, currentPage: page, totalCount });
    }
    catch (error) {
        console.error('수거 신청 목록 조회 실패:', error);
        res.status(500).json({ error: '수거 신청 목록 조회 실패' });
    }
}));
// 달력용 월 단위 수거 조회 (성능 최적화: 해당 월 데이터만 반환)
router.get('/requests/calendar', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const year = parseInt(req.query.year);
        const month = parseInt(req.query.month); // 1~12
        if (!year || !month || month < 1 || month > 12) {
            return res.status(400).json({ error: 'year와 month(1~12) 파라미터가 필요합니다.' });
        }
        // 서버/클라이언트 타임존 차이(KST 등)로 인한 경계일 누락 방지를 위해 ±2일 여유를 둠
        const startDate = new Date(year, month - 1, -1);
        const endDate = new Date(year, month, 3);
        // 파트너가 담당하는 권역 정보 가져오기
        const coverages = yield prisma_1.prisma.coverage.findMany({
            where: { partnerId },
            include: { region: true }
        });
        let scopeCondition;
        if (coverages.length === 0) {
            scopeCondition = { OR: [{ partnerId: null, status: 'PENDING' }, { partnerId: partnerId }] };
        }
        else {
            const regionIds = coverages.map((c) => c.regionId);
            const cities = coverages.map((c) => c.region.city);
            const cityFilters = cities.flatMap((city) => [
                { address: { contains: city } },
                { rawSmsText: { contains: city } },
            ]);
            scopeCondition = {
                OR: [
                    { partnerId: null, status: 'PENDING', OR: [{ regionId: { in: regionIds } }, ...cityFilters] },
                    {
                        partnerId: null,
                        status: 'PENDING',
                        requestSource: 'SMS',
                        OR: [{ address: { contains: '주소확인필요' } }, { regionId: null }],
                    },
                    { partnerId: partnerId },
                ],
            };
        }
        // 달력 표시 기준(confirmedDate || desiredDate)이 해당 월에 속하는 건만 조회 (고객 취소 건 제외)
        const whereCondition = {
            AND: [
                demoExcludeFilter,
                requestLifecycleHelpers_1.ACTIVE_REQUEST_WHERE,
                scopeCondition,
                {
                    OR: [
                        { desiredDate: { gte: startDate, lt: endDate } },
                        { confirmedDate: { gte: startDate, lt: endDate } }
                    ]
                }
            ]
        };
        // 왜: 달력 뷰에서는 사진이나 정산 품목 상세가 전혀 쓰이지 않으므로 경량 필드만 select하여 트래픽과 메모리를 절감함
        const requests = yield prisma_1.prisma.request.findMany({
            where: whereCondition,
            select: prisma_1.REQUEST_LIGHT_SELECT,
            orderBy: { createdAt: 'desc' }
        });
        res.json({ requests });
    }
    catch (error) {
        console.error('달력 수거 목록 조회 실패:', error);
        res.status(500).json({ error: '달력 수거 목록 조회 실패' });
    }
}));
// 수거 요청 수락 (선착순 방식 — 먼저 수락한 사장님에게 배정)
router.post('/requests/:id/claim', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        // 해당 요청의 현재 상태 확인 (Base64 제외)
        const request = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: { id: true, partnerId: true }
        });
        if (!request) {
            return res.status(404).json({ error: '해당 수거 신청을 찾을 수 없습니다.' });
        }
        // 이미 다른 사장님이 수락한 건인지 확인 (동시성 제어)
        if (request.partnerId !== null) {
            if (request.partnerId === partnerId) {
                return res.status(400).json({ error: '이미 본인이 수락한 건입니다.' });
            }
            return res.status(409).json({ error: '이미 다른 업체에서 수락한 건입니다.' });
        }
        const updated = yield prisma_1.prisma.request.update({
            where: {
                id,
                partnerId: null // 동시성 방어: null인 경우에만 업데이트
            },
            data: {
                partnerId,
                status: 'ASSIGNED'
            },
            select: Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { partner: { select: { useBizMessage: true, businessName: true, name: true } } })
        });
        // 업체 배정 안내 알림톡 발송 (비동기)
        if (updated.partner && updated.partner.useBizMessage) {
            (0, notificationService_1.sendAssignmentToCustomer)(updated.phone, updated.userName, updated.partner.businessName || updated.partner.name, updated.partner.useBizMessage).catch(err => console.error('배정 안내 알림톡 전송 실패:', err));
        }
        res.json({
            message: '수거 요청을 수락했습니다! 기사를 배정해주세요.',
            request: updated
        });
    }
    catch (error) {
        // Prisma P2025: Record not found (다른 사장님이 이미 수락)
        if ((error === null || error === void 0 ? void 0 : error.code) === 'P2025') {
            return res.status(409).json({ error: '이미 다른 업체에서 수락한 건입니다.' });
        }
        console.error('수거 요청 수락 오류:', error);
        res.status(500).json({ error: '수거 요청 수락 중 오류가 발생했습니다.' });
    }
}));
// 수거 요청 수락 취소 (다시 대기 상태로 변경)
router.post('/requests/:id/unclaim', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        const request = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: { id: true, partnerId: true, driverId: true }
        });
        if (!request) {
            return res.status(404).json({ error: '해당 수거 신청을 찾을 수 없습니다.' });
        }
        if (request.partnerId !== partnerId) {
            return res.status(403).json({ error: '본인이 수락한 건만 취소할 수 있습니다.' });
        }
        if (request.driverId) {
            return res.status(400).json({ error: '이미 기사에게 배정된 건은 수락을 취소할 수 없습니다. 배정을 먼저 해제해주세요.' });
        }
        const updated = yield prisma_1.prisma.request.update({
            where: { id },
            data: {
                partnerId: null,
                status: 'PENDING'
            },
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        res.json({ message: '수락이 취소되었습니다.', request: updated });
    }
    catch (error) {
        console.error('수락 취소 오류:', error);
        res.status(500).json({ error: '수락 취소 중 오류가 발생했습니다.' });
    }
}));
// 다중 수거 요청 수락 (일괄 수락)
router.post('/requests/bulk-claim', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { requestIds } = req.body;
    const partnerId = req.user.partnerId || req.user.userId;
    if (!Array.isArray(requestIds) || requestIds.length === 0) {
        return res.status(400).json({ error: '수락할 요청 ID 배열이 필요합니다.' });
    }
    try {
        const updatedResult = yield prisma_1.prisma.request.updateMany({
            where: {
                id: { in: requestIds },
                partnerId: null
            },
            data: {
                partnerId,
                status: 'ASSIGNED'
            }
        });
        if (updatedResult.count > 0) {
            const updatedRequests = yield prisma_1.prisma.request.findMany({
                where: { id: { in: requestIds }, partnerId },
                select: {
                    phone: true,
                    userName: true,
                    partner: { select: { useBizMessage: true, businessName: true, name: true } }
                }
            });
            updatedRequests.forEach(updated => {
                if (updated.partner && updated.partner.useBizMessage) {
                    (0, notificationService_1.sendAssignmentToCustomer)(updated.phone, updated.userName, updated.partner.businessName || updated.partner.name, updated.partner.useBizMessage).catch(err => console.error('배정 안내 알림톡 전송 실패:', err));
                }
            });
        }
        res.json({
            message: `${updatedResult.count}건의 수거 요청을 수락했습니다!`,
            count: updatedResult.count
        });
    }
    catch (error) {
        console.error('일괄 수락 오류:', error);
        res.status(500).json({ error: '일괄 수락 중 오류가 발생했습니다.' });
    }
}));
// 개별 수거 요청 강제 삭제
router.delete('/requests/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    try {
        const existingRequest = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: { id: true }
        });
        if (!existingRequest) {
            return res.status(404).json({ error: '수거 요청을 찾을 수 없습니다.' });
        }
        // Google Sheets 연동 제거됨 - DB 삭제만 진행
        yield prisma_1.prisma.request.delete({
            where: { id }
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '수거 요청이 성공적으로 삭제되었습니다.' });
    }
    catch (error) {
        console.error('수거 요청 삭제 오류:', error);
        res.status(500).json({ error: '수거 요청 삭제 중 오류가 발생했습니다.' });
    }
}));
// 예상 수거 시간 업데이트
router.patch('/requests/:id/estimated-time', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { estimatedPickupHour } = req.body;
    try {
        const updatedRequest = yield prisma_1.prisma.request.update({
            where: { id },
            data: { estimatedPickupHour },
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '예상 수거 시간이 업데이트되었습니다.', request: updatedRequest });
    }
    catch (error) {
        console.error('예상 수거 시간 업데이트 오류:', error);
        res.status(500).json({ error: '업데이트 중 오류가 발생했습니다.' });
    }
}));
// 다중 수거 요청 수락 취소 (일괄 취소)
router.post('/requests/bulk-unclaim', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { requestIds } = req.body;
    const partnerId = req.user.partnerId || req.user.userId;
    if (!Array.isArray(requestIds) || requestIds.length === 0) {
        return res.status(400).json({ error: '수락 취소할 요청 ID 배열이 필요합니다.' });
    }
    try {
        // 본인이 수락한 건이고 아직 기사 배정이 안 된 건들만 일괄 취소
        const updatedResult = yield prisma_1.prisma.request.updateMany({
            where: {
                id: { in: requestIds },
                partnerId: partnerId,
                driverId: null
            },
            data: {
                partnerId: null,
                status: 'PENDING'
            }
        });
        res.json({
            message: `${updatedResult.count}건의 수락이 취소되었습니다.`,
            count: updatedResult.count
        });
    }
    catch (error) {
        console.error('일괄 수락 취소 오류:', error);
        res.status(500).json({ error: '일괄 수락 취소 중 오류가 발생했습니다.' });
    }
}));
// 2. 수거 기사(Driver) 목록 조회
router.get('/drivers', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const drivers = yield prisma_1.prisma.driverProfile.findMany({
            where: { partnerId },
            include: { user: true, customRegion: true }
        });
        res.json({ drivers });
    }
    catch (error) {
        res.status(500).json({ error: '기사 목록 조회 실패' });
    }
}));
// 기사(Driver) 신규 등록 (입력값 검증 포함)
router.post('/drivers', validateMiddleware_1.validateDriver, authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const { name, phone, email, vehicleInfo, customRegionId } = req.body;
        // 초기 비밀번호는 연락처로 설정
        const initialPassword = phone || '12345678';
        const hashedPassword = yield bcryptjs_1.default.hash(initialPassword, 10);
        // 1. User 테이블에 기사 계정 생성 (또는 업데이트)
        const newDriverUser = yield prisma_1.prisma.user.upsert({
            where: { email },
            update: {
                name,
                phone,
                password: hashedPassword,
                role: 'DRIVER',
                isApproved: true
            },
            create: {
                name,
                phone,
                email,
                password: hashedPassword,
                role: 'DRIVER',
                isApproved: true
            }
        });
        // 2. DriverProfile 생성 (또는 업데이트)
        const newDriverProfile = yield prisma_1.prisma.driverProfile.upsert({
            where: { userId: newDriverUser.id },
            update: {
                partnerId,
                vehicleInfo,
                customRegionId: customRegionId || null
            },
            create: {
                userId: newDriverUser.id,
                partnerId,
                vehicleInfo,
                customRegionId: customRegionId || null
            },
            include: { customRegion: true }
        });
        // 응답 시 프론트엔드 형식에 맞게 user 정보 포함
        res.json({ message: '기사님이 성공적으로 등록되었습니다.', driver: Object.assign(Object.assign({}, newDriverProfile), { user: newDriverUser }) });
    }
    catch (error) {
        console.error('기사 등록 에러:', error);
        res.status(500).json({ error: '기사 등록 중 오류가 발생했습니다.' });
    }
}));
// 3. 기사에게 수거 신청건 배정 (일정 및 동선 확정)
router.post('/assign-driver', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { requestId, driverId, confirmedDate } = req.body;
    try {
        const existingReq = yield prisma_1.prisma.request.findUnique({
            where: { id: requestId },
            select: { id: true, confirmedDate: true, desiredDate: true }
        });
        if (!existingReq)
            return res.status(404).json({ error: '요청을 찾을 수 없습니다.' });
        const request = yield prisma_1.prisma.request.update({
            where: { id: requestId },
            data: {
                driverId,
                status: statusService_1.getStatusForAction.onDriverAssigned(),
                confirmedDate: confirmedDate ? new Date(confirmedDate) : (existingReq.confirmedDate || existingReq.desiredDate)
            },
            select: Object.assign(Object.assign({}, prisma_1.REQUEST_LIGHT_SELECT), { partner: { select: { useBizMessage: true } } })
        });
        // 기사 전화번호 및 알림톡 발송
        let driverPhone = undefined;
        if (request.driverId) {
            const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({ where: { id: request.driverId }, include: { user: true } });
            if (driverProfile && driverProfile.user.phone) {
                driverPhone = driverProfile.user.phone;
            }
        }
        // 일정 확정 안내 알림톡 발송 (비동기)
        if (request.partner && request.partner.useBizMessage && request.confirmedDate) {
            (0, notificationService_1.sendScheduleConfirmedToCustomer)(request.phone, request.userName, request.confirmedDate, request.partner.useBizMessage, driverPhone).catch(err => console.error('일정 확정 알림톡 전송 실패:', err));
        }
        // 채팅 자동 응답 발송 (비동기)
        if (request.customerId && request.partnerId && driverPhone) {
            // confirmedDate가 아직 null일 수 있으므로 any로 안전하게 넘기거나, schema상 Date|null로 처리
            (0, socket_1.sendDriverAssignedSystemMessage)(request.customerId, request.partnerId, driverPhone, request.confirmedDate);
        }
        emitRequestsUpdatedSafely();
        res.json({ message: '기사 배정이 완료되었습니다.', request });
    }
    catch (error) {
        res.status(500).json({ error: '기사 배정 실패' });
    }
}));
// 3-0. 특정 수거 건의 실제 방문 날짜(confirmedDate) 임의 변경 (동선 최적화용)
router.patch('/requests/:id/date', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    const { confirmedDate } = req.body;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        const request = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: { id: true, partnerId: true }
        });
        if (!request) {
            return res.status(404).json({ error: '수거 신청을 찾을 수 없습니다.' });
        }
        // 본인 배정 건이거나 SUPER_ADMIN인지 체크 (여기선 간략히 체크)
        if (req.user.role === 'PARTNER' && request.partnerId !== partnerId) {
            return res.status(403).json({ error: '본인에게 배정된 건만 수정할 수 있습니다.' });
        }
        const updated = yield prisma_1.prisma.request.update({
            where: { id },
            data: { confirmedDate: new Date(confirmedDate) },
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '방문 확정일이 변경되었습니다.', request: updated });
    }
    catch (error) {
        console.error('날짜 변경 에러:', error);
        res.status(500).json({ error: '날짜 변경에 실패했습니다.' });
    }
}));
// 3-1-2. 수거 신청건 다중 일괄 변경 (기사 배정 및 방문 확정일 변경)
router.post('/requests/batch-update', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    const { requestIds, driverId, confirmedDate } = req.body;
    if (!Array.isArray(requestIds) || requestIds.length === 0) {
        return res.status(400).json({ error: '변경할 수거 건을 선택해주세요.' });
    }
    if (!driverId && !confirmedDate) {
        return res.status(400).json({ error: '기사 배정 또는 방문 확정일 중 하나 이상을 입력해주세요.' });
    }
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const isAdmin = req.user.role === 'SUPER_ADMIN';
        // 권한 확인: SUPER_ADMIN은 모두 허용, PARTNER는 본인 건만 허용
        const whereClause = isAdmin ? { id: { in: requestIds } } : { id: { in: requestIds }, partnerId };
        const requests = yield prisma_1.prisma.request.findMany({
            where: whereClause,
            select: {
                id: true,
                phone: true,
                userName: true,
                customerId: true,
                partnerId: true,
                confirmedDate: true,
                partner: { select: { useBizMessage: true } }
            }
        });
        if (requests.length === 0) {
            return res.status(403).json({ error: '권한이 없거나 찾을 수 없는 요청들입니다.' });
        }
        const validIds = requests.map(r => r.id);
        const updateData = {};
        if (confirmedDate) {
            updateData.confirmedDate = new Date(confirmedDate);
        }
        if (driverId) {
            updateData.driverId = driverId;
            updateData.status = statusService_1.getStatusForAction.onDriverAssigned();
        }
        const updatePromises = requestIds.map((id, index) => {
            if (!validIds.includes(id))
                return null;
            const data = Object.assign({}, updateData);
            if (driverId) {
                data.orderIndex = index + 1;
            }
            return prisma_1.prisma.request.update({
                where: { id },
                data,
                select: { id: true }
            });
        }).filter(Boolean);
        yield prisma_1.prisma.$transaction(updatePromises);
        if (driverId) {
            // 채팅 자동 응답 일괄 발송 및 알림톡
            try {
                const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({ where: { id: driverId }, include: { user: true } });
                const driverPhone = ((_a = driverProfile === null || driverProfile === void 0 ? void 0 : driverProfile.user) === null || _a === void 0 ? void 0 : _a.phone) || undefined;
                requests.forEach(req => {
                    var _a;
                    // 기사가 배정되고 날짜도 확정된 경우 알림톡 발송
                    if (confirmedDate && ((_a = req.partner) === null || _a === void 0 ? void 0 : _a.useBizMessage)) {
                        (0, notificationService_1.sendScheduleConfirmedToCustomer)(req.phone, req.userName, new Date(confirmedDate), req.partner.useBizMessage, driverPhone).catch(err => console.error('일정 확정 알림톡 전송 실패:', err));
                    }
                    if (req.customerId && req.partnerId && driverPhone) {
                        (0, socket_1.sendDriverAssignedSystemMessage)(req.customerId, req.partnerId, driverPhone, (confirmedDate ? new Date(confirmedDate) : req.confirmedDate));
                    }
                });
            }
            catch (e) {
                console.error('채팅/알림톡 일괄 발송 에러:', e);
            }
        }
        emitRequestsUpdatedSafely();
        res.json({ message: `${validIds.length}건이 일괄 변경되었습니다.` });
    }
    catch (error) {
        console.error('일괄 변경 에러:', error);
        res.status(500).json({ error: '일괄 변경 중 오류가 발생했습니다.' });
    }
}));
// 3-1. 기사에게 수거 신청건 다중 일괄 배정 (지도 기반 등)
router.post('/requests/batch-assign-driver', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { requestIds, driverId } = req.body;
    if (!Array.isArray(requestIds) || requestIds.length === 0) {
        return res.status(400).json({ error: '배정할 수거 건을 선택해주세요.' });
    }
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        // 권한 확인: 본인의 파트너 ID가 매칭되는 건만 필터링 (Base64 제외)
        const requests = yield prisma_1.prisma.request.findMany({
            where: { id: { in: requestIds }, partnerId },
            select: { id: true, customerId: true, partnerId: true, confirmedDate: true, desiredDate: true }
        });
        if (requests.length === 0) {
            return res.status(403).json({ error: '권한이 없거나 찾을 수 없는 요청들입니다.' });
        }
        const validIds = requests.map(r => r.id);
        // 각 요청에 대해 orderIndex를 순차적으로 부여 (전달된 requestIds 순서 기준)
        const updatePromises = requestIds.map((id, index) => {
            if (!validIds.includes(id))
                return null;
            const existingReq = requests.find(r => r.id === id);
            return prisma_1.prisma.request.update({
                where: { id },
                data: {
                    driverId,
                    status: statusService_1.getStatusForAction.onDriverAssigned(),
                    orderIndex: index + 1,
                    confirmedDate: (existingReq === null || existingReq === void 0 ? void 0 : existingReq.confirmedDate) || (existingReq === null || existingReq === void 0 ? void 0 : existingReq.desiredDate)
                },
                select: { id: true }
            });
        }).filter(Boolean);
        yield prisma_1.prisma.$transaction(updatePromises);
        // 채팅 자동 응답 일괄 발송
        try {
            const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({ where: { id: driverId }, include: { user: true } });
            const driverPhone = driverProfile === null || driverProfile === void 0 ? void 0 : driverProfile.user.phone;
            if (driverPhone) {
                requests.forEach(req => {
                    if (req.customerId && req.partnerId) {
                        (0, socket_1.sendDriverAssignedSystemMessage)(req.customerId, req.partnerId, driverPhone, req.confirmedDate);
                    }
                });
            }
        }
        catch (e) {
            console.error('채팅 일괄 자동 발송 에러:', e);
        }
        emitRequestsUpdatedSafely();
        res.json({ message: `${validIds.length}건이 기사에게 일괄 배정되었습니다.` });
    }
    catch (error) {
        console.error('일괄 기사 배정 에러:', error);
        res.status(500).json({ error: '일괄 기사 배정 중 오류가 발생했습니다.' });
    }
}));
// 3-2. 특정 기사의 수거 목록 순서 수동 변경 (Custom Reordering)
router.post('/requests/reorder', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { requestIds } = req.body;
    if (!Array.isArray(requestIds) || requestIds.length === 0) {
        return res.status(400).json({ error: '순서를 변경할 요청 ID 목록이 필요합니다.' });
    }
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        // 본인 권한 소속인지 검증 (성능을 위해 count 사용)
        const validCount = yield prisma_1.prisma.request.count({
            where: { id: { in: requestIds }, partnerId }
        });
        if (validCount !== requestIds.length) {
            return res.status(403).json({ error: '권한이 없거나 찾을 수 없는 요청이 포함되어 있습니다.' });
        }
        // 트랜잭션으로 일괄 업데이트 (RETURNING * 방지)
        yield prisma_1.prisma.$transaction(requestIds.map((id, index) => prisma_1.prisma.request.update({
            where: { id },
            data: { orderIndex: index },
            select: { id: true }
        })));
        emitRequestsUpdatedSafely();
        res.json({ message: '순서가 성공적으로 저장되었습니다.' });
    }
    catch (error) {
        console.error('순서 변경 에러:', error);
        res.status(500).json({ error: '순서 변경 중 오류가 발생했습니다.' });
    }
}));
// 3-3. 특정 기사의 동선 최적화 (카카오/T맵 좌표 API 기반 첫번째 수거지 출발 정렬)
router.post('/drivers/:driverId/optimize-route', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { driverId } = req.params;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        // 기사 프로필 확인
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { id: driverId }
        });
        // 파트너 본인의 기사인지 확인
        if (!driver || driver.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없거나 기사 프로필을 찾을 수 없습니다.' });
        }
        // 기사에게 배정된 미완료 수거 건 조회 (Base64 사진 제외)
        const requests = yield prisma_1.prisma.request.findMany({
            where: { driverId: driver.id, status: { not: 'COMPLETED' }, partnerId },
            select: prisma_1.REQUEST_LIGHT_SELECT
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
        }
        if (destinations.length === 0) {
            return res.status(400).json({ error: '주소의 좌표를 찾을 수 없습니다.' });
        }
        // 출발지를 첫 번째 수거지의 위치로 설정
        const currentLat = destinations[0].y;
        const currentLng = destinations[0].x;
        let optimizedList = [];
        let totalTimeSec = 0;
        let totalDistanceMeter = 0;
        let usedTmap = false;
        if (optimizedList.length === 0) {
            const startX = currentLng;
            const startY = currentLat;
            const unvisited = [...destinations];
            let route = [];
            let cx = startX;
            let cy = startY;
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
            let improved = true;
            let iterations = 0;
            while (improved && iterations < 1000) {
                improved = false;
                iterations++;
                for (let i = 0; i < route.length - 1; i++) {
                    for (let k = i + 1; k < route.length; k++) {
                        const node_i_minus_1 = i === 0 ? { x: startX, y: startY } : route[i - 1];
                        const node_i = route[i];
                        const node_k = route[k];
                        const node_k_plus_1 = k === route.length - 1 ? null : route[k + 1];
                        const d1 = Math.sqrt(Math.pow(node_i_minus_1.x - node_i.x, 2) + Math.pow(node_i_minus_1.y - node_i.y, 2));
                        const d2 = node_k_plus_1 ? Math.sqrt(Math.pow(node_k.x - node_k_plus_1.x, 2) + Math.pow(node_k.y - node_k_plus_1.y, 2)) : 0;
                        const new_d1 = Math.sqrt(Math.pow(node_i_minus_1.x - node_k.x, 2) + Math.pow(node_i_minus_1.y - node_k.y, 2));
                        const new_d2 = node_k_plus_1 ? Math.sqrt(Math.pow(node_i.x - node_k_plus_1.x, 2) + Math.pow(node_i.y - node_k_plus_1.y, 2)) : 0;
                        if (new_d1 + new_d2 < d1 + d2 - 0.0000001) {
                            const segment = route.slice(i, k + 1).reverse();
                            route.splice(i, segment.length, ...segment);
                            improved = true;
                        }
                    }
                }
            }
            optimizedList = route.map(r => r.request);
        }
        // 데이터베이스에 정렬된 orderIndex 일괄 업데이트
        yield prisma_1.prisma.$transaction(optimizedList.map((reqItem, idx) => prisma_1.prisma.request.update({
            where: { id: reqItem.id },
            data: { orderIndex: idx },
            select: { id: true }
        })));
        // 변경된 요청 목록을 순서대로 다시 반환 (Base64 사진 제외)
        const updatedRequests = yield prisma_1.prisma.request.findMany({
            where: { driverId: driver.id, status: { not: 'COMPLETED' }, partnerId },
            select: prisma_1.REQUEST_LIGHT_SELECT,
            orderBy: { orderIndex: 'asc' }
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '동선 최적화가 완료되었습니다!', requests: updatedRequests });
    }
    catch (error) {
        console.error('관리자 동선 최적화 에러:', error);
        res.status(500).json({ error: '동선 최적화 중 오류가 발생했습니다.' });
    }
}));
// 4. 배정 취소 (기사에게 배정한 수거건 다시 회수)
router.post('/requests/:id/unassign', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { id } = req.params;
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        // 권한 확인
        const request = yield prisma_1.prisma.request.findUnique({
            where: { id },
            select: { id: true, partnerId: true }
        });
        if (!request || request.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없거나 찾을 수 없는 요청입니다.' });
        }
        const updated = yield prisma_1.prisma.request.update({
            where: { id },
            data: (0, requestLifecycleHelpers_1.buildUnassignData)(),
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '기사 배정이 취소되었습니다.', request: updated });
    }
    catch (error) {
        console.error('배정 취소 에러:', error);
        res.status(500).json({ error: '배정 취소 중 오류가 발생했습니다.' });
    }
}));
// 4-1. 일괄 배정 취소
router.post('/requests/batch-unassign', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ error: '취소할 수거 건을 선택해주세요.' });
    }
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        // 권한 확인: 본인의 파트너 ID가 매칭되는 건만 필터링
        const requests = yield prisma_1.prisma.request.findMany({
            where: { id: { in: ids }, partnerId },
            select: { id: true }
        });
        if (requests.length === 0) {
            return res.status(403).json({ error: '권한이 없거나 찾을 수 없는 요청들입니다.' });
        }
        const validIds = requests.map(r => r.id);
        const updatedResult = yield prisma_1.prisma.request.updateMany({
            where: { id: { in: validIds } },
            data: (0, requestLifecycleHelpers_1.buildUnassignData)()
        });
        emitRequestsUpdatedSafely();
        res.json({ message: `${updatedResult.count}건의 배정이 취소되었습니다.` });
    }
    catch (error) {
        console.error('일괄 배정 취소 에러:', error);
        res.status(500).json({ error: '일괄 배정 취소 중 오류가 발생했습니다.' });
    }
}));
// 5. 사장님 본인을 기사로 자동 등록 (원클릭)
router.post('/drivers/self', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const existing = yield prisma_1.prisma.driverProfile.findUnique({ where: { userId: partnerId } });
        if (existing) {
            return res.status(400).json({ error: '이미 사장님 계정으로 기사가 등록되어 있습니다.' });
        }
        const newDriverProfile = yield prisma_1.prisma.driverProfile.create({
            data: {
                userId: partnerId,
                partnerId: partnerId,
                vehicleInfo: '사장님 본인 차량' // 기본값
            },
            include: { user: true }
        });
        res.json({ message: '사장님이 기사로 성공적으로 등록되었습니다.', driver: newDriverProfile });
    }
    catch (error) {
        console.error('사장님 기사 등록 에러:', error);
        res.status(500).json({ error: '기사 등록 중 오류가 발생했습니다.' });
    }
}));
// 최적 동선 기능은 기사(Driver) 전용 API로 이전되었습니다. (driver.ts)
// ==========================================
// [PARTNER 전용] 권역 커스터마이징 (CustomRegion)
// ==========================================
// 권역 목록 조회
router.get('/custom-regions', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const regions = yield prisma_1.prisma.customRegion.findMany({
            where: { partnerId }
        });
        res.json({ regions });
    }
    catch (error) {
        res.status(500).json({ error: '권역 목록 조회 실패' });
    }
}));
// 새 권역 생성
router.post('/custom-regions', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const { name, areas } = req.body; // areas: string[]
        if (!name || !areas || !Array.isArray(areas)) {
            return res.status(400).json({ error: '권역 이름과 지역 목록이 필요합니다.' });
        }
        const newRegion = yield prisma_1.prisma.customRegion.create({
            data: {
                partnerId,
                name,
                areas
            }
        });
        res.json({ message: '권역이 추가되었습니다.', region: newRegion });
    }
    catch (error) {
        console.error('권역 생성 실패:', error);
        res.status(500).json({ error: '권역 생성 실패' });
    }
}));
// 권역 삭제
router.delete('/custom-regions/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const { id } = req.params;
        // 해당 권역이 본인의 것인지 확인
        const region = yield prisma_1.prisma.customRegion.findUnique({ where: { id } });
        if (!region || region.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없습니다.' });
        }
        // 기사들에게 할당된 권역도 SetNull 되도록 schema에 onDelete: SetNull이 설정되어 있음 (또는 cascade)
        // 수동으로 기사들의 customRegionId를 null로 변경
        yield prisma_1.prisma.driverProfile.updateMany({
            where: { customRegionId: id },
            data: { customRegionId: null }
        });
        yield prisma_1.prisma.customRegion.delete({
            where: { id }
        });
        res.json({ message: '권역이 삭제되었습니다.' });
    }
    catch (error) {
        console.error('권역 삭제 실패:', error);
        res.status(500).json({ error: '권역 삭제 실패' });
    }
}));
// 기사의 권역(월별 교대용) 및 정보 수정
router.patch('/drivers/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const driverId = req.params.id;
        const { customRegionId, vehicleInfo, name, phone } = req.body;
        // 본인 기사인지 확인
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { id: driverId },
            include: { user: true }
        });
        if (!driver || driver.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없습니다.' });
        }
        // 권역 유효성 검사
        if (customRegionId) {
            const region = yield prisma_1.prisma.customRegion.findUnique({ where: { id: customRegionId } });
            if (!region || region.partnerId !== partnerId) {
                return res.status(400).json({ error: '유효하지 않은 권역입니다.' });
            }
        }
        const updatedDriverProfile = yield prisma_1.prisma.driverProfile.update({
            where: { id: driverId },
            data: Object.assign({ customRegionId: customRegionId || null }, (vehicleInfo !== undefined && { vehicleInfo })),
            include: { customRegion: true, user: true }
        });
        if (name || phone) {
            yield prisma_1.prisma.user.update({
                where: { id: driver.userId },
                data: Object.assign(Object.assign({}, (name && { name })), (phone && { phone }))
            });
            if (name)
                updatedDriverProfile.user.name = name;
            if (phone)
                updatedDriverProfile.user.phone = phone;
        }
        res.json({ message: '기사 정보가 수정되었습니다.', driver: updatedDriverProfile });
    }
    catch (error) {
        console.error('기사 수정 에러:', error);
        res.status(500).json({ error: '기사 수정 중 오류가 발생했습니다.' });
    }
}));
// 기사 삭제
router.delete('/drivers/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const driverId = req.params.id;
        // 본인 소속 기사인지 확인
        const driver = yield prisma_1.prisma.driverProfile.findUnique({
            where: { id: driverId }
        });
        if (!driver || driver.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없거나 존재하지 않는 기사입니다.' });
        }
        // 기사에게 배정된 수거 건을 미배정 상태로 변경 (수정해 둔 방문 확정일 confirmedDate는 보존)
        yield prisma_1.prisma.request.updateMany({
            where: Object.assign({ driverId: driverId }, requestLifecycleHelpers_1.ACTIVE_DRIVER_WHERE),
            data: (0, requestLifecycleHelpers_1.buildUnassignData)()
        });
        // 완료 또는 취소된 건이 있을 수 있으므로 단순히 driverId만 null 처리
        yield prisma_1.prisma.request.updateMany({
            where: { driverId: driverId, status: { in: ['COMPLETED', 'CANCELLED'] } },
            data: {
                driverId: null
            }
        });
        // 사장님 본인 계정인 경우 User는 놔두고 DriverProfile만 삭제
        if (driver.userId === partnerId) {
            yield prisma_1.prisma.driverProfile.delete({ where: { id: driverId } });
        }
        else {
            yield prisma_1.prisma.driverProfile.delete({ where: { id: driverId } });
            yield prisma_1.prisma.user.delete({ where: { id: driver.userId } });
        }
        res.json({ message: '기사가 성공적으로 삭제되었습니다.' });
    }
    catch (error) {
        console.error('기사 삭제 에러:', error);
        res.status(500).json({ error: '기사 삭제 중 오류가 발생했습니다.' });
    }
}));
// ==========================================
// [PARTNER 전용] 정산 및 통계 기능
// ==========================================
router.get('/stats', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        // 왜: 통계 집계 시 전체 Request 컬럼(Base64 사진 포함)을 메모리에 올리면 RAM이 급증하므로 집계에 필요한 3개 필드만 select함
        const allRequests = yield prisma_1.prisma.request.findMany({
            where: Object.assign({ partnerId: partnerId }, demoExcludeFilter),
            select: {
                status: true,
                actualWeight: true,
                createdAt: true
            },
            orderBy: { createdAt: 'desc' }
        });
        // 전체 통계 계산
        const totalRequests = allRequests.length;
        const completedRequests = allRequests.filter((r) => r.status === 'COMPLETED');
        const totalWeight = completedRequests.reduce((sum, r) => sum + (r.actualWeight || 0), 0);
        const completionRate = totalRequests > 0 ? Math.round((completedRequests.length / totalRequests) * 100) : 0;
        // 월별 통계 (최근 6개월)
        const monthlyStats = [];
        for (let i = 5; i >= 0; i--) {
            const date = new Date();
            date.setMonth(date.getMonth() - i);
            const year = date.getFullYear();
            const month = date.getMonth();
            const monthLabel = `${year}.${String(month + 1).padStart(2, '0')}`;
            const monthRequests = allRequests.filter((r) => {
                const d = new Date(r.createdAt);
                return d.getFullYear() === year && d.getMonth() === month;
            });
            const monthCompleted = monthRequests.filter((r) => r.status === 'COMPLETED');
            const monthWeight = monthCompleted.reduce((sum, r) => sum + (r.actualWeight || 0), 0);
            monthlyStats.push({
                month: monthLabel,
                count: monthRequests.length,
                weight: Math.round(monthWeight * 10) / 10,
                completed: monthCompleted.length,
            });
        }
        res.json({
            summary: {
                totalRequests,
                completedCount: completedRequests.length,
                totalWeight: Math.round(totalWeight * 10) / 10,
                completionRate,
                pendingCount: allRequests.filter((r) => r.status === 'PENDING').length,
                inProgressCount: allRequests.filter((r) => r.status === 'IN_PROGRESS' || r.status === 'SCHEDULED').length,
            },
            monthlyStats,
        });
    }
    catch (error) {
        console.error('통계 조회 에러:', error);
        res.status(500).json({ error: '통계 데이터 조회 실패' });
    }
}));
// ==========================================
// [SUPER_ADMIN 전용] 전국 통합 모니터링
// ==========================================
router.get('/monitoring', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const demoNames = ['김민준', '이서연', '박도윤', '최서윤', '정하준', '강지우', '조서진', '윤하은', '장지호', '임지아',
            '한은우', '오민서', '서윤우', '신채원', '권우진', '황수아', '안건우', '송지율', '유연우', '홍다은', '테스트', '수동접수'];
        // 1. 전체 수거 건 통계 (왜: 전국 수거 건 전체 조회 시 Base64 사진을 제외하여 수백 MB의 RAM 피크를 방지함)
        const allRequestsRaw = yield prisma_1.prisma.request.findMany({
            select: {
                id: true,
                userName: true,
                customerId: true,
                partnerId: true,
                regionId: true,
                status: true,
                actualWeight: true,
                completedDate: true,
                createdAt: true
            },
            orderBy: { createdAt: 'desc' }
        });
        // 더미데이터 필터링: seed_demo 이름이면서 비회원(customerId 없음)이거나 이름에 '테스트' 포함
        const allRequests = allRequestsRaw.filter((r) => {
            const isDemoName = demoNames.includes(r.userName) && !r.customerId;
            const hasTestInName = r.userName.includes('테스트');
            return !isDemoName && !hasTestInName;
        });
        const total = allRequests.length;
        const completed = allRequests.filter((r) => r.status === 'COMPLETED');
        const totalWeight = completed.reduce((s, r) => s + (r.actualWeight || 0), 0);
        // 2. 파트너별 성과 (수거 건수, 완료율, 총 무게)
        // 데모 파트너 제외
        const partners = yield prisma_1.prisma.user.findMany({
            where: {
                role: 'PARTNER',
                NOT: { name: { contains: '데모' } }
            },
            select: { id: true, name: true, businessName: true }
        });
        const partnerStats = partners.map((p) => {
            const pRequests = allRequests.filter((r) => r.partnerId === p.id);
            const pCompleted = pRequests.filter((r) => r.status === 'COMPLETED');
            const pWeight = pCompleted.reduce((s, r) => s + (r.actualWeight || 0), 0);
            const manualCount = pRequests.filter((r) => !r.customerId).length;
            const customerCount = pRequests.filter((r) => r.customerId).length;
            const statsByMonth = {};
            pRequests.forEach((r) => {
                // 정산 기준일: 수거 완료일이 있으면 완료일, 없으면 접수일
                const dateToUse = r.completedDate ? new Date(r.completedDate) : new Date(r.createdAt);
                const monthKey = `${dateToUse.getFullYear()}-${String(dateToUse.getMonth() + 1).padStart(2, '0')}`;
                if (!statsByMonth[monthKey]) {
                    statsByMonth[monthKey] = { requests: 0, completed: 0, weight: 0, manual: 0, customer: 0 };
                }
                statsByMonth[monthKey].requests += 1;
                if (!r.customerId)
                    statsByMonth[monthKey].manual += 1;
                if (r.customerId)
                    statsByMonth[monthKey].customer += 1;
                if (r.status === 'COMPLETED') {
                    statsByMonth[monthKey].completed += 1;
                    statsByMonth[monthKey].weight += (r.actualWeight || 0);
                }
            });
            return {
                id: p.id,
                name: p.businessName || p.name,
                totalRequests: pRequests.length,
                completedCount: pCompleted.length,
                completionRate: pRequests.length > 0 ? Math.round((pCompleted.length / pRequests.length) * 100) : 0,
                totalWeight: Math.round(pWeight * 10) / 10,
                manualCount,
                customerCount,
                statsByMonth
            };
        }).sort((a, b) => b.totalRequests - a.totalRequests);
        // 3. 권역별 현황
        const regions = yield prisma_1.prisma.region.findMany({
            include: { coverages: { include: { partner: true } } }
        });
        const regionStats = regions.map((r) => {
            var _a, _b, _c, _d;
            const rRequests = allRequests.filter((req) => req.regionId === r.id);
            return {
                id: r.id,
                name: `${r.province} ${r.city}${r.town ? ' ' + r.town : ''}`,
                partner: ((_b = (_a = r.coverages[0]) === null || _a === void 0 ? void 0 : _a.partner) === null || _b === void 0 ? void 0 : _b.businessName) || ((_d = (_c = r.coverages[0]) === null || _c === void 0 ? void 0 : _c.partner) === null || _d === void 0 ? void 0 : _d.name) || '미배정',
                requestCount: rRequests.length,
                completedCount: rRequests.filter((req) => req.status === 'COMPLETED').length,
            };
        });
        // 4. 오늘/이번주/이번달 현황
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const weekStart = new Date(todayStart);
        weekStart.setDate(weekStart.getDate() - weekStart.getDay());
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const todayRequests = allRequests.filter((r) => new Date(r.createdAt) >= todayStart);
        const weekRequests = allRequests.filter((r) => new Date(r.createdAt) >= weekStart);
        const monthRequests = allRequests.filter((r) => new Date(r.createdAt) >= monthStart);
        // 5. 월별 트렌드 (최근 6개월)
        const monthlyTrend = [];
        for (let i = 5; i >= 0; i--) {
            const d = new Date();
            d.setMonth(d.getMonth() - i);
            const yr = d.getFullYear(), mo = d.getMonth();
            const mReqs = allRequests.filter((r) => { const c = new Date(r.createdAt); return c.getFullYear() === yr && c.getMonth() === mo; });
            const mWeight = mReqs.filter((r) => r.status === 'COMPLETED').reduce((s, r) => s + (r.actualWeight || 0), 0);
            monthlyTrend.push({ month: `${yr}.${String(mo + 1).padStart(2, '0')}`, count: mReqs.length, weight: Math.round(mWeight * 10) / 10 });
        }
        res.json({
            overview: {
                totalRequests: total,
                completedCount: completed.length,
                totalWeight: Math.round(totalWeight * 10) / 10,
                completionRate: total > 0 ? Math.round((completed.length / total) * 100) : 0,
                pendingCount: allRequests.filter((r) => r.status === 'PENDING').length,
                inProgressCount: allRequests.filter((r) => ['ASSIGNED', 'SCHEDULED', 'IN_PROGRESS'].includes(r.status)).length,
                partnerCount: partners.length,
            },
            period: {
                today: todayRequests.length,
                thisWeek: weekRequests.length,
                thisMonth: monthRequests.length,
            },
            partnerStats,
            regionStats,
            monthlyTrend,
        });
    }
    catch (error) {
        console.error('모니터링 데이터 조회 에러:', error);
        res.status(500).json({ error: '모니터링 데이터 조회 실패' });
    }
}));
// ==========================================
// [DEBUG] 권역 매칭 디버그 엔드포인트 (임시)
// ==========================================
router.get('/debug/regions', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const regions = yield prisma_1.prisma.region.findMany({
            include: { coverages: { include: { partner: { select: { id: true, name: true, businessName: true } } } } }
        });
        const recentRequests = yield prisma_1.prisma.request.findMany({
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: { id: true, address: true, partnerId: true, regionId: true, status: true, createdAt: true }
        });
        res.json({ regions, recentRequests });
    }
    catch (error) {
        res.status(500).json({ error: 'debug error', details: String(error) });
    }
}));
// [DEBUG] 8개 시 80개 랜덤 수거 신청 시드 데이터 생성
router.post('/debug/seed-suwon', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const realAddresses = [
            // 수원시
            { address: "경기도 수원시 장안구 조원동 893", sigungu: "수원시 장안구", bname: "조원동", city: "수원시" },
            { address: "경기도 수원시 권선구 권선동 1234", sigungu: "수원시 권선구", bname: "권선동", city: "수원시" },
            { address: "경기도 수원시 팔달구 매산로1가 18", sigungu: "수원시 팔달구", bname: "매산로1가", city: "수원시" },
            { address: "경기도 수원시 영통구 원천동 593", sigungu: "수원시 영통구", bname: "원천동", city: "수원시" },
            { address: "경기도 수원시 장안구 송죽동 382-6", sigungu: "수원시 장안구", bname: "송죽동", city: "수원시" },
            { address: "경기도 수원시 권선구 탑동 903", sigungu: "수원시 권선구", bname: "탑동", city: "수원시" },
            { address: "경기도 수원시 팔달구 인계동 1111", sigungu: "수원시 팔달구", bname: "인계동", city: "수원시" },
            { address: "경기도 수원시 영통구 매탄동 1268", sigungu: "수원시 영통구", bname: "매탄동", city: "수원시" },
            { address: "경기도 수원시 팔달구 화서동 410-1", sigungu: "수원시 팔달구", bname: "화서동", city: "수원시" },
            { address: "경기도 수원시 권선구 세류동 1146", sigungu: "수원시 권선구", bname: "세류동", city: "수원시" },
            // 용인시
            { address: "경기도 용인시 처인구 삼가동 556", sigungu: "용인시 처인구", bname: "삼가동", city: "용인시" },
            { address: "경기도 용인시 기흥구 구갈동 358-6", sigungu: "용인시 기흥구", bname: "구갈동", city: "용인시" },
            { address: "경기도 용인시 수지구 풍덕천동 720", sigungu: "용인시 수지구", bname: "풍덕천동", city: "용인시" },
            { address: "경기도 용인시 기흥구 보정동 1264", sigungu: "용인시 기흥구", bname: "보정동", city: "용인시" },
            { address: "경기도 용인시 수지구 동천동 899", sigungu: "용인시 수지구", bname: "동천동", city: "용인시" },
            { address: "경기도 용인시 처인구 역북동 754", sigungu: "용인시 처인구", bname: "역북동", city: "용인시" },
            { address: "경기도 용인시 기흥구 신갈동 58", sigungu: "용인시 기흥구", bname: "신갈동", city: "용인시" },
            { address: "경기도 용인시 기흥구 마북동 524", sigungu: "용인시 기흥구", bname: "마북동", city: "용인시" },
            { address: "경기도 용인시 수지구 상현동 254", sigungu: "용인시 수지구", bname: "상현동", city: "용인시" },
            { address: "경기도 용인시 처인구 고림동 502", sigungu: "용인시 처인구", bname: "고림동", city: "용인시" },
            // 성남시
            { address: "경기도 성남시 수정구 태평동 7288", sigungu: "성남시 수정구", bname: "태평동", city: "성남시" },
            { address: "경기도 성남시 중원구 성남동 4165", sigungu: "성남시 중원구", bname: "성남동", city: "성남시" },
            { address: "경기도 성남시 분당구 야탑동 341", sigungu: "성남시 분당구", bname: "야탑동", city: "성남시" },
            { address: "경기도 성남시 분당구 서현동 256", sigungu: "성남시 분당구", bname: "서현동", city: "성남시" },
            { address: "경기도 성남시 분당구 정자동 178", sigungu: "성남시 분당구", bname: "정자동", city: "성남시" },
            { address: "경기도 성남시 수정구 수진동 2959", sigungu: "성남시 수정구", bname: "수진동", city: "성남시" },
            { address: "경기도 성남시 중원구 금광동 140", sigungu: "성남시 중원구", bname: "금광동", city: "성남시" },
            { address: "경기도 성남시 분당구 백현동 541", sigungu: "성남시 분당구", bname: "백현동", city: "성남시" },
            { address: "경기도 성남시 분당구 판교동 595", sigungu: "성남시 분당구", bname: "판교동", city: "성남시" },
            { address: "경기도 성남시 수정구 신흥동 2465", sigungu: "성남시 수정구", bname: "신흥동", city: "성남시" },
            // 고양시
            { address: "경기도 고양시 덕양구 화정동 963", sigungu: "고양시 덕양구", bname: "화정동", city: "고양시" },
            { address: "경기도 고양시 일산동구 마두동 812", sigungu: "고양시 일산동구", bname: "마두동", city: "고양시" },
            { address: "경기도 고양시 일산서구 대화동 2605", sigungu: "고양시 일산서구", bname: "대화동", city: "고양시" },
            { address: "경기도 고양시 덕양구 행신동 995", sigungu: "고양시 덕양구", bname: "행신동", city: "고양시" },
            { address: "경기도 고양시 일산동구 장항동 906", sigungu: "고양시 일산동구", bname: "장항동", city: "고양시" },
            { address: "경기도 고양시 일산서구 주엽동 109", sigungu: "고양시 일산서구", bname: "주엽동", city: "고양시" },
            { address: "경기도 고양시 덕양구 성사동 704", sigungu: "고양시 덕양구", bname: "성사동", city: "고양시" },
            { address: "경기도 고양시 일산동구 정발산동 1248", sigungu: "고양시 일산동구", bname: "정발산동", city: "고양시" },
            { address: "경기도 고양시 일산서구 탄현동 1640", sigungu: "고양시 일산서구", bname: "탄현동", city: "고양시" },
            { address: "경기도 고양시 덕양구 토당동 856", sigungu: "고양시 덕양구", bname: "토당동", city: "고양시" },
            // 안양시
            { address: "경기도 안양시 만안구 안양동 622-26", sigungu: "안양시 만안구", bname: "안양동", city: "안양시" },
            { address: "경기도 안양시 동안구 호계동 1039-3", sigungu: "안양시 동안구", bname: "호계동", city: "안양시" },
            { address: "경기도 안양시 동안구 평촌동 895", sigungu: "안양시 동안구", bname: "평촌동", city: "안양시" },
            { address: "경기도 안양시 만안구 석수동 260", sigungu: "안양시 만안구", bname: "석수동", city: "안양시" },
            { address: "경기도 안양시 만안구 박달동 68-1", sigungu: "안양시 만안구", bname: "박달동", city: "안양시" },
            { address: "경기도 안양시 동안구 비산동 1115", sigungu: "안양시 동안구", bname: "비산동", city: "안양시" },
            { address: "경기도 안양시 동안구 관양동 1587", sigungu: "안양시 동안구", bname: "관양동", city: "안양시" },
            { address: "경기도 안양시 만안구 안양동 707-285", sigungu: "안양시 만안구", bname: "안양동", city: "안양시" },
            { address: "경기도 안양시 동안구 호계동 1051", sigungu: "안양시 동안구", bname: "호계동", city: "안양시" },
            { address: "경기도 안양시 동안구 비산동 1111", sigungu: "안양시 동안구", bname: "비산동", city: "안양시" },
            // 안산시
            { address: "경기도 안산시 단원구 고잔동 528", sigungu: "안산시 단원구", bname: "고잔동", city: "안산시" },
            { address: "경기도 안산시 상록구 사동 1271", sigungu: "안산시 상록구", bname: "사동", city: "안산시" },
            { address: "경기도 안산시 단원구 초지동 666", sigungu: "안산시 단원구", bname: "초지동", city: "안산시" },
            { address: "경기도 안산시 상록구 본오동 871", sigungu: "안산시 상록구", bname: "본오동", city: "안산시" },
            { address: "경기도 안산시 단원구 선부동 1070", sigungu: "안산시 단원구", bname: "선부동", city: "안산시" },
            { address: "경기도 안산시 상록구 성포동 593", sigungu: "안산시 상록구", bname: "성포동", city: "안산시" },
            { address: "경기도 안산시 단원구 와동 836", sigungu: "안산시 단원구", bname: "와동", city: "안산시" },
            { address: "경기도 안산시 상록구 일동 651", sigungu: "안산시 상록구", bname: "일동", city: "안산시" },
            { address: "경기도 안산시 단원구 신길동 1686", sigungu: "안산시 단원구", bname: "신길동", city: "안산시" },
            { address: "경기도 안산시 상록구 월피동 508", sigungu: "안산시 상록구", bname: "월피동", city: "안산시" },
            // 부천시
            { address: "경기도 부천시 원미구 중동 1156", sigungu: "부천시 원미구", bname: "중동", city: "부천시" },
            { address: "경기도 부천시 원미구 상동 548-4", sigungu: "부천시 원미구", bname: "상동", city: "부천시" },
            { address: "경기도 부천시 소사구 송내동 387", sigungu: "부천시 소사구", bname: "송내동", city: "부천시" },
            { address: "경기도 부천시 오정구 오정동 736", sigungu: "부천시 오정구", bname: "오정동", city: "부천시" },
            { address: "경기도 부천시 소사구 역곡동 73-1", sigungu: "부천시 소사구", bname: "역곡동", city: "부천시" },
            { address: "경기도 부천시 원미구 심곡동 175-6", sigungu: "부천시 원미구", bname: "심곡동", city: "부천시" },
            { address: "경기도 부천시 오정구 고강동 302", sigungu: "부천시 오정구", bname: "고강동", city: "부천시" },
            { address: "경기도 부천시 소사구 심곡본동 544", sigungu: "부천시 소사구", bname: "심곡본동", city: "부천시" },
            { address: "경기도 부천시 원미구 춘의동 169", sigungu: "부천시 원미구", bname: "춘의동", city: "부천시" },
            { address: "경기도 부천시 오정구 원종동 281", sigungu: "부천시 오정구", bname: "원종동", city: "부천시" },
            // 광명시
            { address: "경기도 광명시 철산동 418", sigungu: "광명시", bname: "철산동", city: "광명시" },
            { address: "경기도 광명시 하안동 610", sigungu: "광명시", bname: "하안동", city: "광명시" },
            { address: "경기도 광명시 소하동 1344", sigungu: "광명시", bname: "소하동", city: "광명시" },
            { address: "경기도 광명시 광명동 158-970", sigungu: "광명시", bname: "광명동", city: "광명시" },
            { address: "경기도 광명시 일직동 500", sigungu: "광명시", bname: "일직동", city: "광명시" },
            { address: "경기도 광명시 철산동 442", sigungu: "광명시", bname: "철산동", city: "광명시" },
            { address: "경기도 광명시 하안동 63-4", sigungu: "광명시", bname: "하안동", city: "광명시" },
            { address: "경기도 광명시 소하동 1271", sigungu: "광명시", bname: "소하동", city: "광명시" },
            { address: "경기도 광명시 광명동 164", sigungu: "광명시", bname: "광명동", city: "광명시" },
            { address: "경기도 광명시 일직동 508", sigungu: "광명시", bname: "일직동", city: "광명시" }
        ];
        const names = ['김민준', '이서연', '박도윤', '최서윤', '정하준', '강지우', '조서진', '윤하은', '장지호', '임지아',
            '한은우', '오민서', '서윤우', '신채원', '권우진', '황수아', '안건우', '송지율', '유연우', '홍다은'];
        const volumes = ['헌옷 15kg', '헌옷 25kg, 신발 3켤레', '30kg 이상 (마대자루 2개)', '소량 (10kg 내외)', '옷 20kg, 가방 5개'];
        yield prisma_1.prisma.request.deleteMany({
            where: { userName: { in: names } }
        });
        let count = 0;
        const requestDataToInsert = [];
        // 캐시용 Region 조회 맵
        const regionCache = {};
        for (const item of realAddresses) {
            if (!regionCache[item.city]) {
                let region = yield prisma_1.prisma.region.findFirst({
                    where: { province: '경기도', city: item.city, town: null }
                });
                if (!region) {
                    region = yield prisma_1.prisma.region.create({
                        data: { province: '경기도', city: item.city, town: null }
                    });
                }
                regionCache[item.city] = region.id;
            }
            requestDataToInsert.push({
                userName: names[Math.floor(Math.random() * names.length)],
                phone: `010-${Math.floor(1000 + Math.random() * 9000)}-${Math.floor(1000 + Math.random() * 9000)}`,
                address: item.address,
                detailAddress: Math.floor(Math.random() * 20 + 1) + '층',
                zipCode: '1' + Math.floor(1000 + Math.random() * 9000),
                sigungu: item.sigungu,
                bname: item.bname,
                desiredDate: new Date(),
                estimatedVolume: volumes[Math.floor(Math.random() * volumes.length)],
                status: 'PENDING',
                partnerId: null,
                regionId: regionCache[item.city],
            });
            count++;
        }
        yield prisma_1.prisma.request.createMany({
            data: requestDataToInsert
        });
        res.json({ message: `Successfully seeded ${count} requests.` });
    }
    catch (error) {
        res.status(500).json({ error: String(error) });
    }
}));
// [DEBUG] 데모 데이터 일괄 삭제
router.post('/debug/clear-demo', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const names = ['김민준', '이서연', '박도윤', '최서윤', '정하준', '강지우', '조서진', '윤하은', '장지호', '임지아',
            '한은우', '오민서', '서윤우', '신채원', '권우진', '황수아', '안건우', '송지율', '유연우', '홍다은'];
        const result = yield prisma_1.prisma.request.deleteMany({
            where: { userName: { in: names } }
        });
        res.json({ message: `데모 데이터 ${result.count}건이 안전하게 삭제되었습니다.` });
    }
    catch (error) {
        console.error('데모 삭제 에러:', error);
        res.status(500).json({ error: '데모 데이터 삭제 실패' });
    }
}));
// [DEBUG] 동(town) 단위 Region을 시(city) 단위로 통합 마이그레이션
router.post('/debug/migrate-regions', (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // 1. town이 null이 아닌 (동 단위) Region 목록 조회
        const townRegions = yield prisma_1.prisma.region.findMany({
            where: { town: { not: null } },
            include: { coverages: true }
        });
        let migratedCount = 0;
        for (const oldRegion of townRegions) {
            // 2. 해당 시(city) 단위 Region이 이미 있는지 확인
            let cityRegion = yield prisma_1.prisma.region.findFirst({
                where: { province: oldRegion.province, city: oldRegion.city, town: null }
            });
            // 없으면 생성
            if (!cityRegion) {
                cityRegion = yield prisma_1.prisma.region.create({
                    data: { province: oldRegion.province, city: oldRegion.city, town: null }
                });
            }
            // 3. 기존 Coverage를 새 시 단위 Region으로 이전
            for (const coverage of oldRegion.coverages) {
                // 이미 동일한 Coverage가 있는지 확인
                const existing = yield prisma_1.prisma.coverage.findFirst({
                    where: { partnerId: coverage.partnerId, regionId: cityRegion.id }
                });
                if (!existing) {
                    yield prisma_1.prisma.coverage.create({
                        data: { partnerId: coverage.partnerId, regionId: cityRegion.id }
                    });
                }
                // 기존 동 단위 Coverage 삭제
                yield prisma_1.prisma.coverage.delete({ where: { id: coverage.id } });
            }
            // 4. 기존 Request의 regionId도 시 단위로 업데이트
            yield prisma_1.prisma.request.updateMany({
                where: { regionId: oldRegion.id },
                data: { regionId: cityRegion.id }
            });
            // 5. 기존 동 단위 Region 삭제
            yield prisma_1.prisma.region.delete({ where: { id: oldRegion.id } });
            migratedCount++;
        }
        // 6. 기존 미배정 요청을 PENDING 상태로 리셋 (새 선착순 시스템에 맞게)
        const resetResult = yield prisma_1.prisma.request.updateMany({
            where: { partnerId: null, status: { not: 'COMPLETED' } },
            data: { status: 'PENDING' }
        });
        res.json({
            message: `${migratedCount}개 동 단위 권역을 시 단위로 통합 완료. ${resetResult.count}건 미배정 요청 PENDING 초기화.`,
            migratedRegions: migratedCount,
            resetRequests: resetResult.count
        });
    }
    catch (error) {
        console.error('마이그레이션 오류:', error);
        res.status(500).json({ error: 'migration error', details: String(error) });
    }
}));
// ==========================================
// [PARTNER 전용] 환경 설정 (단가, 알림톡 설정)
// ==========================================
// 파트너 본인의 설정 정보 조회
router.get('/settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const partner = yield prisma_1.prisma.user.findUnique({
            where: { id: partnerId },
            select: { pricePerKg: true, useBizMessage: true, useCrmAutomation: true, useChat: true, eventText: true, eventIsActive: true }
        });
        if (!partner) {
            return res.status(404).json({ error: '파트너 정보를 찾을 수 없습니다.' });
        }
        // 파트너별 커스텀 단가표 조회
        const priceItems = yield prisma_1.prisma.partnerPriceItem.findMany({
            where: { partnerId },
            orderBy: { createdAt: 'asc' }
        });
        res.json({ settings: partner, priceItems });
    }
    catch (error) {
        console.error('환경 설정 조회 에러:', error);
        res.status(500).json({ error: '환경 설정 조회에 실패했습니다.' });
    }
}));
// 파트너 본인의 설정 정보 업데이트
router.patch('/settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const partnerId = req.user.partnerId || req.user.userId;
    const { pricePerKg, useBizMessage, useCrmAutomation, useChat, eventText, eventIsActive } = req.body;
    try {
        const updatedPartner = yield prisma_1.prisma.user.update({
            where: { id: partnerId },
            data: {
                pricePerKg: pricePerKg !== undefined ? Number(pricePerKg) : undefined,
                useBizMessage: useBizMessage !== undefined ? Boolean(useBizMessage) : undefined,
                useChat: useChat !== undefined ? Boolean(useChat) : undefined,
                useCrmAutomation: useCrmAutomation !== undefined ? Boolean(useCrmAutomation) : undefined,
                eventText: eventText !== undefined ? eventText : undefined,
                eventIsActive: eventIsActive !== undefined ? Boolean(eventIsActive) : undefined
            },
            select: { pricePerKg: true, useBizMessage: true, useCrmAutomation: true, useChat: true, eventText: true, eventIsActive: true }
        });
        res.json({ message: '환경 설정이 저장되었습니다.', settings: updatedPartner });
    }
    catch (error) {
        console.error('환경 설정 저장 오류:', error);
        res.status(500).json({ message: '설정 저장 중 오류가 발생했습니다.' });
    }
}));
// 파트너별 커스텀 단가표 일괄 저장 (upsert 방식)
// 왜 upsert인가: 카테고리가 이미 존재하면 업데이트, 없으면 생성
router.put('/price-table', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const partnerId = req.user.partnerId || req.user.userId;
    const { items } = req.body;
    try {
        if (!items || items.length === 0) {
            return res.status(400).json({ error: '단가표 항목이 필요합니다.' });
        }
        // 트랜잭션으로 일괄 upsert (전체 단가표를 한 번에 저장)
        yield prisma_1.prisma.$transaction(items.map(item => prisma_1.prisma.partnerPriceItem.upsert({
            where: { partnerId_category: { partnerId, category: item.category } },
            update: {
                label: item.label,
                unitPrice: item.unitPrice,
                unitType: item.unitType,
                icon: item.icon || ''
            },
            create: {
                partnerId,
                category: item.category,
                label: item.label,
                unitPrice: item.unitPrice,
                unitType: item.unitType,
                icon: item.icon || ''
            }
        })));
        // 저장 후 최신 단가표 반환
        const priceItems = yield prisma_1.prisma.partnerPriceItem.findMany({
            where: { partnerId },
            orderBy: { createdAt: 'asc' }
        });
        res.json({ message: '단가표가 저장되었습니다.', priceItems });
    }
    catch (error) {
        console.error('단가표 저장 오류:', error);
        res.status(500).json({ error: '단가표 저장 중 오류가 발생했습니다.' });
    }
}));
// 전역 공지사항 및 홈페이지 이벤트·대표번호 설정 가져오기
router.get('/global-settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        let settings = yield prisma_1.prisma.globalSettings.findUnique({ where: { id: 'global' } });
        if (!settings) {
            settings = yield prisma_1.prisma.globalSettings.create({
                data: { id: 'global', globalNotice: '', noticeIsActive: false, globalNoticeDetail: '' }
            });
        }
        const representativePhone = yield (0, representativePhoneService_1.getRepresentativePhone)();
        const { deletePassword: _dp, geminiApiKey: _gk } = settings, safeSettings = __rest(settings, ["deletePassword", "geminiApiKey"]);
        res.json(Object.assign(Object.assign({}, safeSettings), { representativePhone, eventProofImages: (0, eventProofUtils_1.normalizeEventProofImages)(settings.eventProofImages) }));
    }
    catch (error) {
        console.error('전역 설정 가져오기 오류:', error);
        res.status(500).json({ message: '전역 설정 로드 중 오류가 발생했습니다.' });
    }
}));
// 전역 공지사항 및 홈페이지 이벤트·대표번호 설정 업데이트
router.patch('/global-settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const { globalNotice, noticeIsActive, globalNoticeDetail } = req.body;
    // 인증샷 배열이 전달된 경우 형식/용량/개수 검증
    let validatedProofImages = undefined;
    if (req.body.eventProofImages !== undefined) {
        const validation = (0, eventProofUtils_1.validateEventProofImagesInput)(req.body.eventProofImages);
        if (!validation.ok) {
            return res.status(400).json({ error: validation.error, message: validation.error });
        }
        validatedProofImages = validation.images;
    }
    const normalizedProofTitle = req.body.eventProofTitle !== undefined ? (0, eventProofUtils_1.normalizeEventProofTitle)(req.body.eventProofTitle) : undefined;
    try {
        const updatedSettings = yield prisma_1.prisma.globalSettings.upsert({
            where: { id: 'global' },
            update: {
                globalNotice: globalNotice !== undefined ? String(globalNotice) : undefined,
                noticeIsActive: noticeIsActive !== undefined ? Boolean(noticeIsActive) : undefined,
                globalNoticeDetail: globalNoticeDetail !== undefined ? String(globalNoticeDetail) : undefined,
                popupImageUrl: req.body.popupImageUrl !== undefined ? req.body.popupImageUrl : undefined,
                popupIsActive: req.body.popupIsActive !== undefined ? Boolean(req.body.popupIsActive) : undefined,
                eventYoutubeUrl: req.body.eventYoutubeUrl !== undefined ? req.body.eventYoutubeUrl : undefined,
                eventProofTitle: normalizedProofTitle,
                eventProofImages: validatedProofImages !== undefined ? validatedProofImages : undefined
            },
            create: {
                id: 'global',
                globalNotice: globalNotice !== undefined ? String(globalNotice) : '',
                noticeIsActive: noticeIsActive !== undefined ? Boolean(noticeIsActive) : false,
                globalNoticeDetail: globalNoticeDetail !== undefined ? String(globalNoticeDetail) : '',
                popupImageUrl: req.body.popupImageUrl !== undefined ? req.body.popupImageUrl : null,
                popupIsActive: req.body.popupIsActive !== undefined ? Boolean(req.body.popupIsActive) : false,
                eventYoutubeUrl: req.body.eventYoutubeUrl !== undefined ? req.body.eventYoutubeUrl : null,
                eventProofTitle: normalizedProofTitle !== null && normalizedProofTitle !== void 0 ? normalizedProofTitle : null,
                eventProofImages: validatedProofImages !== null && validatedProofImages !== void 0 ? validatedProofImages : []
            }
        });
        if (req.body.representativePhone !== undefined) {
            yield (0, representativePhoneService_1.saveRepresentativePhone)(String(req.body.representativePhone || ''));
        }
        const representativePhone = yield (0, representativePhoneService_1.getRepresentativePhone)();
        const { deletePassword: _dp, geminiApiKey: _gk } = updatedSettings, safeSettings = __rest(updatedSettings, ["deletePassword", "geminiApiKey"]);
        res.json({
            message: '설정이 저장되었습니다.',
            settings: Object.assign(Object.assign({}, safeSettings), { representativePhone, eventProofImages: (0, eventProofUtils_1.normalizeEventProofImages)(updatedSettings.eventProofImages) })
        });
    }
    catch (error) {
        console.error('전역 설정 저장 오류:', error);
        res.status(500).json({ message: '전역 설정 저장 중 오류가 발생했습니다.' });
    }
}));
// 비회원 수동 접수(전화 접수) API
router.post('/requests/manual', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const requestData = req.body;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        let province = '';
        let city = '';
        const addressParts = (requestData.address || '').split(' ');
        province = addressParts[0] || '';
        if (province === '경기')
            province = '경기도';
        city = addressParts[1] || '';
        let regionId = null;
        if (province && city) {
            const region = yield prisma_1.prisma.region.findFirst({
                where: { province, city }
            });
            if (region) {
                regionId = region.id;
            }
        }
        const newRequest = yield prisma_1.prisma.request.create({
            data: {
                userName: requestData.userName || '수동접수',
                phone: requestData.phone || '010-0000-0000',
                address: requestData.address,
                detailAddress: requestData.detailAddress || '',
                zipCode: requestData.zipCode || '00000',
                sigungu: city,
                bname: addressParts[2] || null,
                desiredDate: requestData.desiredDate ? new Date(requestData.desiredDate) : new Date(),
                estimatedVolume: requestData.estimatedVolume || '수동 접수 (상세불명)',
                status: 'ASSIGNED', // 사장님이 직접 등록하므로 바로 수락 및 배정 탭으로 이동
                partnerId,
                regionId,
                customerId: null, // 비회원
                requestSource: 'MANUAL',
            },
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        res.status(201).json({ message: '수동 접수가 완료되었습니다.', request: newRequest });
    }
    catch (error) {
        console.error('수동 접수 에러:', error);
        res.status(500).json({ error: '수동 접수 중 오류가 발생했습니다.' });
    }
}));
// ============================================
// 수거 요청 정보 수정 API (이름, 연락처, 주소 등)
// ============================================
router.patch('/requests/:id', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const requestId = req.params.id;
    const updateData = req.body;
    const partnerId = req.user.partnerId || req.user.userId;
    try {
        const existingReq = yield prisma_1.prisma.request.findUnique({
            where: { id: requestId },
            select: { id: true, partnerId: true, status: true, desiredDate: true, confirmedDate: true }
        });
        if (!existingReq) {
            return res.status(404).json({ error: '요청을 찾을 수 없습니다.' });
        }
        if (req.user.role === 'PARTNER' && existingReq.partnerId && existingReq.partnerId !== partnerId) {
            return res.status(403).json({ error: '수정 권한이 없습니다.' });
        }
        // 왜: '[주소확인필요]' 상태였던 문자 접수건을 사장님이 정식 도로명 주소로 수정하거나 카카오 주소검색으로 변경했을 때
        // 시/군/구(sigungu), 법정동(bname), 권역(regionId)까지 함께 갱신되어야 지도 배차 및 지역별 통계에 정확히 잡힙니다.
        let nextSigungu = undefined;
        let nextRegionId = undefined;
        const { province, city } = (0, requestLifecycleHelpers_1.extractProvinceAndCity)(updateData.address, updateData.sigungu);
        if (city) {
            nextSigungu = city;
            if (province) {
                const matchedRegion = yield prisma_1.prisma.region.findFirst({ where: { province, city } });
                if (matchedRegion)
                    nextRegionId = matchedRegion.id;
            }
        }
        const nextBname = updateData.bname !== undefined && String(updateData.bname).trim()
            ? String(updateData.bname).trim()
            : undefined;
        const patchData = (0, requestLifecycleHelpers_1.buildAdminRequestPatchData)(existingReq, updateData, {
            sigungu: nextSigungu,
            bname: nextBname,
            regionId: nextRegionId,
        });
        const updatedRequest = yield prisma_1.prisma.request.update({
            where: { id: requestId },
            data: patchData,
            select: prisma_1.REQUEST_LIGHT_SELECT
        });
        emitRequestsUpdatedSafely();
        res.json({ message: '수거 요청이 수정되었습니다.', request: updatedRequest });
    }
    catch (error) {
        console.error('수거 요청 수정 에러:', error);
        res.status(500).json({ error: '수정 중 오류가 발생했습니다.' });
    }
}));
// ============================================
// 전체 기사 하루 정산 통계 조회
// ============================================
// ============================================
// 전체 기사 하루(또는 기간) 정산 통계 조회
// ============================================
router.get('/drivers/daily-stats', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const partnerId = req.user.partnerId || req.user.userId;
        const { date, startDate, endDate } = req.query;
        // 이 파트너 소속의 기사들 찾기
        const drivers = yield prisma_1.prisma.driverProfile.findMany({
            where: { partnerId },
            include: { user: true }
        });
        const driverIds = drivers.map(d => d.id);
        let dateFilter = {};
        if (startDate && endDate) {
            const start = new Date(startDate + 'T00:00:00.000Z');
            const end = new Date(endDate + 'T23:59:59.999Z');
            start.setHours(start.getHours() - 9);
            end.setHours(end.getHours() - 9);
            dateFilter = { completedDate: { gte: start, lte: end } };
        }
        else if (date) {
            const startOfDay = new Date(date + 'T00:00:00.000Z');
            const endOfDay = new Date(date + 'T23:59:59.999Z');
            startOfDay.setHours(startOfDay.getHours() - 9);
            endOfDay.setHours(endOfDay.getHours() - 9);
            dateFilter = { completedDate: { gte: startOfDay, lte: endOfDay } };
        }
        else {
            const now = new Date();
            now.setHours(now.getHours() + 9);
            const yyyy = now.getFullYear();
            const mm = String(now.getMonth() + 1).padStart(2, '0');
            const dd = String(now.getDate()).padStart(2, '0');
            const startOfDay = new Date(`${yyyy}-${mm}-${dd}T00:00:00.000Z`);
            const endOfDay = new Date(`${yyyy}-${mm}-${dd}T23:59:59.999Z`);
            startOfDay.setHours(startOfDay.getHours() - 9);
            endOfDay.setHours(endOfDay.getHours() - 9);
            dateFilter = { completedDate: { gte: startOfDay, lte: endOfDay } };
        }
        // 왜: 기사별 기간/일일 통계 계산 시 collectionItems.photoUrl(Base64)을 제외하여 RAM 사용량과 DB I/O를 절감함
        const completedRequests = yield prisma_1.prisma.request.findMany({
            where: Object.assign(Object.assign({ driverId: { in: driverIds }, status: 'COMPLETED' }, dateFilter), demoExcludeFilter),
            select: {
                driverId: true,
                actualWeight: true,
                totalPrice: true,
                completedDate: true,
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
        // 날짜 + 기사별로 그룹화
        // 결과 형태: { "2026-07-01": { "driver1": {count, weight, price}, ... } }
        const results = [];
        // completedRequests를 돌면서 date 추출
        const grouped = {};
        completedRequests.forEach((req) => {
            var _a;
            if (!req.completedDate)
                return;
            const d = new Date(req.completedDate);
            d.setHours(d.getHours() + 9); // KST 보정
            const dateStr = d.toISOString().split('T')[0];
            if (!grouped[dateStr])
                grouped[dateStr] = {};
            if (!grouped[dateStr][req.driverId]) {
                grouped[dateStr][req.driverId] = {
                    date: dateStr,
                    driverId: req.driverId,
                    count: 0,
                    totalWeight: 0,
                    totalPrice: 0,
                    categoryStats: {}
                };
            }
            grouped[dateStr][req.driverId].count += 1;
            grouped[dateStr][req.driverId].totalWeight += (req.actualWeight || 0);
            grouped[dateStr][req.driverId].totalPrice += (req.totalPrice || 0);
            (_a = req.collectionItems) === null || _a === void 0 ? void 0 : _a.forEach((item) => {
                if (!grouped[dateStr][req.driverId].categoryStats[item.categoryLabel]) {
                    grouped[dateStr][req.driverId].categoryStats[item.categoryLabel] = { categoryLabel: item.categoryLabel, quantity: 0, subtotal: 0, unitType: item.unitType };
                }
                grouped[dateStr][req.driverId].categoryStats[item.categoryLabel].quantity += item.quantity;
                grouped[dateStr][req.driverId].categoryStats[item.categoryLabel].subtotal += item.subtotal;
            });
        });
        // 만약 단일 날짜(date) 쿼리라면 기존처럼 평탄화된 배열로 리턴 (호환성)
        if (date || (!startDate && !endDate)) {
            const statsMap = {};
            drivers.forEach(d => {
                statsMap[d.id] = { driverId: d.id, driverName: d.user.name, count: 0, totalWeight: 0, totalPrice: 0, categoryStats: {} };
            });
            completedRequests.forEach((req) => {
                var _a;
                if (statsMap[req.driverId]) {
                    statsMap[req.driverId].count += 1;
                    statsMap[req.driverId].totalWeight += (req.actualWeight || 0);
                    statsMap[req.driverId].totalPrice += (req.totalPrice || 0);
                    (_a = req.collectionItems) === null || _a === void 0 ? void 0 : _a.forEach((item) => {
                        if (!statsMap[req.driverId].categoryStats[item.categoryLabel]) {
                            statsMap[req.driverId].categoryStats[item.categoryLabel] = { categoryLabel: item.categoryLabel, quantity: 0, subtotal: 0, unitType: item.unitType };
                        }
                        statsMap[req.driverId].categoryStats[item.categoryLabel].quantity += item.quantity;
                        statsMap[req.driverId].categoryStats[item.categoryLabel].subtotal += item.subtotal;
                    });
                }
            });
            const flatResults = Object.values(statsMap).map((s) => (Object.assign(Object.assign({}, s), { categoryStats: Object.values(s.categoryStats) })));
            return res.json(flatResults);
        }
        // startDate, endDate 쿼리라면 배열로 리턴
        Object.keys(grouped).forEach(dateStr => {
            Object.keys(grouped[dateStr]).forEach(driverId => {
                const driverStats = grouped[dateStr][driverId];
                driverStats.categoryStats = Object.values(driverStats.categoryStats);
                results.push(driverStats);
            });
        });
        res.json(results);
    }
    catch (error) {
        console.error('관리자 기사 통계 조회 실패:', error);
        res.status(500).json({ error: '기사별 통계를 불러오는데 실패했습니다.' });
    }
}));
// ==========================================
// [마케팅 센터 / CRM] 고객 목록 집계 API
// ==========================================
router.get('/crm/customers', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN', 'PARTNER']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    try {
        const userRole = req.user.role;
        const userId = req.user.id;
        // 파트너인 경우 본인 업체의 수거건만, 슈퍼관리자는 전체
        const whereClause = userRole === 'PARTNER'
            ? { partnerId: userId, status: 'COMPLETED' }
            : { status: 'COMPLETED' };
        // 왜: CRM 고객 통계 집계 시 완료된 수거 건들의 Base64 사진(itemPhotoUrl 등)이 전부 메모리에 적재되는 것을 방지하기 위해 집계 대상 컬럼만 select함
        const completedRequests = yield prisma_1.prisma.request.findMany({
            where: whereClause,
            select: {
                phone: true,
                userName: true,
                address: true,
                detailAddress: true,
                actualWeight: true,
                totalPrice: true,
                completedDate: true,
                createdAt: true,
                driver: { select: { user: { select: { name: true } } } }
            },
            orderBy: { completedDate: 'desc' }
        });
        const customerMap = {};
        for (const r of completedRequests) {
            // 휴대폰 번호를 기준으로 고객을 식별
            const phone = r.phone;
            if (!phone)
                continue;
            if (!customerMap[phone]) {
                customerMap[phone] = {
                    phone,
                    userName: r.userName,
                    address: r.address,
                    detailAddress: r.detailAddress || '',
                    totalRequests: 0,
                    totalWeight: 0,
                    totalPaid: 0,
                    lastRequestDate: r.completedDate,
                    lastDriverName: ((_b = (_a = r.driver) === null || _a === void 0 ? void 0 : _a.user) === null || _b === void 0 ? void 0 : _b.name) || '알 수 없음',
                    joinDate: r.createdAt
                };
            }
            const customer = customerMap[phone];
            customer.totalRequests += 1;
            customer.totalWeight += r.actualWeight || 0;
            customer.totalPaid += r.totalPrice || 0;
            // 최신 정보 유지
            if (r.completedDate && customer.lastRequestDate && new Date(r.completedDate) > new Date(customer.lastRequestDate)) {
                customer.lastRequestDate = r.completedDate;
                customer.lastDriverName = ((_d = (_c = r.driver) === null || _c === void 0 ? void 0 : _c.user) === null || _d === void 0 ? void 0 : _d.name) || '알 수 없음';
            }
            if (r.createdAt && customer.joinDate && new Date(r.createdAt) < new Date(customer.joinDate)) {
                customer.joinDate = r.createdAt;
            }
        }
        const customers = Object.values(customerMap).sort((a, b) => b.totalRequests - a.totalRequests);
        res.json({ customers });
    }
    catch (error) {
        console.error('CRM 고객 목록 집계 오류:', error);
        res.status(500).json({ error: '고객 목록을 집계하는 중 오류가 발생했습니다.' });
    }
}));
// 0-4. 설정 조회 (삭제 비밀번호 등)
router.get('/super/settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        let settings = yield prisma_1.prisma.globalSettings.findUnique({ where: { id: 'global' } });
        if (!settings) {
            settings = yield prisma_1.prisma.globalSettings.create({ data: { id: 'global' } });
        }
        // 비밀번호 평문은 보안상 내려주지 않습니다.
        const { deletePassword } = settings, safeSettings = __rest(settings, ["deletePassword"]);
        res.json(safeSettings);
    }
    catch (error) {
        console.error('설정 조회 실패:', error);
        res.status(500).json({ error: '설정 조회에 실패했습니다.' });
    }
}));
// 0-5. 설정 업데이트 (삭제 비밀번호 변경)
router.put('/super/settings', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { currentPassword, newPassword } = req.body;
        let settings = yield prisma_1.prisma.globalSettings.findUnique({ where: { id: 'global' } });
        if (!settings) {
            settings = yield prisma_1.prisma.globalSettings.create({ data: { id: 'global' } });
        }
        if (currentPassword !== settings.deletePassword) {
            return res.status(401).json({ error: '현재 비밀번호가 일치하지 않습니다.' });
        }
        if (!newPassword || newPassword.trim() === '') {
            return res.status(400).json({ error: '새 비밀번호를 입력해주세요.' });
        }
        settings = yield prisma_1.prisma.globalSettings.update({
            where: { id: 'global' },
            data: { deletePassword: newPassword }
        });
        const { deletePassword: dp } = settings, safeSettings = __rest(settings, ["deletePassword"]);
        res.json({ message: '비밀번호가 성공적으로 변경되었습니다.', settings: safeSettings });
    }
    catch (error) {
        console.error('설정 업데이트 실패:', error);
        res.status(500).json({ error: '설정 업데이트에 실패했습니다.' });
    }
}));
// ==========================================
// [PARTNER / SUPER_ADMIN] 고객 수거 취소 실시간·영속 알림 조회 및 읽음 처리
// ==========================================
router.get('/notifications/cancellations', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield (0, requestLifecycleHelpers_1.ensureCancelNotificationTable)(prisma_1.prisma);
        const partnerId = req.user.partnerId || req.user.userId;
        const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
        if (isSuperAdmin) {
            const raw = yield prisma_1.prisma.cancelNotification.findMany({
                orderBy: { createdAt: 'desc' },
                take: 100,
            });
            // 슈퍼관리자 뷰에서는 동일 취소건(requestId)으로 여러 파트너 행이 만들어진 경우 중복 표시를 합침
            const seenKeys = new Set();
            const notifications = raw.filter((item) => {
                const key = item.requestId || item.id;
                if (seenKeys.has(key))
                    return false;
                seenKeys.add(key);
                return true;
            }).slice(0, 40);
            const unreadCount = notifications.filter((item) => !item.isRead).length;
            return res.json({ notifications, unreadCount });
        }
        const [notifications, unreadCount] = yield Promise.all([
            prisma_1.prisma.cancelNotification.findMany({
                where: { partnerId },
                orderBy: { createdAt: 'desc' },
                take: 40,
            }),
            prisma_1.prisma.cancelNotification.count({
                where: { partnerId, isRead: false },
            }),
        ]);
        res.json({ notifications, unreadCount });
    }
    catch (error) {
        console.error('취소 알림 조회 실패:', error);
        res.status(500).json({ error: '취소 알림을 불러오지 못했습니다.' });
    }
}));
router.patch('/notifications/cancellations/read-all', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield (0, requestLifecycleHelpers_1.ensureCancelNotificationTable)(prisma_1.prisma);
        const partnerId = req.user.partnerId || req.user.userId;
        const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
        yield prisma_1.prisma.cancelNotification.updateMany({
            where: isSuperAdmin ? { isRead: false } : { partnerId, isRead: false },
            data: { isRead: true, readAt: new Date() },
        });
        res.json({ message: '모든 취소 알림을 확인 처리했습니다.' });
    }
    catch (error) {
        console.error('취소 알림 일괄 읽음 처리 실패:', error);
        res.status(500).json({ error: '취소 알림 읽음 처리에 실패했습니다.' });
    }
}));
router.patch('/notifications/cancellations/:id/read', authMiddleware_1.authenticate, (0, authMiddleware_1.requireRole)(['PARTNER', 'SUPER_ADMIN']), (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield (0, requestLifecycleHelpers_1.ensureCancelNotificationTable)(prisma_1.prisma);
        const { id } = req.params;
        const partnerId = req.user.partnerId || req.user.userId;
        const isSuperAdmin = req.user.role === 'SUPER_ADMIN';
        const target = yield prisma_1.prisma.cancelNotification.findUnique({ where: { id } });
        if (!target) {
            return res.status(404).json({ error: '알림을 찾을 수 없습니다.' });
        }
        if (!isSuperAdmin && target.partnerId !== partnerId) {
            return res.status(403).json({ error: '권한이 없습니다.' });
        }
        const now = new Date();
        if (isSuperAdmin && target.requestId) {
            yield prisma_1.prisma.cancelNotification.updateMany({
                where: { requestId: target.requestId },
                data: { isRead: true, readAt: now },
            });
        }
        else {
            yield prisma_1.prisma.cancelNotification.update({
                where: { id },
                data: { isRead: true, readAt: now },
            });
        }
        res.json({ message: '알림을 확인했습니다.' });
    }
    catch (error) {
        console.error('취소 알림 읽음 처리 실패:', error);
        res.status(500).json({ error: '취소 알림 읽음 처리에 실패했습니다.' });
    }
}));
exports.default = router;
