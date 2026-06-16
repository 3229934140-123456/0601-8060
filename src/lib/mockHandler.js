const ContractParser = require('./contractParser');
const MockDataGenerator = require('./mockDataGenerator');
const { globalState } = require('./statefulMock');

class MockHandler {
  constructor(options = {}) {
    this.contractParser = new ContractParser(options.contractsDir);
    this.dataGenerator = new MockDataGenerator();
    this.state = options.state || globalState;
    this.scenarioOverrides = new Map();
  }

  loadContracts() {
    this.contractParser.loadAll();
    return this;
  }

  setScenario(endpointKey, scenarioName) {
    this.scenarioOverrides.set(endpointKey, scenarioName);
  }

  clearScenario(endpointKey) {
    this.scenarioOverrides.delete(endpointKey);
  }

  clearAllScenarios() {
    this.scenarioOverrides.clear();
  }

  handleRequest(req) {
    const method = req.method.toUpperCase();
    const path = req.path;

    const endpoint = this.contractParser.findEndpoint(method, path);
    if (!endpoint) {
      return {
        status: 404,
        body: { error: 'Endpoint not found in contract', path, method },
      };
    }

    const params = this.contractParser.extractPathParams(endpoint.path, path);
    req.params = { ...req.params, ...params };

    const stateful = endpoint.stateful;
    if (stateful) {
      return this._handleStatefulRequest(endpoint, req);
    }

    return this._handleStatelessRequest(endpoint, req);
  }

  _handleStatelessRequest(endpoint, req) {
    const scenario = this._selectScenario(endpoint, req);

    const response = this.dataGenerator.generateFromScenario(scenario, {
      request: req,
      params: req.params,
      query: req.query,
      body: req.body,
      state: this.state.getState(),
    });

    return {
      status: response.status,
      headers: {
        'Content-Type': 'application/json',
        ...response.headers,
      },
      body: response.body,
      scenario: scenario.name,
    };
  }

  _handleStatefulRequest(endpoint, req) {
    const stateful = endpoint.stateful;
    const scenario = this._selectScenario(endpoint, req);

    const stateResult = this.state.executeOperation(stateful, req);

    if (stateful.action === 'get' && !stateResult) {
      return {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
        body: { error: 'Resource not found', id: req.params[stateful.idParam] },
      };
    }

    if (stateful.action === 'delete') {
      if (stateResult) {
        return {
          status: 204,
          headers: { 'Content-Type': 'application/json' },
          body: null,
        };
      } else {
        return {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
          body: { error: 'Resource not found' },
        };
      }
    }

    const response = scenario.response || {};
    let responseBody;

    if (response.body && response.body.schema) {
      const generated = this.dataGenerator.generate(response.body.schema, {
        request: req,
        params: req.params,
        query: req.query,
        body: req.body,
        state: this.state.getState(),
      });
      
      if (typeof generated === 'object' && generated !== null && typeof stateResult === 'object' && stateResult !== null) {
        responseBody = { ...generated, ...stateResult };
      } else {
        responseBody = stateResult;
      }
    } else if (response.body) {
      responseBody = response.body;
    } else {
      responseBody = stateResult;
    }

    const status = response.status || 
      (stateful.action === 'create' ? 201 : 
       stateful.action === 'delete' ? 204 : 200);

    return {
      status,
      headers: {
        'Content-Type': 'application/json',
        ...(response.headers || {}),
      },
      body: responseBody,
      scenario: scenario.name,
    };
  }

  _selectScenario(endpoint, req) {
    const endpointKey = `${endpoint.method}:${endpoint.path}`;
    const overrideScenario = this.scenarioOverrides.get(endpointKey);

    if (overrideScenario) {
      const scenario = this.contractParser.findScenario(endpoint, overrideScenario);
      if (scenario) {
        return scenario;
      }
    }

    const scenario = this.contractParser.matchScenario(endpoint, req);
    return scenario || this.contractParser.getDefaultScenario(endpoint);
  }

  getEndpoints() {
    return this.contractParser.getAllEndpoints();
  }

  getState() {
    return this.state.getState();
  }

  resetState() {
    this.state.reset();
  }

  getEndpoint(method, path) {
    return this.contractParser.findEndpoint(method, path);
  }
}

module.exports = MockHandler;
