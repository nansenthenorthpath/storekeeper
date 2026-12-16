import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppError } from './app-error';

interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

const HTTP_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'TOO_MANY_REQUESTS',
};

function databaseMessage(error: unknown): { code?: string; message: string } {
  const text = error instanceof Error ? error.message : String(error);
  const code = /code: "(\w{5})"/.exec(text)?.[1];
  const message = /message: "((?:[^"\\]|\\.)*)"/.exec(text)?.[1]?.replace(/\\"/g, '"') ?? 'Database rule violated';
  return { code, message };
}

export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
  if (error instanceof AppError) {
    return { status: error.status, body: { code: error.code, message: error.message, details: error.details } };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    return { status, body: { code: HTTP_CODES[status] ?? 'HTTP_ERROR', message: error.message } };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return { status: 409, body: { code: 'ALREADY_EXISTS', message: 'A record with these values already exists', details: error.meta } };
    }
    if (error.code === 'P2025') return { status: 404, body: { code: 'NOT_FOUND', message: 'Record not found' } };
    if (error.code === 'P2003') {
      return { status: 409, body: { code: 'REFERENCE_VIOLATION', message: 'The record is referenced or references a missing record' } };
    }
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError || error instanceof Prisma.PrismaClientUnknownRequestError) {
    const db = databaseMessage(error);
    if (db.code === '23514' || db.code === '23001' || db.code === '23503' || db.code === '23505') {
      return { status: 409, body: { code: 'CONSTRAINT_VIOLATION', message: db.message } };
    }
  }
  return { status: 500, body: { code: 'INTERNAL', message: 'Unexpected error' } };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(error: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorResponse(error);
    if (status >= 500) this.logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    host.switchToHttp().getResponse<Response>().status(status).json(body);
  }
}
