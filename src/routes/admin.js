const express = require('express');
const ContractValidator = require('../lib/contractValidator');

function createAdminRouter(mockHandler, options = {}) {
  const router = express.Router();
  const validator = new ContractValidator(options.contractsDir);
  validator.loadContracts();

  router.get('/contracts', (req, res) => {
    const endpoints = mockHandler.getEndpoints();
    res.json({
      total: endpoints.length,
      endpoints: endpoints.map(ep => ({
        method: ep.method,
        path: ep.path,
        description: ep.description,
        scenarios: (ep.scenarios || []).map(s => ({
          name: s.name,
          description: s.description,
          isDefault: s.isDefault,
        })),
        stateful: ep.stateful ? {
          collection: ep.stateful.collection,
          action: ep.stateful.action,
        } : null,
      })),
    });
  });

  router.get('/contracts/:method/*', (req, res) => {
    const method = req.params.method.toUpperCase();
    const path = '/' + req.params[0];
    
    const endpoint = mockHandler.getEndpoint(method, path);
    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    res.json(endpoint);
  });

  router.get('/state', (req, res) => {
    const state = mockHandler.getState();
    res.json({
      collections: Object.keys(state),
      state,
    });
  });

  router.get('/state/:collection', (req, res) => {
    const state = mockHandler.getState();
    const collection = state[req.params.collection] || [];

    res.json({
      collection: req.params.collection,
      count: collection.length,
      items: collection,
    });
  });

  router.post('/state/reset', (req, res) => {
    mockHandler.resetState();
    res.json({ message: 'State reset successfully' });
  });

  router.get('/scenarios', (req, res) => {
    const endpoints = mockHandler.getEndpoints();
    const scenarios = {};

    for (const ep of endpoints) {
      const key = `${ep.method}:${ep.path}`;
      scenarios[key] = {
        current: mockHandler.scenarioOverrides.get(key) || 'auto',
        available: (ep.scenarios || []).map(s => s.name),
      };
    }

    res.json(scenarios);
  });

  router.post('/scenarios/:method/*', (req, res) => {
    const method = req.params.method.toUpperCase();
    const path = '/' + req.params[0];
    const { scenario } = req.body;

    const endpoint = mockHandler.getEndpoint(method, path);
    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found' });
    }

    const key = `${method}:${endpoint.path}`;

    if (!scenario || scenario === 'auto' || scenario === 'default') {
      mockHandler.clearScenario(key);
      return res.json({
        message: 'Scenario reset to auto-select',
        scenario: 'auto',
        endpoint: key,
      });
    }

    const scenarios = mockHandler.contractParser.getScenarios(endpoint);
    const exists = scenarios.find(s => s.name === scenario);
    
    if (!exists) {
      return res.status(400).json({
        error: 'Scenario not found',
        available: scenarios.map(s => s.name),
      });
    }

    mockHandler.setScenario(key, scenario);
    res.json({
      message: 'Scenario set successfully',
      scenario,
      endpoint: key,
    });
  });

  router.delete('/scenarios', (req, res) => {
    mockHandler.clearAllScenarios();
    res.json({ message: 'All scenarios reset' });
  });

  router.post('/validate/response/:method/*', (req, res) => {
    const method = req.params.method.toUpperCase();
    const path = '/' + req.params[0];
    const { response, scenario } = req.body;

    const endpoint = validator.findEndpoint(method, path);
    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found in contract' });
    }

    const result = validator.validateResponse(endpoint, response, { scenario });

    res.json({
      valid: result.valid,
      endpoint: `${method} ${path}`,
      scenario: scenario || 'default',
      errors: result.errors,
      warnings: result.warnings,
    });
  });

  router.post('/validate/request/:method/*', (req, res) => {
    const method = req.params.method.toUpperCase();
    const path = '/' + req.params[0];
    const { request } = req.body;

    const endpoint = validator.findEndpoint(method, path);
    if (!endpoint) {
      return res.status(404).json({ error: 'Endpoint not found in contract' });
    }

    const result = validator.validateRequest(endpoint, request || {});

    res.json({
      valid: result.valid,
      endpoint: `${method} ${path}`,
      errors: result.errors,
    });
  });

  router.get('/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'api-mock-contract-service',
      endpoints: mockHandler.getEndpoints().length,
      state: Object.keys(mockHandler.getState()).length,
    });
  });

  return router;
}

module.exports = createAdminRouter;
