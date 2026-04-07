import { HcmStore } from './hcm.store';

describe('HcmStore', () => {
  let store: HcmStore;

  beforeEach(() => {
    store = new HcmStore();
  });

  // ── Balance Management ──────────────────────────────────────────────

  describe('Balance Management', () => {
    it('setBalance stores a balance correctly', () => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      });

      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance).toEqual({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      });
    });

    it('getBalance retrieves by employeeId+locationId', () => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 10,
        usedDays: 2,
      });
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-2',
        totalDays: 15,
        usedDays: 3,
      });

      const balance = store.getBalance('emp-1', 'loc-2');
      expect(balance).toBeDefined();
      expect(balance!.locationId).toBe('loc-2');
      expect(balance!.totalDays).toBe(15);
    });

    it('getBalance returns undefined for non-existent balance', () => {
      expect(store.getBalance('emp-999', 'loc-999')).toBeUndefined();
    });

    it('getAllBalances returns all stored balances', () => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 0,
      });
      store.setBalance({
        employeeId: 'emp-2',
        locationId: 'loc-1',
        totalDays: 15,
        usedDays: 3,
      });

      const all = store.getAllBalances();
      expect(all).toHaveLength(2);
      expect(all.map((b) => b.employeeId).sort()).toEqual(['emp-1', 'emp-2']);
    });

    it('setBalance overwrites existing balance for same key', () => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 0,
      });
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 25,
        usedDays: 5,
      });

      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.totalDays).toBe(25);
      expect(balance!.usedDays).toBe(5);
      expect(store.getAllBalances()).toHaveLength(1);
    });
  });

  // ── Time-Off Filing ─────────────────────────────────────────────────

  describe('Time-Off Filing', () => {
    beforeEach(() => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      });
    });

    it('fileTimeOff deducts from available balance (increments usedDays)', () => {
      const result = store.fileTimeOff(
        'emp-1',
        'loc-1',
        'vacation',
        '2026-05-01',
        '2026-05-03',
        3,
      );

      expect(result.success).toBe(true);
      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.usedDays).toBe(8); // 5 + 3
    });

    it('fileTimeOff fails with "Insufficient balance" when not enough days', () => {
      const result = store.fileTimeOff(
        'emp-1',
        'loc-1',
        'vacation',
        '2026-05-01',
        '2026-05-20',
        16, // only 15 available (20 - 5)
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain('Insufficient balance');
    });

    it('fileTimeOff fails with "Invalid dimensions" when balance not found', () => {
      const result = store.fileTimeOff(
        'emp-999',
        'loc-999',
        'vacation',
        '2026-05-01',
        '2026-05-03',
        2,
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid dimensions');
    });

    it('fileTimeOff records the time-off entry', () => {
      store.fileTimeOff(
        'emp-1',
        'loc-1',
        'vacation',
        '2026-05-01',
        '2026-05-03',
        3,
      );

      // Verify balance was affected (indirect proof the entry was recorded)
      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.usedDays).toBe(8);
    });

    it('fileTimeOff does not deduct when insufficient balance', () => {
      store.fileTimeOff('emp-1', 'loc-1', 'vacation', '2026-05-01', '2026-05-20', 16);

      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.usedDays).toBe(5); // unchanged
    });
  });

  // ── Simulation ──────────────────────────────────────────────────────

  describe('Simulation', () => {
    beforeEach(() => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 5,
      });
    });

    it('simulateAnniversaryBonus adds bonus days to totalDays', () => {
      const result = store.simulateAnniversaryBonus('emp-1', 'loc-1', 5);

      expect(result).toBe(true);
      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.totalDays).toBe(25);
      expect(balance!.usedDays).toBe(5); // unchanged
    });

    it('simulateAnniversaryBonus returns false for non-existent balance', () => {
      expect(store.simulateAnniversaryBonus('emp-999', 'loc-999', 5)).toBe(false);
    });

    it('simulateAnnualRefresh resets totalDays and clears usedDays', () => {
      const result = store.simulateAnnualRefresh('emp-1', 'loc-1', 22);

      expect(result).toBe(true);
      const balance = store.getBalance('emp-1', 'loc-1');
      expect(balance!.totalDays).toBe(22);
      expect(balance!.usedDays).toBe(0);
    });

    it('simulateAnnualRefresh returns false for non-existent balance', () => {
      expect(store.simulateAnnualRefresh('emp-999', 'loc-999', 22)).toBe(false);
    });
  });

  // ── Chaos Mode ──────────────────────────────────────────────────────

  describe('Chaos Mode', () => {
    it('shouldFail returns false when chaos disabled', () => {
      // chaos is disabled by default
      expect(store.shouldFail()).toBe(false);
    });

    it('setChaosMode enables chaos', () => {
      store.setChaosMode(true, 1.0);
      expect(store.shouldFail()).toBe(true);
    });

    it('setChaosMode disables chaos', () => {
      store.setChaosMode(true, 1.0);
      store.setChaosMode(false);
      expect(store.shouldFail()).toBe(false);
    });

    it('shouldFail returns true deterministically when rate is 1.0', () => {
      store.setChaosMode(true, 1.0);
      // With rate=1.0, every call should fail
      for (let i = 0; i < 10; i++) {
        expect(store.shouldFail()).toBe(true);
      }
    });

    it('shouldFail returns false deterministically when rate is 0', () => {
      store.setChaosMode(true, 0);
      for (let i = 0; i < 10; i++) {
        expect(store.shouldFail()).toBe(false);
      }
    });
  });

  // ── Reset ───────────────────────────────────────────────────────────

  describe('Reset', () => {
    it('reset clears all balances, time-offs, and disables chaos', () => {
      store.setBalance({
        employeeId: 'emp-1',
        locationId: 'loc-1',
        totalDays: 20,
        usedDays: 0,
      });
      store.fileTimeOff('emp-1', 'loc-1', 'vacation', '2026-05-01', '2026-05-03', 2);
      store.setChaosMode(true, 1.0);

      store.reset();

      expect(store.getAllBalances()).toHaveLength(0);
      expect(store.getBalance('emp-1', 'loc-1')).toBeUndefined();
      expect(store.shouldFail()).toBe(false);
    });
  });
});
