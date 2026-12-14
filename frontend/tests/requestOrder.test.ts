import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDateInputValue,
  getEffectivePickupTimestamp,
  sortRequestsByEffectiveDate,
} from '../src/utils/requestOrder.ts';

test('formatDateInputValue converts UTC boundary ISO strings safely into KST YYYY-MM-DD', () => {
  // UTC 2026-12-20T15:30:00Z == KST 2026-12-21 00:30 (must NOT fall back to 12-20)
  assert.equal(formatDateInputValue('2026-12-20T15:30:00.000Z'), '2026-12-21');
  assert.equal(formatDateInputValue('2026-12-25'), '2026-12-25');
  assert.equal(formatDateInputValue(null), '');
});

test('getEffectivePickupTimestamp prioritizes confirmedDate over desiredDate', () => {
  const onlyDesired = getEffectivePickupTimestamp({ desiredDate: '2026-12-25T00:00:00Z', confirmedDate: null });
  const changedEarlier = getEffectivePickupTimestamp({
    desiredDate: '2026-12-25T00:00:00Z',
    confirmedDate: '2026-12-18T00:00:00Z',
  });
  assert.ok(changedEarlier !== null && onlyDesired !== null);
  assert.ok(changedEarlier < onlyDesired);
});

test('sortRequestsByEffectiveDate orders modified dates first even when created earlier/later', () => {
  const items = [
    { id: 'early-apply-late-date', desiredDate: '2026-12-29', confirmedDate: null, createdAt: '2026-12-10T01:00:00Z' },
    {
      id: 'late-apply-changed-to-earlier',
      desiredDate: '2026-12-30',
      confirmedDate: '2026-12-16',
      createdAt: '2026-12-14T09:00:00Z',
    },
    { id: 'mid-date', desiredDate: '2026-12-21', confirmedDate: null, createdAt: '2026-12-12T05:00:00Z' },
  ];

  const asc = sortRequestsByEffectiveDate(items, 'ASC', false).map((r) => r.id);
  assert.deepEqual(asc, ['late-apply-changed-to-earlier', 'mid-date', 'early-apply-late-date']);

  const desc = sortRequestsByEffectiveDate(items, 'DESC', false).map((r) => r.id);
  assert.deepEqual(desc, ['early-apply-late-date', 'mid-date', 'late-apply-changed-to-earlier']);
});

test('sortRequestsByEffectiveDate respects explicit manual orderIndex while sorting ties by confirmedDate', () => {
  const driverList = [
    { id: 'tie-later', orderIndex: 0, desiredDate: '2026-12-24', confirmedDate: null, createdAt: '2026-12-01' },
    { id: 'tie-changed-early', orderIndex: 0, desiredDate: '2026-12-28', confirmedDate: '2026-12-19', createdAt: '2026-12-10' },
    { id: 'manual-second', orderIndex: 2, desiredDate: '2026-12-15', confirmedDate: null, createdAt: '2026-12-01' },
  ];

  const sorted = sortRequestsByEffectiveDate(driverList, 'ASC', true).map((r) => r.id);
  assert.deepEqual(sorted, ['tie-changed-early', 'tie-later', 'manual-second']);
});
