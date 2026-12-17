import Ajv, { type JSONSchemaType, type ValidateFunction } from 'ajv';
import { expect } from '@playwright/test';

const ajv = new Ajv({ allErrors: true });
const cache = new WeakMap<object, ValidateFunction>();

/** Asserts that `data` matches a JSON schema, with a readable error list on failure. */
export function expectSchema<T>(data: unknown, schema: JSONSchemaType<T> | object): asserts data is T {
  let validate = cache.get(schema);
  if (!validate) {
    validate = ajv.compile(schema);
    cache.set(schema, validate);
  }
  const valid = validate(data);
  expect(valid, `Schema errors:\n${ajv.errorsText(validate.errors, { separator: '\n' })}`).toBe(true);
}
