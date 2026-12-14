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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ACTIVE_DRIVER_WHERE = exports.ACTIVE_REQUEST_WHERE = void 0;
exports.buildUnassignData = buildUnassignData;
exports.buildAdminRequestPatchData = buildAdminRequestPatchData;
exports.extractProvinceAndCity = extractProvinceAndCity;
exports.resolveTargetPartnersForCancel = resolveTargetPartnersForCancel;
exports.ensureCancelNotificationTable = ensureCancelNotificationTable;
const client_1 = require("@prisma/client");
/**
 * 왜 공통 필터 상수를 분리하는가:
 * 고객이 신청을 취소(CANCELLED)한 건은 고객 본인의 이력 조회(/status)와 슈퍼관리자 전체 이력에서는 보존하되,
 * 사장님(/admin)과 기사님(/driver)의 수거 대기·배정·달력 리스트에서는 일관되게 제외하기 위함입니다.
 */
exports.ACTIVE_REQUEST_WHERE = {
    status: { not: 'CANCELLED' },
};
exports.ACTIVE_DRIVER_WHERE = {
    status: { notIn: ['COMPLETED', 'CANCELLED'] },
};
/**
 * 기사 배정 취소(단건·일괄·기사삭제) 시 수정해 둔 방문 확정일(confirmedDate)을 절대 초기화하지 않기 위한 공통 payload.
 */
function buildUnassignData() {
    return {
        driverId: null,
        status: 'ASSIGNED',
        etaMinutes: null,
    };
}
/**
 * 관리자 수거 정보 수정 모달에서 넘긴 데이터를 안전하게 정규화합니다.
 * 특히 날짜를 수정할 때 기존 confirmedDate 또는 배정 상태를 함께 고려하여,
 * 배정 후 배정취소 시에도 변경한 날짜·주소 정보가 수정 전으로 되돌아가지 않게 보장합니다.
 */
function buildAdminRequestPatchData(existingReq, updateData, matchedGeo = {}) {
    const parsedDesiredDate = updateData.desiredDate ? new Date(updateData.desiredDate) : undefined;
    const validDesiredDate = parsedDesiredDate && !Number.isNaN(parsedDesiredDate.getTime()) ? parsedDesiredDate : undefined;
    const parsedConfirmedDate = updateData.confirmedDate ? new Date(updateData.confirmedDate) : undefined;
    const validConfirmedDate = parsedConfirmedDate && !Number.isNaN(parsedConfirmedDate.getTime()) ? parsedConfirmedDate : undefined;
    let nextConfirmedDate = validConfirmedDate;
    if (!nextConfirmedDate && validDesiredDate) {
        if (existingReq.confirmedDate !== null || existingReq.status !== 'PENDING') {
            nextConfirmedDate = validDesiredDate;
        }
    }
    return {
        userName: updateData.userName !== undefined ? String(updateData.userName).trim() : undefined,
        phone: updateData.phone !== undefined ? String(updateData.phone).trim() : undefined,
        address: updateData.address !== undefined ? String(updateData.address).trim() : undefined,
        detailAddress: updateData.detailAddress !== undefined ? String(updateData.detailAddress) : undefined,
        zipCode: updateData.zipCode !== undefined ? String(updateData.zipCode).trim() : undefined,
        estimatedVolume: updateData.estimatedVolume !== undefined ? String(updateData.estimatedVolume).trim() : undefined,
        isMustPickupDate: updateData.isMustPickupDate !== undefined ? Boolean(updateData.isMustPickupDate) : undefined,
        desiredDate: validDesiredDate,
        confirmedDate: nextConfirmedDate,
        sigungu: matchedGeo.sigungu !== undefined ? matchedGeo.sigungu : undefined,
        bname: matchedGeo.bname !== undefined ? matchedGeo.bname : undefined,
        regionId: matchedGeo.regionId !== undefined ? matchedGeo.regionId : undefined,
    };
}
function extractProvinceAndCity(address, explicitSigungu) {
    const cleanAddress = (address || '').trim();
    if (!cleanAddress || cleanAddress.startsWith('[주소확인필요]')) {
        return { province: '', city: (explicitSigungu || '').trim() };
    }
    const parts = cleanAddress.split(/\s+/);
    let province = parts[0] || '';
    if (province === '경기')
        province = '경기도';
    const city = (explicitSigungu || parts[1] || '').trim();
    return { province, city };
}
/**
 * 고객이 수거를 취소했을 때 알람을 받아야 하는 파트너 목록을 결정합니다.
 * - 이미 파트너에 배정된 건: 해당 파트너 1명
 * - 아직 미배정(PENDING)인 건: 해당 권역/도시를 커버하거나 전체 지역을 담당(coverage 없음)하는 승인된 파트너들
 */
