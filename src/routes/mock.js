const express = require('express');
const MockHandler = require('../lib/mockHandler');

function createMockRouter(mockHandler) {
  const router = express.Router();

  router.use((req, res, next) => {
    try {
      const result = mockHandler.handleRequest(req);
      
      res.set('X-Mock-Scenario', result.scenario || 'default');
      res.set('X-Mock-Engine', 'contract-mock');
      
      if (result.headers) {
        for (const [key, value] of Object.entries(result.headers)) {
          res.set(key, value);
        }
      }

      if (result.status === 204 || result.body === null) {
        return res.status(result.status).end();
      }

      res.status(result.status).json(result.body);
    } catch (e) {
      console.error('Mock handler error:', e);
      res.status(500).json({
        error: 'Mock server error',
        message: e.message,
      });
    }
  });

  return router;
}

module.exports = createMockRouter;
