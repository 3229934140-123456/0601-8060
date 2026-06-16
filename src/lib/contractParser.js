const fs = require('fs');
const path = require('path');

class ContractParser {
  constructor(contractsDir) {
    this.contractsDir = contractsDir || path.join(process.cwd(), 'contracts');
    this.contracts = [];
    this.endpoints = [];
  }

  loadAll() {
    if (!fs.existsSync(this.contractsDir)) {
      throw new Error(`Contracts directory not found: ${this.contractsDir}`);
    }

    const files = fs.readdirSync(this.contractsDir)
      .filter(f => f.endsWith('.json') || f.endsWith('.js'));

    for (const file of files) {
      const filePath = path.join(this.contractsDir, file);
      try {
        let contract;
        if (file.endsWith('.js')) {
          delete require.cache[require.resolve(filePath)];
          contract = require(filePath);
        } else {
          const content = fs.readFileSync(filePath, 'utf-8');
          contract = JSON.parse(content);
        }
        this.contracts.push(contract);
        this._extractEndpoints(contract);
      } catch (e) {
        console.error(`Failed to load contract ${file}:`, e.message);
      }
    }

    return this;
  }

  _extractEndpoints(contract) {
    if (!contract.endpoints || !Array.isArray(contract.endpoints)) {
      return;
    }

    for (const endpoint of contract.endpoints) {
      const fullEndpoint = {
        ...endpoint,
        contractName: contract.name || 'unknown',
        contractVersion: contract.version || '1.0.0',
      };
      this.endpoints.push(fullEndpoint);
    }
  }

  getAllEndpoints() {
    return this.endpoints;
  }

  findEndpoint(method, path) {
    const candidates = this.endpoints.filter(ep => {
      if (ep.method.toUpperCase() !== method.toUpperCase()) {
        return false;
      }
      return this._matchPath(ep.path, path);
    });

    if (candidates.length === 0) {
      return null;
    }

    candidates.sort((a, b) => {
      const aParamCount = (a.path.match(/\/:/g) || []).length;
      const bParamCount = (b.path.match(/\/:/g) || []).length;
      return aParamCount - bParamCount;
    });

    return candidates[0];
  }

  _matchPath(pattern, actualPath) {
    const patternParts = pattern.split('/').filter(Boolean);
    const actualParts = actualPath.split('/').filter(Boolean);

    if (patternParts.length !== actualParts.length) {
      return false;
    }

    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i].startsWith(':')) {
        continue;
      }
      if (patternParts[i] !== actualParts[i]) {
        return false;
      }
    }

    return true;
  }

  extractPathParams(pattern, actualPath) {
    const params = {};
    const patternParts = pattern.split('/').filter(Boolean);
    const actualParts = actualPath.split('/').filter(Boolean);

    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i].startsWith(':')) {
        const paramName = patternParts[i].slice(1);
        params[paramName] = actualParts[i];
      }
    }

    return params;
  }

  getScenarios(endpoint) {
    return endpoint.scenarios || [];
  }

  getDefaultScenario(endpoint) {
    const scenarios = this.getScenarios(endpoint);
    return scenarios.find(s => s.isDefault) || scenarios[0];
  }

  findScenario(endpoint, scenarioName) {
    const scenarios = this.getScenarios(endpoint);
    return scenarios.find(s => s.name === scenarioName);
  }

  matchScenario(endpoint, req) {
    const scenarios = this.getScenarios(endpoint);
    
    for (const scenario of scenarios) {
      if (!scenario.match) continue;
      
      if (this._matchConditions(scenario.match, req)) {
        return scenario;
      }
    }

    return this.getDefaultScenario(endpoint);
  }

  _matchConditions(conditions, req) {
    if (conditions.queryParams) {
      for (const [key, value] of Object.entries(conditions.queryParams)) {
        if (req.query[key] !== value) {
          return false;
        }
      }
    }

    if (conditions.headers) {
      for (const [key, value] of Object.entries(conditions.headers)) {
        const headerValue = req.headers[key.toLowerCase()];
        if (headerValue !== value) {
          return false;
        }
      }
    }

    if (conditions.body) {
      const body = req.body || {};
      for (const [key, value] of Object.entries(conditions.body)) {
        if (body[key] !== value) {
          return false;
        }
      }
    }

    if (conditions.pathParams) {
      for (const [key, value] of Object.entries(conditions.pathParams)) {
        if (req.params[key] !== value) {
          return false;
        }
      }
    }

    return true;
  }
}

module.exports = ContractParser;