function resolveTargetPartnersForCancel(prismaClient, requestRecord) {
    return __awaiter(this, void 0, void 0, function* () {
        if (requestRecord.partnerId) {
            const partner = yield prismaClient.user.findUnique({
                where: { id: requestRecord.partnerId },
                select: { id: true, phone: true, useBizMessage: true, name: true, businessName: true, deletedAt: true },
            });
            if (partner && !partner.deletedAt) {
                return [
                    {
                        id: partner.id,
                        phone: partner.phone,
                        useBizMessage: partner.useBizMessage,
                        name: partner.name,
                        businessName: partner.businessName,
                    },
                ];
            }
            return [];
        }
        const allPartners = yield prismaClient.user.findMany({
            where: { role: 'PARTNER', isApproved: true, deletedAt: null },
            select: {
                id: true,
                phone: true,
                useBizMessage: true,
                name: true,
                businessName: true,
                coverageRegions: {
                    select: {
                        regionId: true,
                        region: { select: { city: true } },
                    },
                },
            },
        });
        const searchableText = `${requestRecord.address || ''} ${requestRecord.sigungu || ''} ${requestRecord.rawSmsText || ''}`;
        const isUnresolvedSmsAddress = searchableText.includes('주소확인필요') || !requestRecord.regionId;
        return allPartners
            .filter((partner) => {
            if (!partner.coverageRegions || partner.coverageRegions.length === 0)
                return true;
            if (isUnresolvedSmsAddress)
                return true;
            return partner.coverageRegions.some((cov) => {
                var _a;
                if (requestRecord.regionId && cov.regionId === requestRecord.regionId)
                    return true;
                const city = (_a = cov.region) === null || _a === void 0 ? void 0 : _a.city;
                return Boolean(city && searchableText.includes(city));
            });
        })
            .map((partner) => ({
            id: partner.id,
            phone: partner.phone,
            useBizMessage: partner.useBizMessage,
            name: partner.name,
            businessName: partner.businessName,
        }));
    });
}
let cancelTableEnsured = false;
/**
 * 왜 부팅/조회 시 멱등 DDL을 한 번 더 보장하는가:
 * 배포 직후 마이그레이션 순서가 어긋나거나 로컬 DB 초기화가 덜 된 상태에서도 취소 알람 테이블 조회가 500 오류로 번지지 않게 하기 위함입니다.
 */
function ensureCancelNotificationTable(prismaClient) {
    return __awaiter(this, void 0, void 0, function* () {
        if (cancelTableEnsured)
            return;
        try {
            yield prismaClient.$executeRaw(client_1.Prisma.sql `
      CREATE TABLE IF NOT EXISTS "CancelNotification" (
        "id" TEXT NOT NULL,
        "requestId" TEXT,
        "partnerId" TEXT,
        "customerName" TEXT NOT NULL,
        "phone" TEXT NOT NULL,
        "address" TEXT NOT NULL,
        "sigungu" TEXT,
        "visitDate" TIMESTAMP(3),
        "isRead" BOOLEAN NOT NULL DEFAULT false,
        "readAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "CancelNotification_pkey" PRIMARY KEY ("id")
      );
    `);
            yield prismaClient.$executeRaw(client_1.Prisma.sql `
      CREATE INDEX IF NOT EXISTS "CancelNotification_partnerId_isRead_createdAt_idx"
      ON "CancelNotification"("partnerId", "isRead", "createdAt");
    `);
            yield prismaClient.$executeRaw(client_1.Prisma.sql `
      CREATE INDEX IF NOT EXISTS "CancelNotification_createdAt_idx"
      ON "CancelNotification"("createdAt");
    `);
            cancelTableEnsured = true;
        }
        catch (error) {
            console.warn('[CancelNotification] 테이블 자동 점검 중 경고 (계속 진행):', error);
        }
    });
}
