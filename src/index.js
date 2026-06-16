const express = require('express');
const chalk = require('chalk');
const MockHandler = require('./lib/mockHandler');
const createMockRouter = require('./routes/mock');
const createAdminRouter = require('./routes/admin');

function createServer(options = {}) {
  const app = express();
  const port = options.port || process.env.PORT || 3000;
  const contractsDir = options.contractsDir || process.env.CONTRACTS_DIR || './contracts';
  const mockPrefix = options.mockPrefix || '/api';
  const adminPrefix = options.adminPrefix || '/_admin';

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  const mockHandler = new MockHandler({ contractsDir });
  mockHandler.loadContracts();

  app.use((req, res, next) => {
    console.log(chalk.gray(`[${new Date().toISOString()}] ${chalk.cyan(req.method)} ${req.path}`));
    next();
  });

  app.use(adminPrefix, createAdminRouter(mockHandler, { contractsDir }));

  app.use(mockPrefix, createMockRouter(mockHandler));

  app.get('/', (req, res) => {
    const endpoints = mockHandler.getEndpoints();
    res.json({
      name: 'API Mock & Contract Testing Service',
      version: '1.0.0',
      endpoints: endpoints.length,
      mock_endpoints: endpoints.map(ep => `${ep.method} ${mockPrefix}${ep.path}`),
      admin_api: {
        contracts: `${adminPrefix}/contracts`,
        state: `${adminPrefix}/state`,
        scenarios: `${adminPrefix}/scenarios`,
        health: `${adminPrefix}/health`,
      },
    });
  });

  app.use((req, res) => {
    res.status(404).json({
      error: 'Not Found',
      path: req.path,
      message: `No mock endpoint defined for ${req.method} ${req.path}`,
    });
  });

  app.use((err, req, res, next) => {
    console.error(chalk.red('Server error:'), err);
    res.status(500).json({
      error: 'Internal Server Error',
      message: err.message,
    });
  });

  const server = {
    app,
    mockHandler,
    listen: (listenPort = port) => {
      return app.listen(listenPort, () => {
        console.log('\n' + chalk.bold.green('🚀 API Mock & Contract Testing Service'));
        console.log(chalk.gray('========================================\n'));
        console.log(chalk.white(`Mock server:  `) + chalk.cyan(`http://localhost:${listenPort}${mockPrefix}`));
        console.log(chalk.white(`Admin API:    `) + chalk.cyan(`http://localhost:${listenPort}${adminPrefix}`));
        console.log(chalk.white(`Contracts:    `) + chalk.yellow(contractsDir));
        console.log(chalk.white(`Endpoints:    `) + chalk.green(`${mockHandler.getEndpoints().length} endpoints loaded`));
        console.log('');
      });
    },
  };

  return server;
}

if (require.main === module) {
  const server = createServer();
  server.listen();
}

module.exports = createServer;
