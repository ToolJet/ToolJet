import { QueryError, OAuthUnauthorizedClientError } from './query.error';
import { QueryResult } from './query_result.type';
import { QueryService } from './query_service.interface';
import {
  cacheConnection,
  cacheConnectionWithConfiguration,
  generateSourceOptionsHash,
  getCachedConnection,
  parseJson,
  cleanSensitiveData,
  redactHeaders,
  getCurrentToken,
  sanitizeHeaders,
  sanitizeCookies,
  cookiesToString,
  sanitizeSearchParams,
  fetchHttpsCertsForCustomCA,
  sanitizeSortPairs,
  fromEntries,
} from './utils.helper';
import { ConnectionTestResult } from './connection_test_result.type';
import { User, App } from './types';
import {
  getRefreshedToken,
  getAuthUrl,
  sanitizeParams,
  validateAndSetRequestOptionsBasedOnAuthType,
  initializeOAuth,
} from './oauth';
import {
  validateUrlForSSRF,
  getSSRFProtectionOptions,
  getSSRFProtectionOptionsForGot12,
  getSSRFConfigAllowingSelfHostedLoopback,
  queryErrorMessage,
} from './ssrf-protection';

export {
  QueryError,
  OAuthUnauthorizedClientError,
  QueryResult,
  QueryService,
  cacheConnection,
  cacheConnectionWithConfiguration,
  generateSourceOptionsHash,
  getCachedConnection,
  parseJson,
  ConnectionTestResult,
  User,
  App,
  cleanSensitiveData,
  getCurrentToken,
  getRefreshedToken,
  getAuthUrl,
  sanitizeParams,
  sanitizeHeaders,
  sanitizeCookies,
  sanitizeSearchParams,
  validateAndSetRequestOptionsBasedOnAuthType,
  fetchHttpsCertsForCustomCA,
  redactHeaders,
  cookiesToString,
  sanitizeSortPairs,
  fromEntries,
  initializeOAuth,
  validateUrlForSSRF,
  getSSRFProtectionOptions,
  getSSRFProtectionOptionsForGot12,
  getSSRFConfigAllowingSelfHostedLoopback,
  queryErrorMessage,
};
