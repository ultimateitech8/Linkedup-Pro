import { Body, ConflictException, Controller, ForbiddenException, NotFoundException, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { read } from './access.js';
import { appOrigin, db, emailEnabled, registrationAddressError, registrationProof } from './database.js';

const correction = z.object({ email: z.email().max(254).transform((value) => value.toLowerCase()),
  registrationKey: z.string().regex(/^[a-f0-9]{64}$/) });

@Controller('api/registration')
export class RegistrationController {
  @Patch('email')
  async changeEmail(@Req() request: Request, @Body() body: unknown) {
    if (!emailEnabled) throw new NotFoundException();
    const origin = request.get('origin');
    if (origin && origin !== appOrigin) throw new ForbiddenException('This request came from a different site.');
    const { email, registrationKey } = read(correction, body);
    const unavailable = registrationAddressError(email, false);
    if (unavailable) throw new ForbiddenException(unavailable);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [user] } = await client.query<{ id: string }>(`UPDATE "user" SET email=$1,"updatedAt"=now()
        WHERE "registrationProof"=$2 AND NOT "emailVerified" AND "onboardingStatus"='pending'
          AND "createdAt">now()-interval '24 hours'
        RETURNING id`, [email, registrationProof(registrationKey)]);
      if (!user) throw new ConflictException('This registration can’t be edited here. Sign in or start a new registration.');
      // Password reset links issued to the previous address are bound to the same user ID.
      await client.query("DELETE FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'", [user.id]);
      await client.query('COMMIT');
      return { email };
    } catch (failure) {
      await client.query('ROLLBACK');
      if ((failure as { code?: string }).code === '23505') {
        throw new ConflictException('Use a different email or sign in if you already have an account.');
      }
      throw failure;
    } finally {
      client.release();
    }
  }
}
