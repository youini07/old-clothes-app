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
exports.initCrmCron = void 0;
const node_cron_1 = __importDefault(require("node-cron"));
const prisma_1 = require("../lib/prisma");
const notificationService_1 = require("../services/notificationService");
// 매일 오전 10시에 실행
// 0 10 * * *
const initCrmCron = () => {
    node_cron_1.default.schedule('0 10 * * *', () => __awaiter(void 0, void 0, void 0, function* () {
        console.log('[CRM Automation] 3개월 리텐션 알림톡 스케줄러 실행...');
        try {
            // 90일 전의 날짜 계산 (자정 기준)
            const targetDateStart = new Date();
            targetDateStart.setDate(targetDateStart.getDate() - 90);
            targetDateStart.setHours(0, 0, 0, 0);
            const targetDateEnd = new Date(targetDateStart);
            targetDateEnd.setDate(targetDateEnd.getDate() + 1);
            // 왜: 스케줄러 실행 시 완료된 수거 건의 대용량 Base64 사진들이 메모리에 적재되어 RAM 스파이크가 발생하는 것을 방지하기 위해 필요한 필드만 select함
            const targetRequests = yield prisma_1.prisma.request.findMany({
                where: {
                    status: 'COMPLETED',
                    crmSent: false,
                    completedDate: {
                        gte: targetDateStart,
                        lt: targetDateEnd
                    },
                    partner: {
                        useCrmAutomation: true
                    }
                },
                select: {
                    id: true,
                    phone: true,
                    userName: true,
                    partner: {
                        select: {
                            businessName: true,
                            name: true
                        }
                    }
                }
            });
            console.log(`[CRM Automation] 발송 대상 수: ${targetRequests.length}건`);
            let successCount = 0;
            for (const req of targetRequests) {
                if (!req.partner)
                    continue;
                // 알림톡 발송
                // TODO: 실제 프론트엔드 도메인으로 변경 (환경변수 사용)
                const appLink = process.env.FRONTEND_URL || 'https://all-cle.com';
                const success = yield (0, notificationService_1.sendCrmNotification)(req.phone, req.userName, req.partner.businessName || req.partner.name, appLink);
                if (success) {
                    // 중복 발송 방지를 위해 crmSent 업데이트 (왜: select: { id: true }를 지정하지 않으면 RETURNING *로 수거 완료 건의 Base64 사진 컬럼 4개가 메모리에 로드됨)
                    yield prisma_1.prisma.request.update({
                        where: { id: req.id },
                        data: { crmSent: true },
                        select: { id: true }
                    });
                    successCount++;
                }
            }
            console.log(`[CRM Automation] 발송 완료: 총 ${successCount}건 성공`);
        }
        catch (error) {
            console.error('[CRM Automation] 실행 중 오류 발생:', error);
        }
    }));
    // 매일 새벽 3시에 실행 (30일 경과된 휴지통 계정 영구 삭제)
    node_cron_1.default.schedule('0 3 * * *', () => __awaiter(void 0, void 0, void 0, function* () {
        console.log('[Account Cleanup] 30일 경과 휴지통 계정 영구 삭제 스케줄러 실행...');
        try {
            const thirtyDaysAgo = new Date();
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            const targetUsers = yield prisma_1.prisma.user.findMany({
                where: {
                    deletedAt: {
                        lte: thirtyDaysAgo
                    }
                }
            });
            console.log(`[Account Cleanup] 삭제 대상 수: ${targetUsers.length}명`);
            for (const user of targetUsers) {
                if (user.role === 'PARTNER') {
                    yield prisma_1.prisma.coverage.deleteMany({ where: { partnerId: user.id } });
                    yield prisma_1.prisma.customRegion.deleteMany({ where: { partnerId: user.id } });
                    const drivers = yield prisma_1.prisma.driverProfile.findMany({ where: { partnerId: user.id } });
                    for (const d of drivers) {
                        yield prisma_1.prisma.driverProfile.delete({ where: { id: d.id } });
                        yield prisma_1.prisma.user.delete({ where: { id: d.userId } });
                    }
                    yield prisma_1.prisma.request.updateMany({
                        where: { partnerId: user.id, status: { not: 'COMPLETED' } },
                        data: { partnerId: null, driverId: null, status: 'PENDING' }
                    });
                    yield prisma_1.prisma.request.updateMany({
                        where: { partnerId: user.id, status: 'COMPLETED' },
                        data: { partnerId: null, driverId: null }
                    });
                    const rooms = yield prisma_1.prisma.chatRoom.findMany({ where: { partnerId: user.id } });
                    for (const r of rooms) {
                        yield prisma_1.prisma.chatMessage.deleteMany({ where: { roomId: r.id } });
                        yield prisma_1.prisma.chatRoom.delete({ where: { id: r.id } });
                    }
                    yield prisma_1.prisma.chatMessage.deleteMany({ where: { senderId: user.id } });
                    // 게시판 및 파트너 단가표 삭제 (왜: ID만 조회하여 eventImage1..3 Base64 컬럼 로드 방지)
                    const boardPosts = yield prisma_1.prisma.boardPost.findMany({
                        where: { partnerId: user.id },
                        select: { id: true }
                    });
                    const postIds = boardPosts.map((p) => p.id);
                    if (postIds.length > 0) {
                        yield prisma_1.prisma.boardComment.deleteMany({ where: { postId: { in: postIds } } });
                        yield prisma_1.prisma.boardPost.deleteMany({ where: { partnerId: user.id } });
                    }
                    yield prisma_1.prisma.boardComment.deleteMany({ where: { authorId: user.id } });
                    yield prisma_1.prisma.partnerPriceItem.deleteMany({ where: { partnerId: user.id } });
                    yield prisma_1.prisma.user.delete({ where: { id: user.id } });
                }
                else if (user.role === 'DRIVER') {
                    const driverProfile = yield prisma_1.prisma.driverProfile.findUnique({ where: { userId: user.id } });
                    if (driverProfile) {
                        yield prisma_1.prisma.request.updateMany({
                            where: { driverId: driverProfile.id, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
                            data: { driverId: null, status: 'ASSIGNED', etaMinutes: null }
                        });
                        yield prisma_1.prisma.request.updateMany({
                            where: { driverId: driverProfile.id, status: 'CANCELLED' },
                            data: { driverId: null }
                        });
                        yield prisma_1.prisma.driverProfile.delete({ where: { id: driverProfile.id } });
                    }
                    yield prisma_1.prisma.user.delete({ where: { id: user.id } });
                }
                else {
                    yield prisma_1.prisma.user.delete({ where: { id: user.id } });
                }
            }
            console.log(`[Account Cleanup] 영구 삭제 완료: 총 ${targetUsers.length}명`);
        }
        catch (error) {
            console.error('[Account Cleanup] 실행 중 오류 발생:', error);
        }
    }));
};
exports.initCrmCron = initCrmCron;
