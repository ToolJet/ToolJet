import { HttpException } from '@nestjs/common';

/** The text a client sees for an HTTP error, whichever shape its body has (string, list, or `{ message: { error } }`). */
export const httpErrorMessage = (error: HttpException): string => {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.join(', ');
  const nested = (message as { error?: unknown } | undefined)?.error;
  return typeof nested === 'string' ? nested : error.message;
};
