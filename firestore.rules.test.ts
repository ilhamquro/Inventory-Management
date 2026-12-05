import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Firestore security rules enforce Eight Pillars and strict validation blueprints for all 11 collections', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
  const activePath = fs.existsSync(rulesPath) ? rulesPath : draftPath;
  const rules = fs.readFileSync(activePath, 'utf8');

  // 1. Rules Version 2 & Global Safety Net
  assert.ok(rules.includes("rules_version = '2';"));
  assert.ok(rules.includes('match /{document=**}'));
  assert.ok(rules.includes('allow read, write: if false;'));

  // 2. Path Hardening Primitive
  assert.ok(rules.includes('function isValidId(id)'));

  // 3. Standalone Validation Blueprints for all 12 collections
  assert.ok(rules.includes('function isValidUser(data)'));
  assert.ok(rules.includes('function isValidCategory(data)'));
  assert.ok(rules.includes('function isValidItem(data)'));
  assert.ok(rules.includes('function isValidTransaction(data)'));
  assert.ok(rules.includes('function isValidPurchase(data)'));
  assert.ok(rules.includes('function isValidPurchaseItem(data)'));
  assert.ok(rules.includes('function isValidAssetCategory(data)'));
  assert.ok(rules.includes('function isValidAssetLocation(data)'));
  assert.ok(rules.includes('function isValidAsset(data)'));
  assert.ok(rules.includes('function isValidAssetHistory(data)'));
  assert.ok(rules.includes('function isValidActivityLog(data)'));
  assert.ok(rules.includes('function isValidSetting(data)'));
  assert.ok(rules.includes('match /asset_locations/{locationId}'));

  // 4. Immutable IDs & Timestamps
  assert.ok(rules.includes('incoming().id == existing().id'));
  assert.ok(rules.includes('incoming().createdAt == existing().createdAt'));

  // 5. Secure List Queries without get()/exists()
  assert.ok(rules.includes('allow list: if resource.data.id > 0;'));
});
