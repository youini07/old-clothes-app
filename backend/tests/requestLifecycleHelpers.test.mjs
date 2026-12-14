import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  ACTIVE_REQUEST_WHERE,
  ACTIVE_DRIVER_WHERE,
  buildUnassignData,
  buildAdminRequestPatchData,
  extractProvinceAndCity,
  resolveTargetPartnersForCancel,
} = require('../dist/lib/requestLifecycleHelpers.js');

test('ACTIVE_REQUEST_WHERE / ACTIVE_DRIVER_WHERE exclude CANCELLED', () => {
  assert.deepEqual(ACTIVE_REQUEST_WHERE, { status: { not: 'CANCELLED' } });
  assert.deepEqual(ACTIVE_DRIVER_WHERE, { status: { notIn: ['COMPLETED', 'CANCELLED'] } });
});

test('buildUnassignData keeps confirmedDate intact instead of resetting to null', () => {
  const unassignPayload = buildUnassignData();
  assert.equal(unassignPayload.driverId, null);
  assert.equal(unassignPayload.status, 'ASSIGNED');
  assert.equal(unassignPayload.etaMinutes, null);
  assert.equal('confirmedDate' in unassignPayload, false);
});

test('buildAdminRequestPatchData syncs edited dates, zipCode, sigungu, bname properly', () => {
  const pendingEdited = buildAdminRequestPatchData(
    { desiredDate: new Date('2026-12-20T00:00:00Z'), confirmedDate: null, status: 'PENDING' },
    { desiredDate: '2026-12-25', userName: ' 김철수 ', phone: '010-1234-5678', zipCode: '16499' },
    { sigungu: '수원시 팔달구', bname: '인계동', regionId: 'reg-1' }
  );
  assert.equal(pendingEdited.userName, '김철수');
  assert.equal(pendingEdited.zipCode, '16499');
  assert.equal(pendingEdited.sigungu, '수원시 팔달구');
  assert.equal(pendingEdited.bname, '인계동');
  assert.equal(pendingEdited.desiredDate.toISOString().startsWith('2026-12-25'), true);
  assert.equal(pendingEdited.confirmedDate, undefined);

  const assignedEdited = buildAdminRequestPatchData(
    {
      desiredDate: new Date('2026-12-20T00:00:00Z'),
      confirmedDate: new Date('2026-12-22T00:00:00Z'),
      status: 'ASSIGNED',
    },
    { desiredDate: '2026-12-28', address: '경기도 용인시 기흥구 신갈로 1', detailAddress: '101동 202호' },
    { sigungu: '용인시 기흥구' }
  );
  assert.equal(assignedEdited.desiredDate.toISOString().startsWith('2026-12-28'), true);
  assert.equal(assignedEdited.confirmedDate.toISOString().startsWith('2026-12-28'), true);
  assert.equal(assignedEdited.detailAddress, '101동 202호');
});

test('extractProvinceAndCity normalizes province names and explicit sigungu', () => {
  assert.deepEqual(extractProvinceAndCity('경기 수원시 영통구 광교로 123', '수원시 영통구'), {
    province: '경기도',
    city: '수원시 영통구',
  });
  assert.deepEqual(extractProvinceAndCity('[주소확인필요] 매탄동 12번지', ''), {
    province: '',
    city: '',
  });
});

test('resolveTargetPartnersForCancel returns assigned partner or matching regional partners', async () => {
  const mockPrisma = {
    user: {
      findUnique: async ({ where }) => ({
        id: where.id,
        phone: '010-1111-2222',
        useBizMessage: true,
        name: '강남수거',
        businessName: '올클강남',
        deletedAt: null,
      }),
      findMany: async () => [
        {
          id: 'p-suwon',
          phone: '010-2222-3333',
          useBizMessage: true,
          name: '수원파트너',
          businessName: null,
          coverageRegions: [{ regionId: 'r-suwon', region: { city: '수원시' } }],
        },
        {
          id: 'p-busan',
          phone: '010-3333-4444',
          useBizMessage: false,
          name: '부산파트너',
          businessName: null,
          coverageRegions: [{ regionId: 'r-busan', region: { city: '부산시' } }],
        },
        {
          id: 'p-broad',
          phone: '010-4444-5555',
          useBizMessage: true,
          name: '전국파트너',
          businessName: null,
          coverageRegions: [],
        },
      ],
    },
  };

  const assignedTargets = await resolveTargetPartnersForCancel(mockPrisma, {
    partnerId: 'p-assigned',
    regionId: 'r-suwon',
    address: '경기도 수원시 영통구',
    sigungu: '수원시 영통구',
  });
  assert.deepEqual(
    assignedTargets.map((p) => p.id),
    ['p-assigned']
  );

  const pendingTargets = await resolveTargetPartnersForCancel(mockPrisma, {
    partnerId: null,
    regionId: 'r-suwon',
    address: '경기도 수원시 영통구',
    sigungu: '수원시 영통구',
  });
  assert.deepEqual(
    pendingTargets.map((p) => p.id),
    ['p-suwon', 'p-broad']
  );
});
