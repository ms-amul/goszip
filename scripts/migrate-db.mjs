#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { MongoClient } from 'mongodb';

const DEFAULT_BATCH_SIZE = 500;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function redactUri(uri) {
  try {
    const parsed = new URL(uri);
    if (parsed.password) parsed.password = '***';
    return parsed.toString();
  } catch {
    return '<invalid-uri>';
  }
}

function parseArgs(argv) {
  const options = {
    from: '',
    to: '',
    fromDb: '',
    toDb: '',
    batchSize: DEFAULT_BATCH_SIZE,
    dropTarget: false,
    dryRun: false,
    skipIndexes: false,
    collections: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--from' && argv[i + 1]) {
      options.from = argv[++i];
    } else if (arg === '--to' && argv[i + 1]) {
      options.to = argv[++i];
    } else if (arg === '--from-db' && argv[i + 1]) {
      options.fromDb = argv[++i];
    } else if (arg === '--to-db' && argv[i + 1]) {
      options.toDb = argv[++i];
    } else if (arg === '--batch-size' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0) options.batchSize = Math.min(parsed, 5000);
    } else if (arg === '--collections' && argv[i + 1]) {
      options.collections = argv[++i]
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
    } else if (arg === '--drop-target') {
      options.dropTarget = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--skip-indexes') {
      options.skipIndexes = true;
    }
  }

  return options;
}

function printHelp() {
  console.log(`
GosZip MongoDB Migration Tool

Usage:
  npm run db:migrate -- --from "<SOURCE_URI>" --to "<TARGET_URI>" [options]

Environment variables (loaded from .env / .env.local if unset):
  SOURCE_MONGODB_URI   Source MongoDB URI (falls back to MONGODB_URI)
  TARGET_MONGODB_URI   Target MongoDB URI

Options:
  --from <uri>           Source MongoDB connection string
  --to <uri>             Target MongoDB connection string
  --from-db <name>       Override source database name
  --to-db <name>         Override target database name
  --collections <a,b>    Comma-separated list of collections to migrate
  --batch-size <n>       Documents per bulk batch (default: ${DEFAULT_BATCH_SIZE}, max: 5000)
  --drop-target          Drop each target collection before inserting (faster for fresh DB)
  --skip-indexes         Do not copy non-_id indexes
  --dry-run              Inspect source collections and counts without writing to target
  -h, --help             Show this help message
`);
}

function resolveDbName(uri, explicitName) {
  if (explicitName) return explicitName;
  try {
    const parsed = new URL(uri);
    const name = parsed.pathname.replace(/^\/+/, '').split('/')[0];
    return name || undefined;
  } catch {
    return undefined;
  }
}

