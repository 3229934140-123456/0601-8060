const http = require('http');
const chalk = require('chalk');

const BASE_URL = 'http://localhost:3000';

function makeRequest(method, path, body, headers) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(headers || {}),
      },
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        let body;
        try {
          body = data ? JSON.parse(data) : null;
        } catch (e) {
          body = data;
        }
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });

    req.on('error', reject);

    if (body) {
      req.write(JSON.stringify(body));
    }

    req.end();
  });
}

let passed = 0;
let failed = 0;
let tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

async function runTests() {
  console.log(chalk.bold.cyan('\n🧪 API Mock & Contract Service Tests\n'));

  for (const t of tests) {
    try {
      await t.fn();
      console.log(chalk.green(`  ✓ ${t.name}`));
      passed++;
    } catch (e) {
      console.log(chalk.red(`  ✗ ${t.name}`));
      console.log(chalk.red(`    ${e.message}`));
      failed++;
    }
  }

  console.log(chalk.bold(`\n📊 测试结果: ${passed} passed, ${failed} failed, ${tests.length} total`));
  
  if (failed > 0) {
    process.exit(1);
  }
}

test('服务健康检查', async () => {
  const res = await makeRequest('GET', '/_admin/health');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (res.body.status !== 'ok') throw new Error('Expected status ok');
});

test('获取所有契约端点', async () => {
  const res = await makeRequest('GET', '/_admin/contracts');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!Array.isArray(res.body.endpoints)) throw new Error('Expected endpoints array');
  if (res.body.total < 1) throw new Error('Expected at least 1 endpoint');
});

test('动态 mock - 获取用户列表（无状态 schema 生成）', async () => {
  const res = await makeRequest('GET', '/api/users?empty=true');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (res.body.total !== 0) throw new Error('Expected total = 0');
  if (!Array.isArray(res.body.items)) throw new Error('Expected items array');
});

test('有状态 mock - 创建用户', async () => {
  const res = await makeRequest('POST', '/api/users', {
    name: '张三',
    email: 'zhangsan@example.com',
    role: 'user',
  });
  if (res.status !== 201) throw new Error(`Expected 201, got ${res.status}`);
  if (!res.body.id) throw new Error('Expected user id');
  if (res.body.name !== '张三') throw new Error('Expected name 张三');
  if (res.body.email !== 'zhangsan@example.com') throw new Error('Expected email');
  if (!res.body.createdAt) throw new Error('Expected createdAt');
});

test('有状态 mock - 创建后能查询到', async () => {
  const createRes = await makeRequest('POST', '/api/users', {
    name: '李四',
    email: 'lisi@example.com',
    role: 'admin',
  });
  const userId = createRes.body.id;

  const getRes = await makeRequest('GET', `/api/users/${userId}`);
  if (getRes.status !== 200) throw new Error(`Expected 200, got ${getRes.status}`);
  if (getRes.body.id !== userId) throw new Error('Expected same user id');
  if (getRes.body.name !== '李四') throw new Error('Expected name 李四');
});

test('有状态 mock - 列表包含已创建用户', async () => {
  await makeRequest('POST', '/api/users', {
    name: '王五',
    email: 'wangwu@example.com',
    role: 'user',
  });

  const listRes = await makeRequest('GET', '/api/users');
  if (listRes.status !== 200) throw new Error(`Expected 200, got ${listRes.status}`);
  if (!Array.isArray(listRes.body.items)) throw new Error('Expected items array');
  
  const found = listRes.body.items.find(u => u.name === '王五');
  if (!found) throw new Error('Expected to find 王五 in list');
});

test('有状态 mock - 更新用户', async () => {
  const createRes = await makeRequest('POST', '/api/users', {
    name: '赵六',
    email: 'zhaoliu@example.com',
    role: 'user',
  });
  const userId = createRes.body.id;

  const updateRes = await makeRequest('PUT', `/api/users/${userId}`, {
    name: '赵六updated',
    role: 'admin',
  });
  
  if (updateRes.status !== 200) throw new Error(`Expected 200, got ${updateRes.status}`);
  if (updateRes.body.name !== '赵六updated') throw new Error('Expected updated name');
  if (updateRes.body.role !== 'admin') throw new Error('Expected updated role');
});

test('有状态 mock - 删除用户', async () => {
  const createRes = await makeRequest('POST', '/api/users', {
    name: '测试删除',
    email: 'delete@example.com',
    role: 'user',
  });
  const userId = createRes.body.id;

  const deleteRes = await makeRequest('DELETE', `/api/users/${userId}`);
  if (deleteRes.status !== 204) throw new Error(`Expected 204, got ${deleteRes.status}`);

  const getRes = await makeRequest('GET', `/api/users/${userId}`);
  if (getRes.status !== 404) throw new Error('Expected 404 after delete');
});

test('有状态 mock - 不存在的用户返回 404', async () => {
  const res = await makeRequest('GET', '/api/users/non-existent-id');
  if (res.status !== 404) throw new Error(`Expected 404, got ${res.status}`);
});

