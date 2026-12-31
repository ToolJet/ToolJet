import { type Counter, metrics } from '@opentelemetry/api';
import { METRIC } from '@otel/semconv';
import { ValidationArea, ValidationMode, ValidationResult, WriteSource } from '../types';

let issues: Counter | undefined;

/** Counts each problem found. Every label comes from a fixed set: no app, workspace or path. */
export function countValidationIssues(
  area: ValidationArea,
  source: WriteSource,
  mode: ValidationMode,
  { errors, warnings }: ValidationResult
): void {
  try {
    // Created on first use: a counter made before the SDK starts never records.
    issues ??= metrics.getMeter('tooljet-app').createCounter(METRIC.APP_VALIDATION_ISSUES, {
      description: 'Problems found by app validation',
      unit: '1',
    });
    const errorOutcome = mode === 'enforce' ? 'blocked' : 'reported';
    for (const { code, severity } of errors)
      issues.add(1, { area, source, mode, code, severity, outcome: errorOutcome });
    for (const { code, severity } of warnings) issues.add(1, { area, source, mode, code, severity, outcome: 'warned' });
  } catch {
    // Telemetry must never break a write.
  }
}