async function copyIndexes(sourceCol, targetCol) {
  const indexes = await sourceCol.indexes();
  const customIndexes = indexes.filter(idx => idx.name !== '_id_');
  if (customIndexes.length === 0) return 0;

  let created = 0;
  for (const idx of customIndexes) {
    const { key, ...opts } = idx;
    delete opts.v;
    delete opts.ns;
    try {
      await targetCol.createIndex(key, opts);
      created += 1;
    } catch (error) {
      console.warn(
        `  [warn] Skipped index "${idx.name}" on "${sourceCol.collectionName}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return created;
}

async function flushBatch(targetCol, batch, dropTarget) {
  if (batch.length === 0) return 0;
  if (dropTarget) {
    const result = await targetCol.insertMany(batch, { ordered: false });
    return result.insertedCount ?? batch.length;
  }

  const ops = batch.map(doc => ({
    replaceOne: {
      filter: { _id: doc._id },
      replacement: doc,
      upsert: true,
    },
  }));
  const result = await targetCol.bulkWrite(ops, { ordered: false });
  return (result.upsertedCount ?? 0) + (result.modifiedCount ?? 0) + (result.matchedCount ?? 0);
}

async function main() {
  const cwd = process.cwd();
  loadEnvFile(path.join(cwd, '.env'));
  loadEnvFile(path.join(cwd, '.env.local'));

  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    process.exit(0);
  }

  const sourceUri = options.from || process.env.SOURCE_MONGODB_URI || process.env.MONGODB_URI || '';
  const targetUri = options.to || process.env.TARGET_MONGODB_URI || '';

  if (!sourceUri) {
    console.error('Error: Missing source URI. Pass --from "<uri>" or set SOURCE_MONGODB_URI / MONGODB_URI.');
    printHelp();
    process.exit(1);
  }

  if (!targetUri && !options.dryRun) {
    console.error('Error: Missing target URI. Pass --to "<uri>" or set TARGET_MONGODB_URI.');
    printHelp();
    process.exit(1);
  }

  const sourceDbName = resolveDbName(sourceUri, options.fromDb);
  const targetDbName = resolveDbName(targetUri || sourceUri, options.toDb);

  if (!options.dryRun && sourceUri === targetUri && sourceDbName === targetDbName) {
    console.error('Error: Source and target MongoDB URI/database must be different.');
    process.exit(1);
  }

  console.log(`Source: ${redactUri(sourceUri)}${sourceDbName ? ` (db: ${sourceDbName})` : ''}`);
  if (!options.dryRun) {
    console.log(`Target: ${redactUri(targetUri)}${targetDbName ? ` (db: ${targetDbName})` : ''}`);
  }
  console.log(`Mode: ${options.dryRun ? 'DRY RUN (read-only)' : options.dropTarget ? 'DROP & INSERT' : 'IDEMPOTENT UPSERT'}`);
  console.log(`Batch size: ${options.batchSize}\n`);

  const sourceClient = new MongoClient(sourceUri, { maxPoolSize: 5 });
  const targetClient = options.dryRun ? null : new MongoClient(targetUri, { maxPoolSize: 5 });

  try {
    await sourceClient.connect();
    if (targetClient) await targetClient.connect();

    const sourceDb = sourceClient.db(sourceDbName);
    const targetDb = targetClient ? targetClient.db(targetDbName) : null;

    const allCollections = await sourceDb.listCollections({ type: 'collection' }).toArray();
    let collectionNames = allCollections
      .map(col => col.name)
      .filter(name => !name.startsWith('system.'))
      .sort();

    if (options.collections && options.collections.length > 0) {
      const requested = new Set(options.collections);
      collectionNames = collectionNames.filter(name => requested.has(name));
    }

    if (collectionNames.length === 0) {
      console.log('No collections found to migrate.');
      return;
    }

    const summary = [];
    const startedAt = Date.now();

    for (const name of collectionNames) {
      const sourceCol = sourceDb.collection(name);
      const sourceCount = await sourceCol.countDocuments();

      if (options.dryRun || !targetDb) {
        console.log(`- ${name}: ${sourceCount} documents`);
        summary.push({ name, sourceCount, migrated: 0, targetCount: sourceCount, indexes: 0 });
        continue;
      }

      const targetCol = targetDb.collection(name);
      if (options.dropTarget) {
        const exists = await targetDb.listCollections({ name }).hasNext();
        if (exists) {
          await targetCol.drop();
        }
      }

      let migrated = 0;
      let batch = [];
      const cursor = sourceCol.find({}).batchSize(options.batchSize);

      for await (const doc of cursor) {
        batch.push(doc);
        if (batch.length >= options.batchSize) {
          migrated += await flushBatch(targetCol, batch, options.dropTarget);
          batch = [];
        }
      }
      if (batch.length > 0) {
        migrated += await flushBatch(targetCol, batch, options.dropTarget);
      }

      const indexes = options.skipIndexes ? 0 : await copyIndexes(sourceCol, targetCol);
      const targetCount = await targetCol.countDocuments();

      console.log(
        `[ok] ${name}: source=${sourceCount}, processed=${migrated}, target=${targetCount}, indexes=${indexes}`
      );
      summary.push({ name, sourceCount, migrated, targetCount, indexes });
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const totalSource = summary.reduce((acc, row) => acc + row.sourceCount, 0);
    const totalTarget = summary.reduce((acc, row) => acc + row.targetCount, 0);
    console.log(
      `\nMigration ${options.dryRun ? 'dry-run ' : ''}complete in ${elapsedSec}s: ${summary.length} collections, ${totalSource} source docs -> ${totalTarget} target docs.`
    );
  } finally {
    await Promise.allSettled([sourceClient.close(), targetClient?.close()]);
  }
}

main().catch(error => {
  console.error('\nMigration failed:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
