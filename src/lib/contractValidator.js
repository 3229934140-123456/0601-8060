const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const ContractParser = require('./contractParser');

class ContractValidator {
  constructor(options = {}) {
    this.contractParser = new ContractParser(options.contractsDir);
    this.ajv = new Ajv({
      allErrors: true,
      strict: false,
      verbose: true,
    });
    addFormats(this.ajv);
    this._customFormats = new Map();
    this._registerDefaultFormats();
  }

  _registerDefaultFormats() {
    this.ajv.addFormat('uuid', {
      type: 'string',
      validate: (x) => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x),
    });
  }

  loadContracts() {
    this.contractParser.loadAll();
    return this;
  }

  validateResponse(endpoint, response, options = {}) {
    const scenarioName = options.scenario || 'default';
    const scenarios = this.contractParser.getScenarios(endpoint);
    const scenario = scenarios.find(s => s.name === scenarioName) || scenarios[0];

    if (!scenario || !scenario.response) {
      return {
        valid: false,
        errors: [{ message: 'No response definition not found' }],
      };
    }

    const expectedResponse = scenario.response;
    const results = {
      valid: true,
      errors: [],
      warnings: [],
    };

    if (expectedResponse.status && response.status !== expectedResponse.status) {
      results.valid = false;
      results.errors.push({
        type: 'status_code',
        expected: expectedResponse.status,
        actual: response.status,
        message: `Status code mismatch: expected ${expectedResponse.status}, got ${response.status}`,
      });
    }

    if (expectedResponse.headers) {
      const headerResults = this._validateHeaders(expectedResponse.headers, response.headers);
      results.errors.push(...headerResults.errors);
      results.warnings.push(...headerResults.warnings);
      if (headerResults.errors.length > 0) {
        results.valid = false;
      }
    }

    if (expectedResponse.body && expectedResponse.body.schema) {
      const bodyResults = this._validateBodySchema(expectedResponse.body.schema, response.body);
      results.errors.push(...bodyResults.errors);
      if (bodyResults.errors.length > 0) {
        results.valid = false;
      }
    } else if (expectedResponse.body && expectedResponse.body.$mock) {
      const mockResults = this._validateMockBody(expectedResponse.body.$mock, response.body);
      results.errors.push(...mockResults.errors);
      if (mockResults.errors.length > 0) {
        results.valid = false;
      }
    } else if (expectedResponse.body) {
      const fixedResults = this._validateFixedBody(expectedResponse.body, response.body);
      results.errors.push(...fixedResults.errors);
      if (fixedResults.errors.length > 0) {
        results.valid = false;
      }
    }

    return results;
  }

  _validateMockBody(mockDef, actualBody) {
    const errors = [];

    if (mockDef.template) {
      const templateErrors = this._validateTemplateBody(mockDef.template, actualBody, '');
      errors.push(...templateErrors);
    }

    if (mockDef.value !== undefined) {
      if (actualBody !== mockDef.value) {
        errors.push({
          type: 'body_mismatch',
          path: '/',
          expected: mockDef.value,
          actual: actualBody,
          message: `Body mismatch: expected ${JSON.stringify(mockDef.value)}, got ${JSON.stringify(actualBody)}`,
        });
      }
    }

    return { errors };
  }

  _validateTemplateBody(template, actual, path) {
    const errors = [];

    if (template === null || template === undefined) {
      return errors;
    }

    if (typeof template !== 'object') {
      return errors;
    }

    if (actual === null || actual === undefined) {
      errors.push({
        type: 'body_missing',
        path: path || '/',
        message: `Missing response body at ${path || '/'}`,
      });
      return errors;
    }

    if (typeof actual !== 'object') {
      errors.push({
        type: 'body_type_mismatch',
        path: path || '/',
        expected: typeof template,
        actual: typeof actual,
        message: `Body type mismatch at ${path || '/'}: expected ${typeof template}, got ${typeof actual}`,
      });
      return errors;
    }

    for (const [key, value] of Object.entries(template)) {
      const currentPath = path ? `${path}.${key}` : `/${key}`;

      if (actual[key] === undefined) {
        errors.push({
          type: 'field_missing',
          path: currentPath,
          field: key,
          message: `Missing required field: ${currentPath}`,
        });
        continue;
      }

      if (typeof value === 'string') {
        if (value.match(/^\{\{[^}]+\}\}$/)) {
          continue;
        }
        if (typeof actual[key] !== 'string') {
          errors.push({
            type: 'field_type_mismatch',
            path: currentPath,
            field: key,
            expected: 'string',
            actual: typeof actual[key],
            message: `Field ${currentPath} type mismatch: expected string, got ${typeof actual[key]}`,
          });
        }
      } else if (typeof value === 'number') {
        if (typeof actual[key] !== 'number') {
          errors.push({
            type: 'field_type_mismatch',
            path: currentPath,
            field: key,
            expected: 'number',
            actual: typeof actual[key],
            message: `Field ${currentPath} type mismatch: expected number, got ${typeof actual[key]}`,
          });
        }
      } else if (typeof value === 'boolean') {
        if (typeof actual[key] !== 'boolean') {
          errors.push({
            type: 'field_type_mismatch',
            path: currentPath,
            field: key,
            expected: 'boolean',
            actual: typeof actual[key],
            message: `Field ${currentPath} type mismatch: expected boolean, got ${typeof actual[key]}`,
          });
        }
      } else if (Array.isArray(value)) {
        if (!Array.isArray(actual[key])) {
          errors.push({
            type: 'field_type_mismatch',
            path: currentPath,
            field: key,
            expected: 'array',
            actual: typeof actual[key],
            message: `Field ${currentPath} type mismatch: expected array, got ${typeof actual[key]}`,
          });
        }
      } else if (typeof value === 'object' && value !== null) {
        const nestedErrors = this._validateTemplateBody(value, actual[key], currentPath);
        errors.push(...nestedErrors);
      }
    }

    return errors;
  }

  _validateFixedBody(expectedBody, actualBody) {
    const errors = [];

    if (expectedBody === null || expectedBody === undefined) {
      return { errors };
    }

    if (actualBody === null || actualBody === undefined) {
      errors.push({
        type: 'body_missing',
        path: '/',
        message: 'Missing response body',
      });
      return { errors };
    }

    const validateFields = (expected, actual, path) => {
      if (expected === null || expected === undefined) return;

      if (typeof expected !== 'object' || expected === null) {
        if (actual !== expected) {
          errors.push({
            type: 'body_mismatch',
            path: path || '/',
            expected,
            actual,
            message: `Body mismatch at ${path || '/'}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
          });
        }
        return;
      }

      if (typeof actual !== 'object' || actual === null) {
        errors.push({
          type: 'body_type_mismatch',
          path: path || '/',
          expected: typeof expected,
          actual: typeof actual,
          message: `Body type mismatch at ${path || '/'}: expected ${typeof expected}, got ${typeof actual}`,
        });
        return;
      }

      for (const [key, value] of Object.entries(expected)) {
        const currentPath = path ? `${path}.${key}` : `/${key}`;

        if (actual[key] === undefined) {
          errors.push({
            type: 'field_missing',
            path: currentPath,
            field: key,
            message: `Missing required field: ${currentPath}`,
          });
          continue;
        }

        if (typeof value !== 'object' || value === null) {
          if (actual[key] !== value) {
            errors.push({
              type: 'field_mismatch',
              path: currentPath,
              field: key,
              expected: value,
              actual: actual[key],
              message: `Field ${currentPath} mismatch: expected ${JSON.stringify(value)}, got ${JSON.stringify(actual[key])}`,
            });
          }
        } else if (Array.isArray(value)) {
          if (!Array.isArray(actual[key])) {
            errors.push({
              type: 'field_type_mismatch',
              path: currentPath,
              field: key,
              expected: 'array',
              actual: typeof actual[key],
              message: `Field ${currentPath} type mismatch: expected array, got ${typeof actual[key]}`,
            });
          } else {
            for (let i = 0; i < value.length; i++) {
              validateFields(value[i], actual[key]?.[i], `${currentPath}[${i}]`);
            }
          }
        } else {
          validateFields(value, actual[key], currentPath);
        }
      }
    };

    validateFields(expectedBody, actualBody, '');
    return { errors };
  }

  _validateHeaders(expectedHeaders, actualHeaders) {
    const errors = [];
    const warnings = [];

    if (!actualHeaders) {
      actualHeaders = {};
    }

    for (const [key, value] of Object.entries(expectedHeaders)) {
      const actualValue = actualHeaders[key.toLowerCase()] || actualHeaders[key];
      
      if (actualValue === undefined) {
        errors.push({
          type: 'header_missing',
          header: key,
          message: `Missing required header: ${key}`,
        });
      } else if (typeof value === 'string') {
        if (value.includes('{{')) {
          continue;
        }
        if (actualValue !== value) {
          errors.push({
            type: 'header_mismatch',
            header: key,
            expected: value,
            actual: actualValue,
            message: `Header ${key} mismatch: expected "${value}", got "${actualValue}"`,
          });
        }
      }
    }

    return { errors, warnings };
  }

  _validateBodySchema(schema, body) {
    const errors = [];

    try {
      const validate = this.ajv.compile(schema);
      const valid = validate(body);

      if (!valid) {
        for (const err of validate.errors) {
        }

        for (const err of validate.errors) {
          errors.push({
            type: 'schema_validation',
            path: err.instancePath || '/',
            keyword: err.keyword,
            message: err.message,
            params: err.params,
            detailed: err,
          });
        }
      }
    } catch (e) {
      errors.push({
        type: 'schema_error',
        message: `Schema compilation error: ${e.message}`,
      });
    }

    return { errors };
  }

  validateRequest(endpoint, req, options = {}) {
    const results = {
      valid: true,
      errors: [],
      warnings: [],
    };

    if (endpoint.request?.body?.schema && req.body !== undefined) {
      const bodyResults = this._validateBodySchema(endpoint.request.body.schema, req.body);
      results.errors.push(...bodyResults.errors);
      if (bodyResults.errors.length > 0) {
        results.valid = false;
      }
    }

    if (endpoint.request?.queryParams) {
      const queryResults = this._validateQueryParams(endpoint.request.queryParams, req.query);
      results.errors.push(...queryResults.errors);
      if (queryResults.errors.length > 0) {
        results.valid = false;
      }
    }

    if (endpoint.request?.headers) {
      const headerResults = this._validateHeaders(endpoint.request.headers, req.headers);
      results.errors.push(...headerResults.errors);
      if (headerResults.errors.length > 0) {
        results.valid = false;
      }
    }

    return results;
  }

  _validateQueryParams(expectedParams, actualParams) {
    const errors = [];

    if (!actualParams) {
      actualParams = {};
    }

    for (const [key, def] of Object.entries(expectedParams)) {
      const value = actualParams[key];

      if (def.required && value === undefined) {
        errors.push({
          type: 'query_param_missing',
          param: key,
          message: `Missing required query parameter: ${key}`,
        });
        continue;
      }

      if (value !== undefined && def.schema) {
        const schema = { type: def.type || 'string', ...def.schema };
        const validate = this.ajv.compile(schema);
        const valid = validate(value);
        if (!valid) {
          for (const err of validate.errors) {
            errors.push({
              type: 'query_param_invalid',
              param: key,
              message: `Query param ${key}: ${err.message}`,
            });
          }
        }
      }
    }

    return { errors };
  }

  async validateAgainstBackend(endpoint, backendResponse, options = {}) {
    return this.validateResponse(endpoint, backendResponse, options);
  }

  findEndpoint(method, path) {
    return this.contractParser.findEndpoint(method, path);
  }

  getAllEndpoints() {
    return this.contractParser.getAllEndpoints();
  }

  async validateAllEndpoints(validateFn, options = {}) {
    const results = [];
    const endpoints = this.getAllEndpoints();

    for (const endpoint of endpoints) {
      try {
        const result = await validateFn(endpoint);
        results.push({
          endpoint: `${endpoint.method} ${endpoint.path}`,
          ...result,
        });
      } catch (e) {
        results.push({
          endpoint: `${endpoint.method} ${endpoint.path}`,
          valid: false,
          errors: [{ message: e.message }],
        });
      }
    }

    const summary = {
      total: results.length,
      passed: results.filter(r => r.valid).length,
      failed: results.filter(r => !r.valid).length,
    };

    return { results, summary };
  }

  formatErrors(errors) {
    if (!errors || errors.length === 0) {
      return 'No errors';
    }

    return errors.map((err, i) => {
      let msg = `${i + 1}. [${err.type || 'error'}] `;
      if (err.path) {
        msg += `${err.path} - `;
      }
      msg += err.message;
      return msg;
    }).join('\n');
  }
}

module.exports = ContractValidator;
