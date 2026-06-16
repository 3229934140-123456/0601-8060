const jsf = require('json-schema-faker');
const { v4: uuidv4 } = require('uuid');

jsf.option({
  alwaysFakeOptionals: true,
  fillProperties: true,
  failOnInvalidFormat: false,
});

class MockDataGenerator {
  constructor() {
    this.customGenerators = new Map();
    this._registerDefaultGenerators();
  }

  _registerDefaultGenerators() {
    this.registerGenerator('uuid', () => uuidv4());
    this.registerGenerator('now', () => new Date().toISOString());
    this.registerGenerator('timestamp', () => Date.now());
    this.registerGenerator('increment', (context) => {
      context.counter = (context.counter || 0) + 1;
      return context.counter;
    });
  }

  registerGenerator(name, fn) {
    this.customGenerators.set(name, fn);
  }

  generate(schema, options = {}) {
    if (!schema) {
      return null;
    }

    const context = {
      request: options.request || {},
      params: options.params || {},
      query: options.query || {},
      body: options.body || {},
      state: options.state || {},
      counter: 0,
    };

    if (schema.$mock) {
      return this._generateCustomMock(schema.$mock, context);
    }

    if (schema.type === 'object' || schema.type === 'array' || schema.properties || schema.items) {
      try {
        const result = jsf.generate(schema);
        return this._applyTemplateValues(result, schema, context);
      } catch (e) {
        console.warn('jsf generation failed, using fallback:', e.message);
        return this._generateFallback(schema, context);
      }
    }

    return this._generateSimpleValue(schema, context);
  }

  _generateCustomMock(mockDef, context) {
    if (typeof mockDef === 'string') {
      return this._resolveTemplate(mockDef, context);
    }

    if (typeof mockDef === 'object' && mockDef !== null) {
      if (mockDef.generator && this.customGenerators.has(mockDef.generator)) {
        const gen = this.customGenerators.get(mockDef.generator);
        return gen(context, mockDef.params);
      }

      if (mockDef.value !== undefined) {
        return mockDef.value;
      }

      if (mockDef.ref) {
        return this._resolveRef(mockDef.ref, context);
      }

      if (mockDef.pick && Array.isArray(mockDef.pick)) {
        const idx = Math.floor(Math.random() * mockDef.pick.length);
        return mockDef.pick[idx];
      }

      if (mockDef.template) {
        if (typeof mockDef.template === 'string') {
          return this._resolveTemplate(mockDef.template, context);
        }
        if (typeof mockDef.template === 'object' && mockDef.template !== null) {
          return this._resolveTemplateObject(mockDef.template, context);
        }
      }

      if (mockDef.array) {
        const count = mockDef.count || 3;
        const result = [];
        for (let i = 0; i < count; i++) {
          context.arrayIndex = i;
          result.push(this.generate(mockDef.array, { ...this._getContextOptions(context) }));
        }
        return result;
      }
    }

    return mockDef;
  }

  _getContextOptions(context) {
    return {
      request: context.request,
      params: context.params,
      query: context.query,
      body: context.body,
      state: context.state,
    };
  }

  _generateFallback(schema, context) {
    const type = schema.type || 'object';

    switch (type) {
      case 'string':
        return this._generateString(schema, context);
      case 'number':
      case 'integer':
        return this._generateNumber(schema);
      case 'boolean':
        return Math.random() > 0.5;
      case 'array':
        return this._generateArray(schema, context);
      case 'object':
      default:
        return this._generateObject(schema, context);
    }
  }

  _generateSimpleValue(schema, context) {
    const type = schema.type || 'string';

    switch (type) {
      case 'string':
        return this._generateString(schema, context);
      case 'number':
      case 'integer':
        return this._generateNumber(schema);
      case 'boolean':
        return Math.random() > 0.5;
      case 'null':
        return null;
      default:
        return null;
    }
  }

  _generateString(schema, context) {
    if (schema.enum && schema.enum.length > 0) {
      return schema.enum[Math.floor(Math.random() * schema.enum.length)];
    }

    if (schema.format) {
      return this._generateFormattedString(schema.format, context);
    }

    if (schema.pattern) {
      return this._generateFromPattern(schema.pattern);
    }

    const minLength = schema.minLength || 5;
    const maxLength = schema.maxLength || 20;
    const length = Math.floor(Math.random() * (maxLength - minLength + 1)) + minLength;

    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }

