import { describe, expect, it } from '@jest/globals';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';
import { ErrorCode } from '../errors/error-codes';
import type { AuthenticatedUser } from '../decorators/current-user.decorator';

function createContext(user?: AuthenticatedUser): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

function createGuard(allowedRoles: UserRole[] | undefined): RolesGuard {
  const reflector = {
    getAllAndOverride: () => allowedRoles,
  } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard — RBAC 角色守衛', () => {
  it('路由未宣告 @Roles → 放行', () => {
    const guard = createGuard(undefined);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('路由宣告空 @Roles 陣列 → 放行', () => {
    const guard = createGuard([]);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('使用者角色符合允許清單 → 放行', () => {
    const guard = createGuard(['TEACHER', 'ASSISTANT']);
    const teacher: AuthenticatedUser = { userId: 'u1', role: 'TEACHER' };
    const assistant: AuthenticatedUser = { userId: 'u2', role: 'ASSISTANT' };

    expect(guard.canActivate(createContext(teacher))).toBe(true);
    expect(guard.canActivate(createContext(assistant))).toBe(true);
  });

  it('使用者角色不在允許清單 → 丟出 ForbiddenException（AUTH_ROLE_NOT_ALLOWED）', () => {
    const guard = createGuard(['TEACHER']);
    const student: AuthenticatedUser = { userId: 'u3', role: 'STUDENT' };

    let caught: unknown;
    try {
      guard.canActivate(createContext(student));
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ForbiddenException);
    expect((caught as ForbiddenException).getResponse()).toEqual({
      code: ErrorCode.AUTH_ROLE_NOT_ALLOWED,
      message: '此操作不允許目前角色',
      details: { allowedRoles: ['TEACHER'] },
    });
  });

  it('請求缺少 user 物件（未通過認證）→ 丟出 ForbiddenException（AUTH_ROLE_NOT_ALLOWED）', () => {
    const guard = createGuard(['STUDENT']);

    expect(() => guard.canActivate(createContext(undefined))).toThrow(ForbiddenException);
  });
});