test('多场景 - 默认场景', async () => {
  const res = await makeRequest('GET', '/api/orders');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!Array.isArray(res.body.data)) throw new Error('Expected data array');
});

test('多场景 - 按查询参数匹配空列表场景', async () => {
  const res = await makeRequest('GET', '/api/orders?status=none');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (res.body.data.length !== 0) throw new Error('Expected empty data array');
});

test('多场景 - 服务器错误场景', async () => {
  const res = await makeRequest('GET', '/api/orders?error=server');
  if (res.status !== 500) throw new Error(`Expected 500, got ${res.status}`);
  if (res.body.error !== 'Internal Server Error') throw new Error('Expected error message');
});

test('多场景 - 未授权场景（按 header 匹配）', async () => {
  const res = await makeRequest('GET', '/api/orders', null, {
    'Authorization': 'invalid',
  });
  if (res.status !== 401) throw new Error(`Expected 401, got ${res.status}`);
});

test('多场景 - 订单创建成功（模板变量）', async () => {
  const res = await makeRequest('POST', '/api/orders', {
    totalAmount: 99.99,
  });
  if (res.status !== 201) throw new Error(`Expected 201, got ${res.status}`);
  if (res.body.status !== 'pending') throw new Error('Expected pending status');
  if (res.body.totalAmount !== 99.99) throw new Error('Expected totalAmount from request body');
});

test('多场景 - 库存不足场景', async () => {
  const res = await makeRequest('POST', '/api/orders', {
    outOfStock: 'true',
  });
  if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`);
  if (res.body.code !== 40002) throw new Error('Expected error code 40002');
});

test('多场景 - 支付失败场景', async () => {
  const res = await makeRequest('POST', '/api/orders', {
    paymentFail: 'true',
  });
  if (res.status !== 402) throw new Error(`Expected 402, got ${res.status}`);
});

test('手动切换场景', async () => {
  const setRes = await makeRequest('POST', '/_admin/scenarios/GET/orders', {
    scenario: 'server_error',
  });
  if (setRes.status !== 200) throw new Error(`Expected 200, got ${setRes.status}`);

  const res = await makeRequest('GET', '/api/orders');
  if (res.status !== 500) throw new Error(`Expected 500 after scenario override, got ${res.status}`);

  await makeRequest('DELETE', '/_admin/scenarios');
});

test('获取 mock 状态', async () => {
  const res = await makeRequest('GET', '/_admin/state');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!res.body.state) throw new Error('Expected state object');
});

test('重置状态', async () => {
  const res = await makeRequest('POST', '/_admin/state/reset');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  
  const stateRes = await makeRequest('GET', '/_admin/state/users');
  if (stateRes.body.count !== 0) throw new Error('Expected empty collection after reset');
});

test('契约校验 - 合法响应', async () => {
  const res = await makeRequest('POST', '/_admin/validate/response/GET/users', {
    response: {
      status: 200,
      headers: {
        'X-Total-Count': '1',
      },
      body: {
        items: [{
          id: '123e4567-e89b-12d3-a456-426614174000',
          name: '测试',
          email: 'test@example.com',
          role: 'user',
          createdAt: '2024-01-01T00:00:00.000Z',
        }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    },
    scenario: 'success',
  });
  
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!res.body.valid) {
    throw new Error('Expected valid response: ' + JSON.stringify(res.body.errors));
  }
});

test('契约校验 - 非法响应（缺少必填字段）', async () => {
  const res = await makeRequest('POST', '/_admin/validate/response/GET/users', {
    response: {
      status: 200,
      body: {
        items: [{
          name: '测试',
        }],
        total: 1,
        page: 1,
      },
    },
    scenario: 'success',
  });
  
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (res.body.valid !== false) throw new Error('Expected invalid response');
  if (res.body.errors.length === 0) throw new Error('Expected validation errors');
});

test('产品列表 - schema 生成', async () => {
  const res = await makeRequest('GET', '/api/products');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!Array.isArray(res.body.list)) throw new Error('Expected list array');
  if (res.body.list.length === 0) throw new Error('Expected non-empty list');
  
  const first = res.body.list[0];
  if (!first.id) throw new Error('Expected product id');
  if (!first.name) throw new Error('Expected product name');
  if (typeof first.price !== 'number') throw new Error('Expected price as number');
});

test('产品详情 - 模板响应', async () => {
  const res = await makeRequest('GET', '/api/products/test-product-id');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (res.body.id !== 'test-product-id') throw new Error('Expected id from path param');
});

test('根路径信息', async () => {
  const res = await makeRequest('GET', '/');
  if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`);
  if (!res.body.name) throw new Error('Expected service name');
});

test('未定义端点返回 404', async () => {
  const res = await makeRequest('GET', '/api/undefined-endpoint');
  if (res.status !== 404) throw new Error(`Expected 404, got ${res.status}`);
});

runTests().catch(console.error);