    return result;
  }

  _generateFormattedString(format, context) {
    switch (format) {
      case 'uuid':
        return uuidv4();
      case 'date-time':
        return new Date().toISOString();
      case 'date':
        return new Date().toISOString().split('T')[0];
      case 'email':
        return `user${Math.floor(Math.random() * 1000)}@example.com`;
      case 'uri':
      case 'url':
        return `https://example.com/resource/${Math.floor(Math.random() * 1000)}`;
      case 'hostname':
        return `host-${Math.floor(Math.random() * 100)}.example.com`;
      case 'ipv4':
        return `${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
      case 'now':
        return new Date().toISOString();
      default:
        return `string_${format}_${Math.floor(Math.random() * 1000)}`;
    }
  }

  _generateFromPattern(pattern) {
    return `pattern_${pattern.substring(0, 10)}_${Math.floor(Math.random() * 1000)}`;
  }

  _generateNumber(schema) {
    const minimum = schema.minimum !== undefined ? schema.minimum : 0;
    const maximum = schema.maximum !== undefined ? schema.maximum : 100;
    const isInteger = schema.type === 'integer';

    const range = maximum - minimum;
    const value = minimum + Math.random() * range;

    if (isInteger) {
      return Math.floor(value);
    }

    return Math.round(value * 100) / 100;
  }

  _generateArray(schema, context) {
    const minItems = schema.minItems || 1;
    const maxItems = schema.maxItems || 5;
    const count = Math.floor(Math.random() * (maxItems - minItems + 1)) + minItems;

    const result = [];
    const itemSchema = schema.items || {};

    for (let i = 0; i < count; i++) {
      context.arrayIndex = i;
      result.push(this.generate(itemSchema, { ...this._getContextOptions(context) }));
    }

    return result;
  }

  _generateObject(schema, context) {
    const result = {};
    const properties = schema.properties || {};
    const required = schema.required || [];

    const keys = Object.keys(properties);
    
    for (const key of keys) {
      if (!required.includes(key) && Math.random() > 0.7) {
        continue;
      }
      result[key] = this.generate(properties[key], { ...this._getContextOptions(context) });
    }

    return result;
  }

  _applyTemplateValues(data, schema, context) {
    if (!schema || !schema.$template) {
      return data;
    }

    const walk = (obj, templateDef) => {
      if (typeof templateDef !== 'object' || templateDef === null) {
        return obj;
      }

      if (typeof obj !== 'object' || obj === null) {
        return obj;
      }

      for (const [key, value] of Object.entries(templateDef)) {
        if (typeof value === 'string' && value.startsWith('{{') && value.endsWith('}}')) {
          obj[key] = this._resolveTemplate(value, context);
        } else if (typeof value === 'object') {
          walk(obj[key], value);
        }
      }

      return obj;
    };

    return walk(data, schema.$template);
  }

  _resolveTemplateObject(obj, context) {
    if (typeof obj !== 'object' || obj === null) {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map(item => this._resolveTemplateObject(item, context));
    }

    const result = {};
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string') {
        const singleVarMatch = value.match(/^\{\{([^}]+)\}\}$/);
        if (singleVarMatch) {
          const rawValue = this._evaluateExpression(singleVarMatch[1].trim(), context);
          result[key] = rawValue !== undefined ? rawValue : value;
        } else {
          result[key] = this._resolveTemplate(value, context);
        }
      } else if (typeof value === 'object' && value !== null) {
        result[key] = this._resolveTemplateObject(value, context);
      } else {
        result[key] = value;
      }
    }
    return result;
  }

  _resolveTemplate(template, context) {
    return template.replace(/\{\{([^}]+)\}\}/g, (match, expr) => {
      return this._evaluateExpression(expr.trim(), context);
    });
  }

  _evaluateExpression(expr, context) {
    if (expr.startsWith('params.')) {
      const key = expr.slice(7);
      return context.params?.[key] ?? match;
    }
    if (expr.startsWith('query.')) {
      const key = expr.slice(6);
      return context.query?.[key] ?? '';
    }
    if (expr.startsWith('body.')) {
      const key = expr.slice(5);
      return context.body?.[key] ?? '';
    }
    if (expr.startsWith('request.')) {
      const key = expr.slice(8);
      return context.request?.[key] ?? '';
    }
    if (expr.startsWith('state.')) {
      const path = expr.slice(6).split('.');
      let val = context.state;
      for (const p of path) {
        if (val === undefined || val === null) break;
        val = val[p];
      }
      return val ?? '';
    }
    if (expr === 'uuid') {
      return uuidv4();
    }
    if (expr === 'now' || expr === 'timestamp') {
      return new Date().toISOString();
    }
    if (expr === 'randomInt') {
      return Math.floor(Math.random() * 1000);
    }

    return '';
  }

  _resolveRef(ref, context) {
    if (ref.startsWith('params.')) {
      return context.params?.[ref.slice(7)];
    }
    if (ref.startsWith('query.')) {
      return context.query?.[ref.slice(6)];
    }
    if (ref.startsWith('body.')) {
      return context.body?.[ref.slice(5)];
    }
    if (ref.startsWith('state.')) {
      const path = ref.slice(6).split('.');
      let val = context.state;
      for (const p of path) {
        if (val === undefined || val === null) return undefined;
        val = val[p];
      }
      return val;
    }
    return undefined;
  }

  generateFromScenario(scenario, options = {}) {
    const response = scenario.response || {};
    
    let body;
    if (response.body) {
      if (response.body.$mock) {
        body = this._generateCustomMock(response.body.$mock, {
          request: options.request || {},
          params: options.params || {},
          query: options.query || {},
          body: options.body || {},
          state: options.state || {},
          counter: options.counter || 0,
        });
      } else if (response.body.schema) {
        body = this.generate(response.body.schema, options);
      } else {
        body = response.body;
      }
    }

    return {
      status: response.status || 200,
      headers: response.headers || {},
      body,
    };
  }
}

module.exports = MockDataGenerator;
