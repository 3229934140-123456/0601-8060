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
    }

    return results;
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
