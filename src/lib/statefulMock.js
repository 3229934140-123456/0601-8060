const { v4: uuidv4 } = require('uuid');

class StatefulMockEngine {
  constructor() {
    this.collections = new Map();
    this.initialized = false;
  }

  init() {
    this.collections = new Map();
    this.initialized = true;
    return this;
  }

  reset() {
    this.collections.clear();
    return this;
  }

  _getCollection(collectionName) {
    if (!this.collections.has(collectionName)) {
      this.collections.set(collectionName, new Map());
    }
    return this.collections.get(collectionName);
  }

  create(collectionName, data, options = {}) {
    const collection = this._getCollection(collectionName);
    const idField = options.idField || 'id';
    let id = data[idField];

    if (!id) {
      id = uuidv4();
      data[idField] = id;
    }

    const timestamps = options.timestamps !== false;
    if (timestamps) {
      data.createdAt = data.createdAt || new Date().toISOString();
      data.updatedAt = data.updatedAt || new Date().toISOString();
    }

    collection.set(id, { ...data });
    return { ...data };
  }

  findAll(collectionName, options = {}) {
    const collection = this._getCollection(collectionName);
    let items = Array.from(collection.values());

    if (options.filter) {
      items = items.filter(item => {
        for (const [key, value] of Object.entries(options.filter)) {
          if (item[key] != value) {
            return false;
          }
        }
        return true;
      });
    }

    if (options.sortBy) {
      const order = options.sortOrder === 'desc' ? -1 : 1;
      items.sort((a, b) => {
        if (a[options.sortBy] < b[options.sortBy]) return -1 * order;
        if (a[options.sortBy] > b[options.sortBy]) return 1 * order;
        return 0;
      });
    }

    if (options.limit) {
      items = items.slice(0, options.limit);
    }

    return items;
  }

  findById(collectionName, id, options = {}) {
    const collection = this._getCollection(collectionName);
    const item = collection.get(id);
    return item ? { ...item } : null;
  }

  findOne(collectionName, query, options = {}) {
    const collection = this._getCollection(collectionName);
    
    for (const item of collection.values()) {
      let match = true;
      for (const [key, value] of Object.entries(query)) {
        if (item[key] != value) {
          match = false;
          break;
        }
      }
      if (match) {
        return { ...item };
      }
    }

    return null;
  }

  update(collectionName, id, data, options = {}) {
    const collection = this._getCollection(collectionName);
    const existing = collection.get(id);

    if (!existing) {
      return null;
    }

    const updated = { ...existing, ...data };
    const idField = options.idField || 'id';
    updated[idField] = id;

    if (options.timestamps !== false) {
      updated.updatedAt = new Date().toISOString();
    }

    collection.set(id, updated);
    return { ...updated };
  }

  partialUpdate(collectionName, id, data, options = {}) {
    return this.update(collectionName, id, data, options);
  }

  delete(collectionName, id) {
    const collection = this._getCollection(collectionName);
    const existed = collection.has(id);
    collection.delete(id);
    return existed;
  }

  exists(collectionName, id) {
    const collection = this._getCollection(collectionName);
    return collection.has(id);
  }

  count(collectionName, query = {}) {
    const items = this.findAll(collectionName, { filter: query });
    return items.length;
  }

  seed(collectionName, items, options = {}) {
    const results = [];
    for (const item of items) {
      results.push(this.create(collectionName, item, options));
    }
    return results;
  }

  executeOperation(operation, req) {
    const { collection, action, idField, idParam, timestamps } = operation;
    
    const params = req.params || {};
    const query = req.query || {};
    const body = req.body || {};

    const id = idParam && params[idParam] ? params[idParam] : undefined;

    switch (action) {
      case 'create':
        return this.create(collection, body, { idField, timestamps });

      case 'list':
        const filter = {};
        if (operation.filterFields) {
          for (const field of operation.filterFields) {
            if (query[field] !== undefined) {
              filter[field] = query[field];
            }
          }
        }
        return {
          items: this.findAll(collection, {
            filter: Object.keys(filter).length > 0 ? filter : undefined,
            sortBy: operation.sortBy,
            sortOrder: operation.sortOrder,
            limit: query.limit ? parseInt(query.limit, 10) : undefined,
          }),
          total: this.count(collection, filter),
          page: query.page ? parseInt(query.page, 10) : 1,
          pageSize: query.limit ? parseInt(query.limit, 10) : 20,
        };

      case 'get':
        if (!id) {
          return null;
        }
        return this.findById(collection, id, { idField });

      case 'update':
        if (!id) {
          return null;
        }
        return this.update(collection, id, body, { idField, timestamps });

      case 'partialUpdate':
        if (!id) {
          return null;
        }
        return this.partialUpdate(collection, id, body, { idField, timestamps });

      case 'delete':
        if (!id) {
          return false;
        }
        return this.delete(collection, id);

      default:
        throw new Error(`Unknown state action: ${action}`);
    }
  }

  getState() {
    const result = {};
    for (const [name, collection] of this.collections.entries()) {
      result[name] = Array.from(collection.values());
    }
    return result;
  }

  getCollection(name) {
    const collection = this._getCollection(name);
    return Array.from(collection.values());
  }
}

const globalState = new StatefulMockEngine();
globalState.init();

module.exports = StatefulMockEngine;
module.exports.globalState = globalState;
