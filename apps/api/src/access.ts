import { BadRequestException, type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import type { Request } from 'express';
import { z } from 'zod';
import { appOrigin, auth, canUseAccount, isAccountSuspended } from './database.js';

export const positiveId = z.coerce.number().int().positive().max(2147483647);

export function read<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException(result.error.issues[0]?.message ?? 'Check the fields and try again.');
  return result.data;
}

async function currentSession(request: Request) {
  const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  return session && canUseAccount(session.user) && !(await isAccountSuspended(session.user.id)) ? session : undefined;
}

export async function currentUser(request: Request) {
  return (await currentSession(request))?.user;
}

export async function requireMemberSession(request: Request) {
  const origin = request.get('origin');
  if (origin && origin !== appOrigin) throw new ForbiddenException('This request came from a different site.');
  const session = await currentSession(request);
  if (!session) throw new UnauthorizedException('Sign in to continue.');
  return session;
}

export async function requireUser(request: Request) {
  return (await requireMemberSession(request)).user;
}

@Injectable()
export class MemberUploadGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    await requireUser(context.switchToHttp().getRequest<Request>());
    return true;
  }
}
