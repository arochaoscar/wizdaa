import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateTimeOffRequestDto } from './create-time-off-request.dto';
import { RejectTimeOffRequestDto } from './reject-time-off-request.dto';

describe('DTO Validation', () => {
  describe('CreateTimeOffRequestDto', () => {
    const validData = {
      employeeId: 'emp-123',
      locationId: 'loc-1',
      startDate: '2026-05-05',
      endDate: '2026-05-09',
    };

    it('should pass validation with all required fields', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, validData);
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should pass validation with all fields including optional', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        type: 'sick',
        numberOfDays: 3,
        reason: 'Not feeling well',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should fail when employeeId is missing', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        employeeId: undefined,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'employeeId')).toBe(true);
    });

    it('should fail when employeeId is empty string', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        employeeId: '',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'employeeId')).toBe(true);
    });

    it('should fail when locationId is missing', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        locationId: undefined,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'locationId')).toBe(true);
    });

    it('should fail when startDate is missing', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        startDate: undefined,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'startDate')).toBe(true);
    });

    it('should fail when endDate is missing', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        endDate: undefined,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'endDate')).toBe(true);
    });

    it('should fail when startDate is not a valid date string', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        startDate: 'not-a-date',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'startDate')).toBe(true);
    });

    it('should fail when endDate is not a valid date string', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        endDate: 'invalid',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'endDate')).toBe(true);
    });

    it('should fail when numberOfDays is less than 0.5', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        numberOfDays: 0.25,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'numberOfDays')).toBe(true);
    });

    it('should pass when numberOfDays is exactly 0.5', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        numberOfDays: 0.5,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should fail when numberOfDays is not a number', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        numberOfDays: 'three',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'numberOfDays')).toBe(true);
    });

    it('should allow optional fields to be omitted', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        employeeId: 'emp-1',
        locationId: 'loc-1',
        startDate: '2026-05-05',
        endDate: '2026-05-09',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should accept ISO 8601 date format', async () => {
      const dto = plainToInstance(CreateTimeOffRequestDto, {
        ...validData,
        startDate: '2026-05-05T00:00:00.000Z',
        endDate: '2026-05-09T00:00:00.000Z',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });
  });

  describe('RejectTimeOffRequestDto', () => {
    it('should pass validation with reason provided', async () => {
      const dto = plainToInstance(RejectTimeOffRequestDto, {
        reason: 'Team coverage insufficient',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should pass validation when reason is omitted', async () => {
      const dto = plainToInstance(RejectTimeOffRequestDto, {});
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('should fail when reason is not a string', async () => {
      const dto = plainToInstance(RejectTimeOffRequestDto, {
        reason: 12345,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.some((e) => e.property === 'reason')).toBe(true);
    });
  });
});
