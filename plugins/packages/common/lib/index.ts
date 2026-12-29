import { QueryError, OAuthUnauthorizedClientError } from './query.error';
import { QueryResult } from './query_result.type';
import { User } from './user.type';
import { App } from './app.type';
import { QueryService } from './query_service.interface';
import {
  isEmpty,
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
  getTooljetEdition,
} from './utils.helper';
import { ConnectionTestResult } from './connection_test_result.type';
import {
  getRefreshedToken,
  getAuthUrl,
  sanitizeParams,
  checkIfContentTypeIsURLenc,
  checkIfContentTypeIsMultipartFormData,
  checkIfContentTypeIsJson,
  validateAndSetRequestOptionsBasedOnAuthType,
  getTokenForClientCredentialsGrant,
} from './oauth';
import {
  validateUrlForSSRF,
  validateUrlForSSRFSync,
  isPrivateIP,
  getSSRFConfig,
  getSSRFProtectionOptions,
  queryErrorMessage,
} from './ssrf-protection';
import { QueryBuilder, QueryBuilderError, createQueryBuilder } from './queryBuilder';

export { StreamMessage, SubscribeContext, isStreamingService } from './stream.types';

export {
  QueryError,
  OAuthUnauthorizedClientError,
  QueryResult,
  QueryService,
  User,
  App,
  cacheConnection,
  generateSourceOptionsHash,
  cacheConnectionWithConfiguration,
  getCachedConnection,
  parseJson,
  isEmpty,
  ConnectionTestResult,
  cleanSensitiveData,
  getCurrentToken,
  getRefreshedToken,
  getAuthUrl,
  sanitizeParams,
  sanitizeHeaders,
  sanitizeCookies,
  sanitizeSearchParams,
  checkIfContentTypeIsURLenc,
  checkIfContentTypeIsMultipartFormData,
  checkIfContentTypeIsJson,
  validateAndSetRequestOptionsBasedOnAuthType,
  getTokenForClientCredentialsGrant,
  fetchHttpsCertsForCustomCA,
  redactHeaders,
  cookiesToString,
  sanitizeSortPairs,
  validateUrlForSSRF,
  validateUrlForSSRFSync,
  isPrivateIP,
  getSSRFConfig,
  getSSRFProtectionOptions,
  queryErrorMessage,
  getTooljetEdition,
  QueryBuilder,
  QueryBuilderError,
  createQueryBuilder,
};
